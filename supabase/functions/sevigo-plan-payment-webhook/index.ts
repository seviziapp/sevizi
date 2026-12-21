// Sèvi Go — FedaPay's webhook under its former Sèvi Go address. It handles
// every kind of payment, exactly like fedapay-webhook. Deployed with JWT
// verification off. The handling is in _shared/webhook.ts.
import { handleWebhook } from '../_shared/webhook.ts';

Deno.serve(handleWebhook);
