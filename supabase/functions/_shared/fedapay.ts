// Sèvizi — FedaPay client (Togo mobile money: Flooz on Moov, Mixx by Yas on
// Togocom). The payer's phone shows a prompt and nothing is paid until they
// approve it with their code.
//
// From FedaPay's API docs and its official SDKs (fedapay-node, fedapay-php):
//   POST /v1/transactions               {description, amount, currency:{iso}, merchant_reference, custom_metadata}
//                                       -> {"v1/transaction": {id, status, amount, ...}}
//   POST /v1/transactions/{id}/token    -> {token, url}
//   POST /v1/{mode}                     {token, phone_number:{number, country}}: the prompt, no redirect
//   GET  /v1/transactions/{id}          -> {"v1/transaction": {...}}
//   GET  /v1/transactions/merchant/{merchant_reference}
// Webhooks are signed: X-FEDAPAY-SIGNATURE "t=<unix>,s=<hex HMAC-SHA256 of
// '<t>.<raw body>' with the endpoint's secret>", rejected past 5 minutes.
//
// Secrets: FEDAPAY_SECRET_KEY, FEDAPAY_WEBHOOK_SECRET, FEDAPAY_ENV (sandbox | live).

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

export type Network = 'FLOOZ' | 'TMONEY';
export type Outcome = 'paid' | 'pending' | 'failed' | 'cancelled';

const live = () => Deno.env.get('FEDAPAY_ENV') === 'live';
const API = () => (live() ? 'https://api.fedapay.com/v1' : 'https://sandbox-api.fedapay.com/v1');

// FedaPay turned the request down for good (as opposed to a network error,
// after which it may still have gone through).
export class PaymentRefused extends Error {}

async function fedapay(path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const key = Deno.env.get('FEDAPAY_SECRET_KEY');
  if (!key) throw new Error("Paiement indisponible : FedaPay n'est pas encore configuré.");
  const res = await fetch(`${API()}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const message = `FedaPay ${res.status}${data?.message ? ` : ${data.message}` : ''}`;
    // 4xx: this request will never work as sent (bad number, amount, key...).
    throw res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 429
      ? new PaymentRefused(`Le paiement n'a pas pu être lancé (${message}).`)
      : new Error(message);
  }
  return data;
}

// FedaPay wraps objects as {"v1/transaction": {...}}.
const unwrap = (data: any) => data?.['v1/transaction'] ?? data?.transaction ?? data;

// The payer's mobile money number: the 8 local digits. Returns null when the
// request carries no number (the app is only asking how much there is to pay).
export function parsePayer(body: { phone?: unknown; network?: unknown }): { phone: string; network: Network } | null {
  if (body.phone == null || body.phone === '') return null;
  const phone = String(body.phone).replace(/\D/g, '').replace(/^(00)?228(?=\d{8}$)/, '');
  if (!/^\d{8}$/.test(phone)) throw new Error('Numéro invalide : indiquez les 8 chiffres du numéro mobile money.');
  if (body.network !== 'FLOOZ' && body.network !== 'TMONEY') throw new Error('Choisissez Flooz ou Mixx by Yas.');
  return { phone, network: body.network };
}

// Creates the transaction (amount set here, never by the app) and returns its
// FedaPay id. merchant_reference is our own payment reference, so a
// transaction can always be traced back to its payment row. returnUrl: where
// FedaPay's payment page sends the payer afterwards (web addresses only; an
// app link is left out and the payer comes back to the app themselves).
export async function createTransaction(input: { ref: string; amount: number; description: string; returnUrl?: string }): Promise<string> {
  const tx = unwrap(await fedapay('/transactions', {
    method: 'POST',
    body: {
      description: input.description,
      amount: input.amount,
      currency: { iso: 'XOF' },
      merchant_reference: input.ref,
      custom_metadata: { ref: input.ref },
      ...(input.returnUrl?.startsWith('https://') ? { callback_url: input.returnUrl } : {}),
    },
  }));
  if (!tx?.id) throw new Error('FedaPay : transaction créée sans identifiant.');
  return String(tx.id);
}

