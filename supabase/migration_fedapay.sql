-- Sèvizi — payments move from PayDunya to FedaPay. Run in Supabase → SQL Editor. Idempotent.
--
-- Run it before deploying fedapay-pay, fedapay-webhook and the new
-- reconcile-payments: they use the renamed and new columns. It also covers the
-- Sèvi Go cash-paid dates (migration_sevigo_cash_paid_at.sql, which must not be
-- run after this one: it would bring back the old column name).

-- 1) Jobs paid through FedaPay. Jobs paid earlier keep 'paydunya'.
alter type payment_method add value if not exists 'fedapay';

-- 2) Our payment reference: payment_ref instead of paydunya_token, with its
-- unique constraint renamed to match. It is also the FedaPay transaction's
-- merchant_reference. FedaPay's own transaction id goes in provider_txn_id.
do $$
declare
  t text;
  c record;
begin
  foreach t in array array['pro_payments', 'job_payments', 'appointments', 'sevigo_invoices',
                           'sevigo_invoice_payments', 'sevigo_invoice_generation_fees', 'sevigo_plan_payments'] loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t and column_name = 'paydunya_token') then
      execute format('alter table %I rename column paydunya_token to payment_ref', t);
    end if;
    for c in select conname from pg_constraint
             where conrelid = format('public.%I', t)::regclass and conname like '%paydunya_token%' loop
      execute format('alter table %I rename constraint %I to %I', t, c.conname, replace(c.conname, 'paydunya_token', 'payment_ref'));
    end loop;
    if t <> 'sevigo_invoices' then
      execute format('alter table %I add column if not exists provider_txn_id text', t);
    end if;
  end loop;
end $$;

-- 3) The two triggers that named the old column.
create or replace function protect_appointment_deposit_status() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.deposit_status := old.deposit_status;
    new.payment_ref := old.payment_ref;
    new.provider_txn_id := old.provider_txn_id;
    new.invoice_url := old.invoice_url;
  end if;
  return new;
end; $$;

-- Payment fields are set by the server only. Marking an invoice paid in cash
-- records today as the payment date: the report counts paid invoices by it.
create or replace function protect_sevigo_invoice_payment_fields() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.payment_url := old.payment_url;
    new.payment_ref := old.payment_ref;
    if new.status = 'paid' and old.status is distinct from 'paid' then
      new.paid_at := now();
    else
      new.paid_at := old.paid_at;
    end if;
  end if;
  return new;
end; $$;

-- 4) Invoices already marked paid in cash had no payment date. The real one
-- was never recorded, so they count on the day they were created.
update sevigo_invoices set paid_at = created_at where status = 'paid' and paid_at is null;

-- 5) An invoice can't be created already paid, or with a payment date.
create or replace function protect_sevigo_invoice_insert() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    if new.status = 'paid' then
      raise exception 'Une facture ne peut pas être créée comme payée.';
    end if;
    new.paid_at := null;
  end if;
  return new;
end; $$;
drop trigger if exists trg_protect_sevigo_invoice_insert on sevigo_invoices;
create trigger trg_protect_sevigo_invoice_insert before insert on sevigo_invoices
  for each row execute function protect_sevigo_invoice_insert();
