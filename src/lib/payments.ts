// Sèvizi — every payment goes through FedaPay mobile money (Flooz, Mixx by
// Yas) via the fedapay-pay edge function. Asked without a payer, it only says
// how much there is to pay, or settles it at once when a code or referral
// credit covers everything. Asked with one, it sends a prompt to that phone
// and the app follows it with checkPayment until the payer approves.
import { supabase } from './supabase';
import { hasSupabase } from './api/shared';
import { tr } from '../i18n';

export type MobileNetwork = 'FLOOZ' | 'TMONEY';
export type Payer = { phone: string; network: MobileNetwork };
export type PaymentStart =
  | { confirmed: true; appointmentId?: string }
  | { amount: number; identifier?: string; appointmentId?: string };
export type PaymentStatus = 'paid' | 'pending' | 'failed' | 'cancelled';

export const NETWORKS: { key: MobileNetwork; label: string }[] = [
  { key: 'FLOOZ', label: 'Flooz' },
  { key: 'TMONEY', label: 'Mixx by Yas' },
];

// A Togo number as the payment functions want it: the 8 local digits, without +228 or 00228.
export function localDigits(phone: string): string {
  return phone.replace(/\D/g, '').replace(/^(00)?228(?=\d{8}$)/, '');
}

// Togo numbers: 70-73 and 90-93 are Togocom (Mixx by Yas), 78-79 and 96-99
// are Moov (Flooz). Only a suggestion: the payer can pick the other one.
export function guessNetwork(phone: string): MobileNetwork | null {
  const d = localDigits(phone);
  if (d.length < 2) return null;
  const p = d.slice(0, 2);
  if (['70', '71', '72', '73', '90', '91', '92', '93'].includes(p)) return 'TMONEY';
  if (['78', '79', '96', '97', '98', '99'].includes(p)) return 'FLOOZ';
  return null;
}

// On a non-2xx response supabase-js only says "Edge Function returned a non-2xx
// status code"; the real reason is in the response body.
export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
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

function start(action: string, body: Record<string, unknown>, payer?: Payer): Promise<PaymentStart> {
  if (!hasSupabase) throw new Error(tr('Paiement indisponible en mode démo'));
  return invokeFunction('fedapay-pay', { action, ...body, ...(payer ?? {}) });
}

export const payPro = (discountCode: string, payer?: Payer) =>
  start('pro', { discountCode: discountCode.trim() || undefined }, payer);
export const payJob = (jobId: string, payer?: Payer) => start('job', { jobId }, payer);
export const bookAppointment = (serviceId: string, startsAt: string, payer?: Payer) =>
  start('appointment', { serviceId, startsAt }, payer);
export const paySevigoPlan = (planId: string, cycle: 'monthly' | 'annual', payer?: Payer) =>
  start('plan', { planId, cycle }, payer);
export const paySevigoFee = (invoiceId: string, payer?: Payer) => start('fee', { invoiceId }, payer);
// The prompt goes to the business's client, who approves it on their phone.
export const requestSevigoInvoicePayment = (invoiceId: string, payer?: Payer) => start('invoice', { invoiceId }, payer);

export async function checkPayment(identifier: string): Promise<PaymentStatus> {
  const { status } = await invokeFunction<{ status: PaymentStatus }>('fedapay-pay', { action: 'status', identifier });
  return status;
}
