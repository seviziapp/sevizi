// Sèvi Go — a locked invoice's generation fee through FedaPay's payment page,
// for Sèvi Go apps installed before the in-app mobile money prompt. Same
// request and answer as before: {invoiceId, returnUrl} -> {invoiceUrl, fee},
// or {confirmed: true} when referral credit covers it all. The invoice only
// unlocks once FedaPay confirms the payment. The rules are in
// _shared/purchases.ts, shared with fedapay-pay.
import { corsHeaders, json } from '../_shared/fedapay.ts';
import { runPurchase, errorResponse } from '../_shared/purchases.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const r = await runPurchase(req, { action: 'fee', checkout: true });
    return json(r.confirmed ? { confirmed: true } : { invoiceUrl: r.checkoutUrl, fee: r.amount });
  } catch (e) {
    return errorResponse(e);
  }
});
