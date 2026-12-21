// Sèvizi — what a confirmed or failed FedaPay payment does, for every kind of
// payment. Shared by fedapay-webhook, the app's status check (fedapay-pay)
// and reconcile-payments. Any of them may settle a payment first, often at
// the same moment, so every change starts with a single conditional update
// on the payment row and only the caller whose update matched goes on.
//
// Our reference for a payment is "<kind>-<row id>", stored in the row's
// payment_ref and sent to FedaPay as the transaction's merchant_reference;
// FedaPay's own transaction id goes in provider_txn_id.
//
// Referral credit and discount codes are taken when the payment starts (see
// fedapay-pay) and given back here if it is never paid.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { paymentOutcome, type Outcome } from './fedapay.ts';

export type Kind = 'pro' | 'job' | 'appt' | 'plan' | 'fee' | 'inv';

// owner: the account that started the payment and may ask about it.
// creditKind: the referral ledger entry its credit was spent under.
export const KINDS: Record<Kind, { table: string; owner: string; status: string; paid: string; creditKind?: string }> = {
  pro: { table: 'pro_payments', owner: 'user_id', status: 'status', paid: 'completed', creditKind: 'spend_pro' },
  job: { table: 'job_payments', owner: 'client_id', status: 'status', paid: 'completed' },
  appt: { table: 'appointments', owner: 'client_id', status: 'deposit_status', paid: 'paid' },
  plan: { table: 'sevigo_plan_payments', owner: 'user_id', status: 'status', paid: 'completed', creditKind: 'spend_sevigo_plan' },
  fee: { table: 'sevigo_invoice_generation_fees', owner: 'user_id', status: 'status', paid: 'completed', creditKind: 'spend_sevigo_fee' },
  inv: { table: 'sevigo_invoice_payments', owner: 'user_id', status: 'status', paid: 'completed' },
};

export function newPaymentRef(kind: Kind): { id: string; ref: string } {
  const id = crypto.randomUUID();
  return { id, ref: `${kind}-${id}` };
}

export function kindOf(ref: string): Kind | null {
  const kind = ref.split('-')[0] as Kind;
  return kind in KINDS ? kind : null;
}

// Throws on a failed write instead of carrying on as if it had worked.
export async function must<T extends { error: unknown }>(query: PromiseLike<T>): Promise<T> {
  const res = await query;
  if (res.error) throw res.error;
  return res;
}

function rowOutcome(kind: Kind, row: Record<string, any>): Outcome {
  const s = row[KINDS[kind].status];
  if (s === KINDS[kind].paid || s === 'none') return 'paid';
  if (s === 'failed' || s === 'cancelled') return s;
  return 'pending';
}

// Gives back what the payment had taken when it started.
async function giveBack(admin: SupabaseClient, kind: Kind, row: any) {
  if (row.referral_credit_applied > 0) {
    await must(admin.from('referral_credits').insert({
      user_id: row.user_id, amount: row.referral_credit_applied, kind: 'refund_unpaid', note: 'Paiement non abouti',
    }));
  }
  if (kind === 'pro' && row.discount_code_id) {
    await must(admin.rpc('release_discount_code', { p_code_id: row.discount_code_id, p_provider_id: row.provider_id }));
  }
}

// Takes it again for a payment that went through after it had been given back.
async function takeAgain(admin: SupabaseClient, kind: Kind, row: any) {
  const creditKind = KINDS[kind].creditKind;
  if (creditKind && row.referral_credit_applied > 0) {
    await must(admin.from('referral_credits').insert({
      user_id: row.user_id, amount: -row.referral_credit_applied, kind: creditKind, note: 'Paiement reçu en retard',
    }));
  }
  if (kind === 'pro' && row.discount_code_id) {
    await must(admin.rpc('reserve_discount_code', {
      p_code_id: row.discount_code_id, p_provider_id: row.provider_id, p_user_id: row.user_id,
      p_amount_saved: row.discount_amount, p_force: true,
    }));
  }
}

// Closes a payment that was never paid, if it is still pending: the
// conditional update decides which caller does it, so what was taken is given
// back exactly once. A deposit that never came frees the slot.
export async function closePayment(admin: SupabaseClient, kind: Kind, row: any, outcome: 'failed' | 'cancelled'): Promise<void> {
  const { table, status } = KINDS[kind];
  const patch = kind === 'appt' ? { deposit_status: 'failed', status: 'cancelled' } : { [status]: outcome };
  const { data } = await must(admin.from(table).update(patch).eq('id', row.id).eq(status, 'pending').select('id'));
  if (data?.length) await giveBack(admin, kind, row);
}

