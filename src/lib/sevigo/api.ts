// Sèvi Go — API layer. Talks to the sevigo_* tables (supabase/migration_sevigo.sql).
// Falls back to local demo data whenever those tables don't exist yet (error
// 42P01 = undefined_table) so the UI works immediately, before the migration
// is applied — same graceful-degrade shape the rest of the app uses via
// `hasSupabase`, just keyed off "this specific table is missing" instead.
import { supabase } from '../supabase';
import { hasSupabase, currentUser } from '../api/shared';
import {
  SevigoInvoice, SevigoLineItem, SevigoBusinessProfile, SevigoUsage,
  SevigoPlanId, SevigoInvoiceTemplate, computeInvoiceTotals, planById, invoiceFeeForUsage, currentInvoiceStatus,
} from './types';

import { tr } from '../../i18n';
const TABLE_MISSING = '42P01';

// On a non-2xx response supabase-js only says "Edge Function returned a non-2xx
// status code"; the real reason is in the response body.
async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const context = (error as any)?.context;
    let bodyMessage: string | undefined;
    if (context && typeof context.json === 'function') {
      try { bodyMessage = (await context.json())?.error; } catch { /* fall through */ }
    }
    throw new Error(bodyMessage ?? error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

function isTableMissing(error: any): boolean {
  return error?.code === TABLE_MISSING;
}

// -- Demo data (used pre-migration or when Supabase isn't configured) --

const demoInvoices: SevigoInvoice[] = [
  {
    id: 'demo-1', number: 'INV-0001', clientName: 'Ets. Mensah & Fils', clientEmail: 'contact@mensah.tg',
    items: [
      { id: 'i1', description: 'Installation électrique — bureau', quantity: 1, unitPrice: 85000 },
      { id: 'i2', description: 'Câble 2.5mm (rouleau)', quantity: 3, unitPrice: 12000 },
    ],
    subtotal: 121000, total: 121000, status: 'paid', template: 'classic',
    createdAt: new Date(Date.now() - 5 * 86400000).toISOString(),
  },
  {
    id: 'demo-2', number: 'INV-0002', clientName: 'Ama Coiffure', clientEmail: 'ama.coiffure@gmail.com',
    items: [{ id: 'i1', description: 'Tresses + soin', quantity: 1, unitPrice: 15000, discountPct: 10 }],
    subtotal: 13500, total: 13500, status: 'sent', template: 'modern',
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    dueDate: new Date(Date.now() + 5 * 86400000).toISOString(),
  },
];

const demoUsage: SevigoUsage = { planId: 'payg', cycleStart: new Date().toISOString(), invoicesThisCycle: demoInvoices.length, expiresAt: null, source: 'paid' };

function mapInvoiceRow(row: any, items: any[]): SevigoInvoice {
  const fees = (row.sevigo_invoice_generation_fees ?? [])
    .filter((f: any) => f.status === 'pending')
    .sort((a: any, b: any) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  return {
    id: row.id,
    number: row.number,
    clientName: row.client_name,
    clientId: row.client_id ?? undefined,
    clientContact: row.client_contact ?? undefined,
    clientEmail: row.client_email ?? undefined,
    items: items.map(mapLineItemRow),
    discountPct: row.discount_pct ?? undefined,
    discountFlat: row.discount_flat ?? undefined,
    subtotal: row.subtotal,
    total: row.total,
    status: currentInvoiceStatus(row.status, row.due_date),
    generationFee: row.status === 'pending_fee' ? (fees[0]?.amount ?? undefined) : undefined,
    template: row.template,
    createdAt: row.created_at,
    dueDate: row.due_date,
    paymentUrl: row.payment_url,
    notes: row.notes ?? undefined,
  };
}

function mapLineItemRow(row: any): SevigoLineItem {
  return {
    id: row.id,
    description: row.description,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    discountPct: row.discount_pct ?? undefined,
  };
}

export async function fetchSevigoUsage(): Promise<SevigoUsage> {
  if (!hasSupabase) return demoUsage;
  const user = await currentUser();
  if (!user) return { planId: 'payg', cycleStart: new Date().toISOString(), invoicesThisCycle: 0, expiresAt: null, source: 'paid' };
  const { data, error } = await supabase
    .from('sevigo_subscriptions')
    .select('plan_id, cycle_start, invoices_this_cycle, plan_expires_at, plan_source')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error && !isTableMissing(error)) throw error;
  if (!data) return { planId: 'payg', cycleStart: new Date().toISOString(), invoicesThisCycle: 0, expiresAt: null, source: 'paid' };
  return {
    planId: data.plan_id, cycleStart: data.cycle_start, invoicesThisCycle: data.invoices_this_cycle,
    expiresAt: data.plan_expires_at ?? null, source: data.plan_source === 'granted' ? 'granted' : 'paid',
  };
}

// Switches to Pay As You Go — free, so it applies instantly. Switching to a
// paid plan (Starter/Growth/Unlimited) must go through
// createSevigoPlanPayment instead: it only takes effect once PayDunya
// confirms the monthly fee via sevigo-plan-payment-webhook.
export async function setSevigoPlan(planId: 'payg'): Promise<void> {
  if (!hasSupabase) return;
  const user = await currentUser();
  if (!user) throw new Error(tr('Non connecté'));
  const { error } = await supabase
    .from('sevigo_subscriptions')
    .upsert({ user_id: user.id, plan_id: planId }, { onConflict: 'user_id' });
  if (error) throw error;
}

// Requests a PayDunya payment link for a paid plan's monthly fee. The plan
// doesn't change until the webhook confirms payment — the caller should
// redirect to invoiceUrl and poll fetchSevigoUsage() on return.
// A payment fully covered by referral credit skips PayDunya entirely and
// returns { confirmed: true } instead — see sevigo-create-plan-payment.
export async function createSevigoPlanPayment(planId: Exclude<SevigoPlanId, 'payg'>, returnUrl: string, cancelUrl: string, cycle: 'monthly' | 'annual' = 'monthly'): Promise<{ invoiceUrl: string; fee: number } | { confirmed: true }> {
  return invokeFunction('sevigo-create-plan-payment', { planId, returnUrl, cancelUrl, cycle });
}

export async function fetchSevigoBusinessProfile(): Promise<SevigoBusinessProfile | null> {
  if (!hasSupabase) return null;
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('sevigo_business_profiles')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error && !isTableMissing(error)) throw error;
  if (!data) return null;
  return {
    businessName: data.business_name,
    logoUrl: data.logo_url,
    brandColor: data.brand_color,
    contactEmail: data.contact_email ?? undefined,
    contactPhone: data.contact_phone ?? undefined,
    address: data.address ?? undefined,
  };
}