async function paymentToken(transactionId: string): Promise<{ token: string; url: string }> {
  const data = await fedapay(`/transactions/${transactionId}/token`, { method: 'POST' });
  if (!data?.token) throw new Error('FedaPay : aucun jeton de paiement.');
  return data;
}

// The link to FedaPay's payment page for this transaction. Whatever happens
// there, a payment only counts if the amount FedaPay reports is the one we set
// (paymentOutcome).
export async function paymentPage(transactionId: string): Promise<string> {
  const { url } = await paymentToken(transactionId);
  if (!url) throw new Error('FedaPay : aucun lien de paiement.');
  return url;
}

// Sends the prompt to the payer's phone. In sandbox every number goes through
// FedaPay's single test mode: 64000001 and 66000001 succeed, any other fails.
export async function sendPrompt(transactionId: string, payer: { phone: string; network: Network }): Promise<void> {
  const { token } = await paymentToken(transactionId);
  const mode = !live() ? 'momo_test' : payer.network === 'FLOOZ' ? 'moov_tg' : 'togocel';
  const phone_number = live() ? { number: `+228${payer.phone}`, country: 'tg' } : { number: payer.phone, country: 'bj' };
  await fedapay(`/${mode}`, { method: 'POST', body: { token, phone_number } });
}

const PAID = ['approved', 'transferred', 'refunded', 'approved_partially_refunded', 'transferred_partially_refunded'];

// The real state of a payment, read from FedaPay. A paid transaction whose
// amount isn't the one we asked for is never treated as paid.
export async function paymentOutcome(p: { transactionId?: string | null; ref: string; amount: number }): Promise<Outcome> {
  const tx = unwrap(p.transactionId
    ? await fedapay(`/transactions/${encodeURIComponent(p.transactionId)}`)
    : await fedapay(`/transactions/merchant/${encodeURIComponent(p.ref)}`));
  const status = String(tx?.status ?? '');
  if (PAID.includes(status)) {
    if (Math.round(Number(tx.amount)) !== p.amount) {
      throw new Error(`FedaPay : ${p.ref} payé ${tx.amount} F au lieu de ${p.amount} F.`);
    }
    return 'paid';
  }
  if (status === 'pending') return 'pending';
  if (status === 'canceled') return 'cancelled';
  if (status === 'declined' || status === 'expired') return 'failed';
  throw new Error(`FedaPay : statut inconnu « ${status} » pour ${p.ref}.`);
}

// The transaction a webhook is about, read from FedaPay itself: our reference
// and its id. Only the id is taken from the notification.
export async function transactionRef(transactionId: string): Promise<string | null> {
  const tx = unwrap(await fedapay(`/transactions/${encodeURIComponent(transactionId)}`));
  return tx?.merchant_reference ?? tx?.custom_metadata?.ref ?? null;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return Array.from(sig, b => b.toString(16).padStart(2, '0')).join('');
}

// Same check as the official SDKs' WebhookSignature.verifyHeader.
export async function validSignature(raw: string, header: string | null, toleranceSeconds = 300): Promise<boolean> {
  const secret = Deno.env.get('FEDAPAY_WEBHOOK_SECRET');
  if (!secret || !header) return false;
  let t = -1;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, ...rest] = part.trim().split('=');
    const v = rest.join('=');
    if (k === 't') t = Number(v);
    if (k === 's') signatures.push(v);
  }
  if (!Number.isFinite(t) || t < 0 || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = await hmacHex(secret, `${t}.${raw}`);
  // Constant-time comparison.
  return signatures.some(s => s.length === expected.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0);
}

// Referral credit covers the whole amount or leaves at least this much to pay
// (FedaPay publishes no minimum; this keeps tiny charges out). What it doesn't
// use stays in the balance.
export const MIN_AMOUNT = 100;
export function creditToApply(balance: number | null, owed: number): number {
  const credit = Math.min(Math.max(balance ?? 0, 0), owed);
  const rest = owed - credit;
  return rest > 0 && rest < MIN_AMOUNT ? Math.max(0, owed - MIN_AMOUNT) : credit;
}
