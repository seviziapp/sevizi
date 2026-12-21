// Sèvizi — FedaPay's webhook, served by fedapay-webhook and, for addresses
// set up earlier, by the sevigo-*-webhook functions. Every kind of payment
// arrives at whichever is configured in the FedaPay dashboard (Webhooks).
// Deployed with JWT verification off, since FedaPay calls it without one.
//
// The signature (X-FEDAPAY-SIGNATURE) is checked first. Even then, only the
// transaction id is taken from the event: FedaPay's API is asked what that
// transaction is and whether it is paid (settlePayment), so nothing is granted
// on the strength of the event alone.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { validSignature, transactionRef } from './fedapay.ts';
import { kindOf, settlePayment } from './payments.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// FedaPay doesn't document the event's shape; its integrations find the
// transaction under entity, object or data.
function transactionId(event: any): string | null {
  const id = event?.entity?.id ?? event?.object?.id ?? event?.data?.id ?? event?.data?.object?.id ?? event?.object_id;
  return id == null ? null : String(id);
}

export async function handleWebhook(req: Request): Promise<Response> {
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-fedapay-signature')))) {
    return new Response('invalid signature', { status: 400 });
  }
  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response('invalid payload', { status: 400 }); }
  const name = String(event?.name ?? event?.type ?? '');
  const id = transactionId(event);
  // Customer events, or nothing to go on: answer 200 so FedaPay doesn't retry.
  if (!name.startsWith('transaction.') || !id) return new Response('ignored', { status: 200 });

  try {
    const ref = await transactionRef(id);
    // Not one of ours (another app on the same FedaPay account, a test...).
    if (!ref || !kindOf(ref)) return new Response('ignored', { status: 200 });
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    await settlePayment(admin, ref, { recheck: true });
    return new Response('ok', { status: 200 });
  } catch (e) {
    // A failure here is ours (database, FedaPay unreachable): a non-2xx makes
    // FedaPay try again, and reconcile-payments catches it otherwise.
    console.error(id, e);
    return new Response('error', { status: 500 });
  }
}