// Only the fields passed are written, so saving the logo or colour from the
// invoice screen never erases the contact details, and the reverse. An empty
// string clears a contact field.
export async function saveSevigoBusinessProfile(patch: Partial<SevigoBusinessProfile>): Promise<void> {
  if (!hasSupabase) return;
  const user = await currentUser();
  if (!user) throw new Error(tr('Non connecté'));
  const row: Record<string, unknown> = {};
  if (patch.businessName !== undefined) row.business_name = patch.businessName;
  if (patch.logoUrl !== undefined) row.logo_url = patch.logoUrl;
  if (patch.brandColor !== undefined) row.brand_color = patch.brandColor;
  if (patch.contactEmail !== undefined) row.contact_email = patch.contactEmail || null;
  if (patch.contactPhone !== undefined) row.contact_phone = patch.contactPhone || null;
  if (patch.address !== undefined) row.address = patch.address || null;
  const { data: existing, error: readError } = await supabase
    .from('sevigo_business_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
  if (readError) throw readError;
  const { error } = existing
    ? await supabase.from('sevigo_business_profiles').update(row).eq('user_id', user.id)
    : await supabase.from('sevigo_business_profiles').insert({ user_id: user.id, business_name: tr('Mon entreprise'), ...row });
  if (error) throw error;
}

// -- Account and first-time setup --

export type SevigoAccount = { name: string; email: string; phone: string };

export async function fetchSevigoAccount(): Promise<SevigoAccount | null> {
  if (!hasSupabase) return null;
  const user = await currentUser();
  if (!user) return null;
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) throw error;
  return {
    name: data?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || '',
    email: data?.email || user.email || '',
    phone: data?.phone || user.phone || '',
  };
}

// The name older versions saved when a logo or colour was picked before the
// business had a real name: it doesn't count as having filled one in.
export function isPlaceholderBusinessName(name: string): boolean {
  return ['mon entreprise', 'my business'].includes(name.trim().toLowerCase());
}

// A failed check lets the user in: a bad connection must never lock an existing
// business out of its invoices.
export async function fetchSevigoSetupComplete(): Promise<boolean> {
  try {
    const [account, biz] = await Promise.all([fetchSevigoAccount(), fetchSevigoBusinessProfile()]);
    if (!account) return true;
    const hasBusiness = !!biz?.businessName?.trim() && !isPlaceholderBusinessName(biz.businessName);
    return !!account.name.trim() && hasBusiness && !!(biz?.contactPhone || account.phone);
  } catch {
    return true;
  }
}

