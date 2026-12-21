// Sèvizi — FedaPay's webhook, for every kind of payment: the address to add
// in the FedaPay dashboard (Webhooks). Deployed with JWT verification off. The
// handling is in _shared/webhook.ts.
import { handleWebhook } from '../_shared/webhook.ts';

Deno.serve(handleWebhook);
