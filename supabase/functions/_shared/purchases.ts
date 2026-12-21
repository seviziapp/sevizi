// Sèvizi — every payment a user starts, and the rules that price it. Used by
// fedapay-pay (the current app: a prompt sent to the payer's phone) and by the
// sevigo-create-*-payment functions that installed Sèvi Go apps still call
// (FedaPay's payment page, opened from a link). Each action works out the
// amount here, never from the app, then:
//   - asked without a payer, only answers how much there is to pay (or settles
//     it on the spot when a code or referral credit covers it all);
//   - with a payer or for the payment page, takes any referral credit and
//     discount code, records the payment as pending and creates the FedaPay
//     transaction. Nothing is granted here: only settlePayment does that, once
//     FedaPay says the payment went through.
//
// Two requests at once can't both get through: the database allows one
// waiting payment per purchase (and one paid payment for things bought once),
// one booking per slot, and takes credit and codes under a lock.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { json, parsePayer, createTransaction, sendPrompt, paymentPage, creditToApply, PaymentRefused, type Network } from './fedapay.ts';
import { KINDS, kindOf, newPaymentRef, settlePayment, settleCovered, closePayment, must, type Kind } from './payments.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Keep in sync with src/lib/pricing.ts.
const PRO_MONTHLY_FEE = 3000;
const COMMISSION_RATE = 0.10;
const COMMISSION_RATE_PRO = 0.07;
const COMMISSION_RATE_INTRO = 0.05;
const COMMISSION_RATE_PRO_INTRO = 0.035;
const COMMISSION_INTRO_UNTIL = new Date('2027-04-04T00:00:00Z');
const COMMISSION_FREE_UNTIL = new Date('2027-01-04T00:00:00Z');

// Keep in sync with SEVIGO_PLANS in src/lib/sevigo/types.ts.
const PLAN_FEES: Record<string, number> = { starter: 2000, growth: 5000, unlimited: 10000 };
const PLAN_FEES_ANNUAL: Record<string, number> = { starter: 20000, growth: 50000, unlimited: 100000 };
const PLAN_LABELS: Record<string, string> = { starter: 'Starter', growth: 'Growth', unlimited: 'Unlimited' };
const PLAN_RULES: Record<string, { included: number | null; extraFee: number }> = {
  payg: { included: 3, extraFee: 500 },
  starter: { included: 15, extraFee: 500 },
  growth: { included: 50, extraFee: 350 },
  unlimited: { included: null, extraFee: 0 },
};
const ONLINE_FEE_PCT: Record<string, number> = { payg: 0.10, starter: 0.08, growth: 0.07, unlimited: 0.05 };

const WAITING = "Une demande de paiement attend déjà d'être validée sur le téléphone. Validez-la, ou réessayez dans quelques minutes.";
const SLOT_TAKEN = "Ce créneau vient d'être réservé par quelqu'un d'autre.";

type Payer = { phone: string; network: Network };
// checkout: the payment goes through FedaPay's payment page instead of a
// prompt; returnUrl is where that page sends the payer back.
type Ctx = {
  admin: SupabaseClient; caller: SupabaseClient; userId: string; body: any;
  payer: Payer | null; checkout: { returnUrl?: string } | null;
};

// What a purchase owes before referral credit, and what to take at the start.
type Purchase = {
  kind: Kind;
  owed: number;
  row: Record<string, unknown>;              // the payment row, without its amount and credit
  description: string;
  credit?: { kind: string; note: string };   // purchases referral credit may pay for
  discount?: { codeId: string; providerId: string; amountSaved: number };
  waitingFor: Record<string, string>;        // the purchase, to find a prompt already waiting
  result?: Record<string, unknown>;          // added to the answer
};