export async function saveSevigoSetup(input: { fullName: string; businessName: string; phone: string; contactEmail: string; address: string; logoUrl: string | null }): Promise<void> {
  const user = await currentUser();
  if (!user) throw new Error(tr('Non connecté'));
  // Business first: it is what the rest of the app reads.
  await saveSevigoBusinessProfile({
    businessName: input.businessName, contactPhone: input.phone, contactEmail: input.contactEmail,
    address: input.address, logoUrl: input.logoUrl,
  });
  const { data: existing, error: readError } = await supabase.from('profiles').select('id').eq('id', user.id).maybeSingle();
  if (readError) throw readError;
  const { error } = existing
    ? await supabase.from('profiles').update({ full_name: input.fullName, phone: input.phone }).eq('id', user.id)
    : await supabase.from('profiles').insert({ id: user.id, role: 'client', email: user.email ?? null, onboarded: false, full_name: input.fullName, phone: input.phone });
  if (error) throw error;
}

export async function fetchSevigoInvoices(): Promise<SevigoInvoice[]> {
  if (!hasSupabase) return demoInvoices;
  const user = await currentUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('sevigo_invoices')
    .select('*, sevigo_invoice_items(*), sevigo_invoice_generation_fees(amount, status, created_at)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (error) {
    if (isTableMissing(error)) return demoInvoices;
    throw error;
  }
  return (data ?? []).map((row: any) => mapInvoiceRow(row, row.sevigo_invoice_items ?? []));
}

export async function fetchSevigoInvoice(id: string): Promise<SevigoInvoice | null> {
  if (!hasSupabase || id.startsWith('demo-')) return demoInvoices.find(i => i.id === id) ?? null;
  const { data, error } = await supabase
    .from('sevigo_invoices')
    .select('*, sevigo_invoice_items(*), sevigo_invoice_generation_fees(amount, status, created_at)')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    if (isTableMissing(error)) return demoInvoices.find(i => i.id === id) ?? null;
    throw error;
  }
  if (!data) return null;
  return mapInvoiceRow(data, data.sevigo_invoice_items ?? []);
}

export interface CreateSevigoInvoiceInput {
  clientName: string;
  clientId?: string;
  clientContact?: string;
  clientEmail?: string;
  items: Omit<SevigoLineItem, 'id'>[];
  discountPct?: number;
  discountFlat?: number;
  template: SevigoInvoiceTemplate;
  dueDate?: string | null;
  notes?: string;
}

export async function createSevigoInvoice(input: CreateSevigoInvoiceInput): Promise<SevigoInvoice> {
  const items: SevigoLineItem[] = input.items.map((it, i) => ({ ...it, id: `local-${i}` }));
  const { subtotal, total } = computeInvoiceTotals(items, input.discountPct, input.discountFlat);

  if (!hasSupabase) {
    return {
      id: `demo-${Date.now()}`, number: `INV-${String(demoInvoices.length + 1).padStart(4, '0')}`,
      clientName: input.clientName, clientContact: input.clientContact, clientEmail: input.clientEmail,
      items, discountPct: input.discountPct, discountFlat: input.discountFlat,
      subtotal, total, status: 'draft', template: input.template,
      createdAt: new Date().toISOString(), dueDate: input.dueDate, notes: input.notes,
    };
  }
  const user = await currentUser();
  if (!user) throw new Error(tr('Non connecté'));

  // Invoice number: next sequential per-user, computed client-side from the
  // current count. A concurrent double-submit could in theory collide; low
  // risk for a single-owner invoicing flow, and cheap to harden later with a
  // DB sequence/trigger if it ever matters.
  const { count } = await supabase
    .from('sevigo_invoices')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id);
  const number = `INV-${String((count ?? 0) + 1).padStart(4, '0')}`;

  // A fee applies (pay-as-you-go, or Starter/Growth past the included
  // count) locks the invoice as 'pending_fee' on creation — no content is
  // shown/shared until the fee is paid (see migration_sevigo_generation_fee.sql
  // and the two sevigo-*-generation-fee-* edge functions). This is computed
  // from usage BEFORE this invoice, i.e. the current count === "used so far".
  const { data: sub } = await supabase
    .from('sevigo_subscriptions').select('plan_id, invoices_this_cycle').eq('user_id', user.id).maybeSingle();
  const plan = planById(sub?.plan_id ?? 'payg');
  const fee = invoiceFeeForUsage(plan, sub?.invoices_this_cycle ?? 0);
  const initialStatus = fee > 0 ? 'pending_fee' : 'draft';

  const { data: invRow, error: invErr } = await supabase
    .from('sevigo_invoices')
    .insert({
      user_id: user.id, number,
      client_name: input.clientName, client_id: input.clientId ?? null,
      client_contact: input.clientContact ?? null, client_email: input.clientEmail ?? null,
      discount_pct: input.discountPct ?? null, discount_flat: input.discountFlat ?? null,
      subtotal, total, status: initialStatus, template: input.template,
      due_date: input.dueDate ?? null, notes: input.notes ?? null,
    })
    .select()
    .single();
  if (invErr) throw invErr;

  const { data: itemRows, error: itemErr } = await supabase
    .from('sevigo_invoice_items')
    .insert(input.items.map(it => ({
      invoice_id: invRow.id, description: it.description, quantity: it.quantity,
      unit_price: it.unitPrice, discount_pct: it.discountPct ?? null,
    })))
    .select();
  if (itemErr) throw itemErr;

  const invoice = mapInvoiceRow(invRow, itemRows ?? []);
  if (fee > 0) invoice.generationFee = fee;
  return invoice;
}

