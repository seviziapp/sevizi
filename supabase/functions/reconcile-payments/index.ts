// Sèvizi — safety net for FedaPay payments the webhook never settled.
// Runs on a schedule (pg_cron → pg_net, see migration_reconcile_payments.sql)
// and asks FedaPay about every payment still pending after a few minutes:
// paid ones get what was paid for, expired or cancelled ones are closed, which
// also frees an appointment slot held by an unpaid deposit. settlePayment is
// safe to run any number of times on the same payment.
//
// Protected by a shared secret header instead of a user JWT, because the
// caller is the database scheduler. Deployed with JWT verification off.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { KINDS, settlePayment, type Kind } from '../_shared/payments.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CRON_SECRET = Deno.env.get('CRON_SECRET');

const GRACE_MINUTES = 3;   // let the payer approve and the notification land first
const LOOKBACK_DAYS = 14;  // older than this is long dead

Deno.serve(async (req: Request) => {
  if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) {
    return new Response('forbidden', { status: 403 });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const before = new Date(Date.now() - GRACE_MINUTES * 60_000).toISOString();
  const after = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const report: Record<string, { checked: number; failed: number }> = {};

  for (const kind of Object.keys(KINDS) as Kind[]) {
    const { table, status } = KINDS[kind];
    // Only FedaPay payments: their reference starts with the kind.
    const { data, error } = await admin.from(table).select('payment_ref')
      .eq(status, 'pending').like('payment_ref', `${kind}-%`)
      .lt('created_at', before).gt('created_at', after).limit(100);
    if (error) { console.error(table, error.message); report[table] = { checked: 0, failed: -1 }; continue; }

    let failed = 0;
    for (const row of data ?? []) {
      try { await settlePayment(admin, row.payment_ref); }
      catch (e) { failed++; console.error(row.payment_ref, e instanceof Error ? e.message : e); }
    }
    report[table] = { checked: data?.length ?? 0, failed };
  }

  return new Response(JSON.stringify(report), { headers: { 'Content-Type': 'application/json' } });
});