// The payment still waiting for the same purchase, if any. Ones that have in
// fact run out are closed first, so they don't block a new one. The unique
// index on pending payments is what really keeps two from being started.
async function findWaiting(admin: SupabaseClient, kind: Kind, match: Record<string, string>): Promise<any | null> {
  const { table, status } = KINDS[kind];
  let q = admin.from(table).select('*').eq(status, 'pending').like('payment_ref', `${kind}-%`);
  for (const [col, val] of Object.entries(match)) q = q.eq(col, val);
  const { data } = await q.limit(5);
  for (const row of data ?? []) {
    const outcome = await settlePayment(admin, row.payment_ref).catch(() => 'pending');
    if (outcome === 'paid') throw new Error("Ce paiement vient déjà d'être reçu.");
    if (outcome === 'pending') return row;
  }
  return null;
}

function insertError(kind: Kind, error: { code?: string; message?: string }): Error {
  if (error.code === '23505') return new Error(kind === 'job' || kind === 'fee' || kind === 'inv' ? "Ce paiement est déjà en cours ou reçu." : WAITING);
  if (error.code === '23P01') return new Error(SLOT_TAKEN);
  return new Error(error.message ?? 'Échec de l\'enregistrement du paiement.');
}

async function creditBalance(admin: SupabaseClient, userId: string): Promise<number> {
  const { data } = await admin.rpc('referral_credit_balance', { p_user_id: userId });
  return data ?? 0;
}

// Quote, settle on the spot, or charge.
async function pay(ctx: Ctx, p: Purchase) {
  const { admin, userId } = ctx;
  const estimate = p.owed - (p.credit ? creditToApply(await creditBalance(admin, userId), p.owed) : 0);
  if (!ctx.payer && !ctx.checkout && estimate > 0) return { amount: estimate, ...p.result };

  const waiting = await findWaiting(admin, p.kind, p.waitingFor);
  if (waiting) {
    // The payment page left open for this purchase: the same link again, so
    // it can't be paid twice.
    if (ctx.checkout && waiting.provider_txn_id) {
      return { identifier: waiting.payment_ref, amount: waiting.amount ?? waiting.deposit_amount, checkoutUrl: await paymentPage(waiting.provider_txn_id), ...p.result };
    }
    throw new Error(WAITING);
  }

  // Take credit and code now, under their locks; give them back if anything
  // below fails before the payment row exists.
  let credit = 0;
  let discountTaken = false;
  const giveBack = async () => {
    if (credit > 0) await admin.from('referral_credits').insert({ user_id: userId, amount: credit, kind: 'refund_unpaid', note: 'Paiement non lancé' });
    if (discountTaken) await admin.rpc('release_discount_code', { p_code_id: p.discount!.codeId, p_provider_id: p.discount!.providerId });
  };
  if (p.credit) {
    const { data } = await must(admin.rpc('reserve_referral_credit', { p_user_id: userId, p_owed: p.owed, p_kind: p.credit.kind, p_note: p.credit.note }));
    credit = data ?? 0;
  }
  if (p.discount) {
    const { error } = await admin.rpc('reserve_discount_code', {
      p_code_id: p.discount.codeId, p_provider_id: p.discount.providerId, p_user_id: userId, p_amount_saved: p.discount.amountSaved,
    });
    if (error) { await giveBack(); throw new Error(error.message); }
    discountTaken = true;
  }
  const amount = p.owed - credit;
  // Credit went elsewhere since the quote: show the real amount first.
  if (amount > 0 && !ctx.payer && !ctx.checkout) { await giveBack(); return { amount, ...p.result }; }

  const { id, ref } = newPaymentRef(p.kind);
  const { table, status } = KINDS[p.kind];
  const row = { ...p.row, id, payment_ref: ref, [status]: 'pending', amount, ...(p.credit ? { referral_credit_applied: credit } : {}) };
  if (p.kind === 'appt') delete (row as any).amount;
  const { error } = await admin.from(table).insert(row);
  if (error) { await giveBack(); throw insertError(p.kind, error); }

  if (amount <= 0) {
    await settleCovered(admin, ref);
    return { confirmed: true, ...p.result, ...(p.kind === 'appt' ? { appointmentId: id } : {}) };
  }

  try {
    const transactionId = await createTransaction({ ref, amount, description: p.description, returnUrl: ctx.checkout?.returnUrl });
    await must(admin.from(table).update({ provider_txn_id: transactionId }).eq('id', id));
    if (ctx.checkout) return { identifier: ref, amount, checkoutUrl: await paymentPage(transactionId), ...p.result };
    await sendPrompt(transactionId, ctx.payer!);
  } catch (e) {
    // Refused for good: close it and give everything back. After a network
    // error it stays pending, so an approval that still comes counts.
    if (e instanceof PaymentRefused) await closePayment(admin, p.kind, { ...row, id }, 'failed');
    throw e;
  }
  return { identifier: ref, amount, ...p.result, ...(p.kind === 'appt' ? { appointmentId: id } : {}) };
}