export async function updateSevigoInvoiceStatus(id: string, status: SevigoInvoice['status']): Promise<void> {
  if (!hasSupabase || id.startsWith('demo-')) return;
  const { error } = await supabase.from('sevigo_invoices').update({ status }).eq('id', id);
  if (error) throw error;
}

// Final, and only from an unpaid state, checked in the update itself because a
// client may be paying at this very moment. Fees already paid are not refunded
// and the invoice still counts towards the plan's usage.
export async function cancelSevigoInvoice(id: string): Promise<void> {
  if (!hasSupabase || id.startsWith('demo-')) return;
  const { data, error } = await supabase
    .from('sevigo_invoices')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .in('status', ['pending_fee', 'draft', 'sent', 'overdue'])
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error(tr('Cette facture ne peut plus être annulée : elle a déjà été payée.'));
}

// Requests a PayDunya payment link for an invoice via the sevigo-create-invoice-payment
// edge function (splits Sèvi Go's plan-tier fee off the top before payout).
export async function createSevigoInvoicePayment(invoiceId: string, returnUrl: string, cancelUrl: string): Promise<{ invoiceUrl: string }> {
  return invokeFunction('sevigo-create-invoice-payment', { invoiceId, returnUrl, cancelUrl });
}

// Requests a PayDunya payment link for the invoice's generation fee (the
// business owner pays this, not the invoice's client) — the invoice stays
// locked in 'pending_fee' until sevigo-generation-fee-webhook confirms it.
// A fee fully covered by referral credit skips PayDunya entirely and
// returns { confirmed: true } instead — see sevigo-create-generation-fee-payment.
export async function createSevigoGenerationFeePayment(invoiceId: string, returnUrl: string, cancelUrl: string): Promise<{ invoiceUrl: string; fee: number } | { confirmed: true }> {
  return invokeFunction('sevigo-create-generation-fee-payment', { invoiceId, returnUrl, cancelUrl });
}

// ---- Wallet: money from clients paying a Sèvi Go invoice (minus Sèvi Go's
// commission) lands here — the same wallet used for marketplace job
// earnings if the user is also a provider, or a Sèvi Go-only ledger
// otherwise. Both are withdrawable through the same withdrawal_requests
// flow admin already handles.

export async function fetchSevigoWalletBalance(): Promise<{ balance: number; providerId: string | null }> {
  if (!hasSupabase) return { balance: 0, providerId: null };
  const user = await currentUser();
  if (!user) return { balance: 0, providerId: null };
  const { data: providerRows } = await supabase.from('providers').select('id').eq('user_id', user.id).limit(1);
  const providerId = providerRows?.[0]?.id ?? null;
  const { data, error } = await supabase.rpc(
    providerId ? 'provider_wallet_balance' : 'sevigo_wallet_balance',
    providerId ? { p_provider_id: providerId } : { p_user_id: user.id },
  );
  if (error) return { balance: 0, providerId };
  return { balance: data ?? 0, providerId };
}

export async function requestSevigoWithdrawal(input: { amount: number; method: 'flooz' | 'mixx'; phone: string }): Promise<void> {
  if (!hasSupabase) return;
  const user = await currentUser();
  if (!user) throw new Error(tr('Non connecté'));
  const { data: providerRows } = await supabase.from('providers').select('id').eq('user_id', user.id).limit(1);
  const providerId = providerRows?.[0]?.id ?? null;
  const { error } = await supabase.from('withdrawal_requests').insert({
    provider_id: providerId, user_id: user.id,
    amount: input.amount, method: input.method, phone: input.phone,
  });
  if (error) throw error;
}