const EFFECTS: Record<Kind, (admin: SupabaseClient, row: any) => Promise<void>> = {
  // The only place a payment grants Pro: a service-role write, which gets past
  // trg_protect_provider_tier.
  pro: async (admin, p) => {
    await must(admin.from('providers')
      .update({ tier: 'pro', pro_since: new Date().toISOString(), verified: true })
      .eq('id', p.provider_id));
  },
  job: async (admin, p) => {
    // Gets past trg_protect_job_payment_status, like the Pro grant above.
    await must(admin.from('jobs').update({ payment_status: 'paid', payment_method: 'fedapay' }).eq('id', p.job_id));
  },
  appt: async () => {
    // Claiming the deposit is the whole effect; notify_appointment_booked tells both sides.
  },
  plan: async (admin, p) => {
    // 30 days (monthly) or 365 (annual); paying again while active extends from
    // the current end. activate_sevigo_plan locks the subscription row.
    await must(admin.rpc('activate_sevigo_plan', {
      p_user_id: p.user_id, p_plan_id: p.plan_id, p_days: p.billing_cycle === 'annual' ? 365 : 30, p_source: 'paid',
    }));
  },
  // The only thing that unlocks a locked invoice. A cancelled invoice stays
  // cancelled: the fee is still owed for having generated it.
  fee: async (admin, p) => {
    await must(admin.from('sevigo_invoices').update({ status: 'draft' }).eq('id', p.invoice_id).eq('status', 'pending_fee'));
  },
  // Even a cancelled invoice becomes paid: the client's money really arrived.
  inv: async (admin, p) => {
    await must(admin.from('sevigo_invoices').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', p.invoice_id));
  },
};

// Marks the row paid if it is still in `from` (a single conditional update),
// then applies what was bought. Returns false when another caller got there
// first. If applying fails, the row goes back to `from` so the next attempt
// tries again.
async function claim(admin: SupabaseClient, kind: Kind, row: any, from: string): Promise<boolean> {
  const { table, status, paid } = KINDS[kind];
  const { data } = await must(admin.from(table)
    .update({ [status]: paid, confirmed_at: new Date().toISOString() })
    .eq('id', row.id).eq(status, from).select('id'));
  if (!data?.length) return false;
  try {
    if (from !== 'pending') await takeAgain(admin, kind, row);
    await EFFECTS[kind](admin, row);
  } catch (e) {
    await admin.from(table).update({ [status]: from }).eq('id', row.id);
    throw e;
  }
  return true;
}

// A discount code or referral credit covered the whole amount, so there is
// nothing to ask FedaPay: the payment goes through the same effects as a
// paid one. If they fail, the payment is closed and what it took given back.
export async function settleCovered(admin: SupabaseClient, ref: string): Promise<void> {
  const kind = kindOf(ref)!;
  const { data: row } = await must(admin.from(KINDS[kind].table).select('*').eq('payment_ref', ref).single());
  try {
    await claim(admin, kind, row, 'pending');
  } catch (e) {
    await closePayment(admin, kind, row, 'failed');
    throw e;
  }
}

// Asks FedaPay and applies the answer. A payment already settled is not asked
// about again, except with `recheck` (FedaPay's webhook): a payment we had
// given up on may still have gone through, and money that arrived must never
// be lost.
export async function settlePayment(admin: SupabaseClient, ref: string, opts: { recheck?: boolean } = {}): Promise<Outcome> {
  const kind = kindOf(ref);
  if (!kind) throw new Error('Référence de paiement inconnue.');
  const { table, status } = KINDS[kind];
  const { data: row } = await must(admin.from(table).select('*').eq('payment_ref', ref).maybeSingle());
  if (!row) throw new Error('Paiement introuvable.');

  const current = rowOutcome(kind, row);
  if (current === 'paid' || (current !== 'pending' && !opts.recheck)) return current;

  let outcome: Outcome;
  try {
    outcome = await paymentOutcome({
      transactionId: row.provider_txn_id, ref,
      amount: kind === 'appt' ? row.deposit_amount : row.amount,
    });
  } catch (e) {
    // No answer for it: the transaction may never have reached FedaPay. After
    // ten minutes it is given up on, so it stops blocking a new prompt for the
    // same purchase; FedaPay's webhook can still bring it back.
    if (current === 'pending' && Date.now() - new Date(row.created_at).getTime() > 10 * 60_000) {
      await closePayment(admin, kind, row, 'failed');
      return 'failed';
    }
    throw e;
  }
  if (outcome === 'paid') {
    const won = await claim(admin, kind, row, row[status]);
    if (won && kind === 'appt' && row.status === 'cancelled') {
      // Paid after we had freed the slot. Back to confirmed if nobody took it;
      // the overlap constraint refuses it otherwise.
      const { error } = await admin.from('appointments').update({ status: 'confirmed' }).eq('id', row.id).eq('status', 'cancelled');
      if (error) console.error(`Acompte payé pour un créneau repris : rendez-vous ${row.id} à rembourser.`, error.message);
    }
    return 'paid';
  }
  if (outcome !== 'pending' && current === 'pending') await closePayment(admin, kind, row, outcome);
  return outcome === 'pending' ? current : outcome;
}
