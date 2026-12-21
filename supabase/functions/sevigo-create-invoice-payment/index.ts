// Sèvi Go — a business's client pays an invoice through FedaPay's payment
// page, for Sèvi Go apps installed before the in-app mobile money prompt. Same
// request and answer as before: {invoiceId, returnUrl} -> {invoiceUrl}. The
// invoice is only marked paid once FedaPay confirms the payment. The rules
// are in _shared/purchases.ts, shared with fedapay-pay.
import { corsHeaders, json } from '../_shared/fedapay.ts';
import { runPurchase, errorResponse } from '../_shared/purchases.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const r = await runPurchase(req, { action: 'invoice', checkout: true });
    return json({ invoiceUrl: r.checkoutUrl });
  } catch (e) {
    return errorResponse(e);
  }
});