async function ownInvoice(admin: SupabaseClient, userId: string, invoiceId: unknown) {
  if (!invoiceId) throw new Error('invoiceId manquant');
  const { data: invoice } = await admin.from('sevigo_invoices')
    .select('id, user_id, number, total, status, generation_fee').eq('id', invoiceId).maybeSingle();
  if (!invoice) throw new Error('Facture introuvable');
  if (invoice.user_id !== userId) throw new Error('Cette facture ne vous appartient pas');
  return invoice;
}

const ACTIONS: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  // Sèvizi Pro, one month. A discount code is checked by the same
  // redeem_discount_code the commission codes use.
  async pro(ctx) {
    const { admin, caller, userId, body } = ctx;
    const { data: providers } = await admin.from('providers').select('id, tier').eq('user_id', userId)
      .order('created_at', { ascending: true }).limit(1);
    const provider = providers?.[0];
    if (!provider) throw new Error('Profil prestataire introuvable');
    if (provider.tier === 'pro') throw new Error('Vous êtes déjà abonné à Sèvizi Pro.');

    let discount: Purchase['discount'];
    let owed = PRO_MONTHLY_FEE;
    const code = typeof body.discountCode === 'string' ? body.discountCode.trim() : '';
    if (code) {
      const { data: r, error } = await caller.rpc('redeem_discount_code', { p_code: code, p_purpose: 'membership' });
      if (error) throw new Error(error.message);
      const saved = Math.min(PRO_MONTHLY_FEE, r.kind === 'percent' ? Math.round(PRO_MONTHLY_FEE * (r.value / 100)) : r.value);
      discount = { codeId: r.codeId, providerId: provider.id, amountSaved: saved };
      owed = PRO_MONTHLY_FEE - saved;
    }
    return pay(ctx, {
      kind: 'pro', owed,
      row: { provider_id: provider.id, user_id: userId, discount_code_id: discount?.codeId ?? null, discount_amount: discount?.amountSaved ?? 0 },
      description: discount ? 'Abonnement Sèvizi Pro — 1 mois (code promo)' : 'Abonnement Sèvizi Pro — 1 mois',
      credit: { kind: 'spend_pro', note: 'Abonnement Sèvizi Pro' },
      discount,
      waitingFor: { provider_id: provider.id },
    });
  },

  // A job, full price. Sèvizi collects it; the provider's share after
  // commission is recorded for payout.
  async job(ctx) {
    const { admin, userId, body } = ctx;
    if (!body.jobId) throw new Error('jobId manquant');
    const { data: job } = await admin.from('jobs').select('id, price, client_id, provider_id, payment_status').eq('id', body.jobId).maybeSingle();
    if (!job) throw new Error('Mission introuvable');
    if (job.client_id !== userId) throw new Error('Cette mission ne vous appartient pas');
    if (job.payment_status === 'paid') throw new Error('Cette mission est déjà payée.');

    const { data: providers } = await admin.from('providers')
      .select('tier, commission_discount_pct, commission_discount_until').eq('id', job.provider_id).limit(1);
    const p = providers?.[0];
    const pro = p?.tier === 'pro';
    const now = Date.now();
    let rate = now < COMMISSION_FREE_UNTIL.getTime() ? 0
      : now < COMMISSION_INTRO_UNTIL.getTime() ? (pro ? COMMISSION_RATE_PRO_INTRO : COMMISSION_RATE_INTRO)
      : (pro ? COMMISSION_RATE_PRO : COMMISSION_RATE);
    const discountPct = p?.commission_discount_pct ?? 0;
    if (discountPct > 0 && (!p?.commission_discount_until || new Date(p.commission_discount_until).getTime() > now)) {
      rate = rate * (1 - discountPct / 100);
    }
    const commission = Math.round(job.price * rate);
    return pay(ctx, {
      kind: 'job', owed: job.price,
      row: { job_id: job.id, client_id: userId, provider_id: job.provider_id, commission, net_amount: job.price - commission },
      description: 'Paiement de mission Sèvizi',
      waitingFor: { job_id: job.id },
    });
  },

  // Books a slot. No deposit: confirmed at once. With one, the slot is held
  // while the prompt waits and freed if it isn't approved. The database
  // refuses a booking that overlaps another, whatever the check below saw.
  async appointment(ctx) {
    const { admin, userId, body } = ctx;
    if (!body.serviceId || !body.startsAt) throw new Error('Service ou créneau manquant');
    const { data: service } = await admin.from('provider_services')
      .select('id, provider_id, name, duration_minutes, price, deposit_amount, active').eq('id', body.serviceId).maybeSingle();
    if (!service || !service.active) throw new Error('Service introuvable');
    const { data: providers } = await admin.from('providers').select('bookable').eq('id', service.provider_id).limit(1);
    if (!providers?.[0]?.bookable) throw new Error("Ce prestataire n'accepte pas les rendez-vous en ligne.");

    const start = new Date(body.startsAt);
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now()) throw new Error('Créneau invalide');
    const end = new Date(start.getTime() + service.duration_minutes * 60000);
    const { data: clashes } = await admin.from('appointments').select('id')
      .eq('provider_id', service.provider_id).neq('status', 'cancelled')
      .lt('starts_at', end.toISOString()).gt('ends_at', start.toISOString());
    if (clashes?.length) throw new Error(SLOT_TAKEN);

    const deposit = service.deposit_amount ?? 0;
    const row = {
      provider_id: service.provider_id, client_id: userId, service_id: service.id, service_name: service.name,
      price: service.price, duration_minutes: service.duration_minutes,
      starts_at: start.toISOString(), ends_at: end.toISOString(), status: 'confirmed', deposit_amount: deposit,
    };
    if (deposit <= 0) {
      const { data: appt, error } = await admin.from('appointments')
        .insert({ ...row, deposit_status: 'none', confirmed_at: new Date().toISOString() }).select('id').single();
      if (error) throw insertError('appt', error);
      return { appointmentId: appt.id, confirmed: true };
    }
    return pay(ctx, {
      kind: 'appt', owed: deposit, row, description: `Acompte de rendez-vous — ${service.name}`,
      waitingFor: { client_id: userId, service_id: service.id, starts_at: start.toISOString() },
    });
  },

  // A paid Sèvi Go plan. It only changes once the payment is confirmed.
  async plan(ctx) {
    const { userId, body } = ctx;
    const cycle = body.cycle === 'annual' ? 'annual' : 'monthly';
    const fee = (cycle === 'annual' ? PLAN_FEES_ANNUAL : PLAN_FEES)[body.planId];
    if (!fee) throw new Error('Formule invalide.');
    return pay(ctx, {
      kind: 'plan', owed: fee,
      row: { user_id: userId, plan_id: body.planId, billing_cycle: cycle },
      description: `Formule Sèvi Go ${PLAN_LABELS[body.planId]} — ${cycle === 'annual' ? '1 an' : '1 mois'}`,
      credit: { kind: 'spend_sevigo_plan', note: `Formule Sèvi Go ${PLAN_LABELS[body.planId]}` },
      waitingFor: { user_id: userId },
    });
  },

  // The fee that unlocks a locked invoice: the one the database set when the
  // invoice was created. Invoices made before that worked it out from usage.
  async fee(ctx) {
    const { admin, userId, body } = ctx;
    const invoice = await ownInvoice(admin, userId, body.invoiceId);
    if (invoice.status !== 'pending_fee') throw new Error("Cette facture n'est pas en attente de frais.");
    let fee = invoice.generation_fee ?? 0;
    if (!invoice.generation_fee) {
      const { data: sub } = await admin.from('sevigo_subscriptions').select('plan_id, invoices_this_cycle').eq('user_id', userId).maybeSingle();
      const rule = PLAN_RULES[sub?.plan_id ?? 'payg'] ?? PLAN_RULES.payg;
      const usedBefore = Math.max(0, (sub?.invoices_this_cycle ?? 1) - 1);
      fee = rule.included === null || usedBefore < rule.included ? 0 : rule.extraFee;
    }
    if (fee <= 0) throw new Error("Aucun frais ne s'applique à cette facture.");
    return pay(ctx, {
      kind: 'fee', owed: fee,
      row: { invoice_id: invoice.id, user_id: userId },
      description: `Frais de génération — Facture ${invoice.number}`,
      credit: { kind: 'spend_sevigo_fee', note: `Frais de génération — Facture ${invoice.number}` },
      waitingFor: { invoice_id: invoice.id },
    });
  },

  // A business asks its client to pay an invoice: the prompt goes to the
  // client's phone. Sèvi Go's cut is recorded for the payout.
  async invoice(ctx) {
    const { admin, userId, body } = ctx;
    const invoice = await ownInvoice(admin, userId, body.invoiceId);
    if (invoice.status === 'paid') throw new Error('Cette facture est déjà payée.');
    if (invoice.status === 'cancelled') throw new Error('Cette facture est annulée.');
    if (invoice.status === 'pending_fee') throw new Error("Cette facture est verrouillée : réglez d'abord ses frais de génération.");
    if (invoice.total <= 0) throw new Error('Montant de facture invalide.');
    const { data: sub } = await admin.from('sevigo_subscriptions').select('plan_id').eq('user_id', userId).maybeSingle();
    const sevigoFee = Math.round(invoice.total * (ONLINE_FEE_PCT[sub?.plan_id ?? 'payg'] ?? ONLINE_FEE_PCT.payg));
    return pay(ctx, {
      kind: 'inv', owed: invoice.total,
      row: { invoice_id: invoice.id, user_id: userId, sevigo_fee: sevigoFee, net_amount: invoice.total - sevigoFee },
      description: `Facture ${invoice.number} — Sèvi Go`,
      waitingFor: { invoice_id: invoice.id },
    });
  },

  // Only the account that started a payment can follow it.
  async status(ctx) {
    const ref = String(ctx.body.identifier ?? '');
    const kind = kindOf(ref);
    if (!kind) throw new Error('Référence de paiement inconnue.');
    const { table, owner } = KINDS[kind];
    const { data: row } = await ctx.admin.from(table).select(owner).eq('payment_ref', ref).maybeSingle();
    if (!row || (row as any)[owner] !== ctx.userId) throw new Error('Paiement introuvable.');
    return { status: await settlePayment(ctx.admin, ref) };
  },
};

// Authenticates the caller and runs the action: the one named in the body
// (fedapay-pay), or a fixed one through the payment page (sevigo-create-*).
export async function runPurchase(req: Request, fixed?: { action: string; checkout: true }): Promise<any> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) throw new Error('Non connecté');
  const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) throw new Error('Non connecté');

  const body = await req.json().catch(() => ({}));
  const name = fixed?.action ?? body.action;
  const action = ACTIONS[name];
  if (!action) throw new Error('Action inconnue.');
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const checkout = fixed?.checkout ? { returnUrl: typeof body.returnUrl === 'string' ? body.returnUrl : undefined } : null;
  return action({ admin, caller, userId: user.id, body, checkout, payer: checkout || name === 'status' ? null : parsePayer(body) });
}

export const errorResponse = (e: unknown) => {
  console.error(e);
  return json({ error: e instanceof Error ? e.message : (e as any)?.message ?? String(e) }, 400);
};
