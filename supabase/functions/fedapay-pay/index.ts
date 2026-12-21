// Sèvizi — every payment the current app starts: a FedaPay mobile money
// prompt sent to the payer's phone. Called with the user's own JWT, with the
// action in the body (pro, job, appointment, plan, fee, invoice, or status to
// follow a payment it started). The rules are in _shared/purchases.ts.
import { corsHeaders, json } from '../_shared/fedapay.ts';
import { runPurchase, errorResponse } from '../_shared/purchases.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    return json(await runPurchase(req));
  } catch (e) {
    return errorResponse(e);
  }
});
