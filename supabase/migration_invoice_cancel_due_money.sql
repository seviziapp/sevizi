-- Sèvizi — Sèvi Go invoice cancelling and due dates; money for super admins only.
-- Run in Supabase → SQL Editor. Idempotent.

-- 1) Cancelling is final and a paid invoice can't be cancelled. A locked invoice
-- can only be cancelled: paying the fee is the only way to unlock it. The payment
-- webhooks use the service role and are not affected, so money a client really
-- paid is always recorded. No fee is refunded and invoices_this_cycle is left
-- alone: a cancelled invoice still counts.
create or replace function guard_sevigo_invoice_status() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and new.status is distinct from old.status then
    if old.status in ('paid', 'cancelled') or (old.status = 'pending_fee' and new.status <> 'cancelled') then
      raise exception 'Le statut de cette facture ne peut plus être modifié.';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists trg_guard_sevigo_invoice_status on sevigo_invoices;
create trigger trg_guard_sevigo_invoice_status before update on sevigo_invoices
  for each row execute function guard_sevigo_invoice_status();

-- 2) An unpaid invoice past its due date counts as overdue. Worked out when read,
-- so nothing has to run each night to keep it true.
create or replace function sevigo_report(p_from timestamptz, p_to timestamptz) returns json
language plpgsql security definer stable as $$
declare
  v_uid uuid := auth.uid();
  v_plan text;
  v_inv json;
  v_pos json := null;
  v_days int := least(greatest((p_to::date - p_from::date), 1), 366);
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  select plan_id into v_plan from sevigo_subscriptions where user_id = v_uid;
  if coalesce(v_plan, 'payg') not in ('starter', 'growth', 'unlimited') then
    raise exception 'Les rapports sont réservés aux formules payantes.';
  end if;

  select json_build_object(
    'invoiced_count', (select count(*) from sevigo_invoices where user_id = v_uid and status not in ('pending_fee','cancelled') and created_at >= p_from and created_at < p_to),
    'invoiced_total', (select coalesce(sum(total),0) from sevigo_invoices where user_id = v_uid and status not in ('pending_fee','cancelled') and created_at >= p_from and created_at < p_to),
    'paid_count',     (select count(*) from sevigo_invoices where user_id = v_uid and status = 'paid' and paid_at >= p_from and paid_at < p_to),
    'paid_total',     (select coalesce(sum(total),0) from sevigo_invoices where user_id = v_uid and status = 'paid' and paid_at >= p_from and paid_at < p_to),
    'outstanding_count', (select count(*) from sevigo_invoices where user_id = v_uid and (status in ('sent','overdue') or (status = 'draft' and due_date < now()))),
    'outstanding_total', (select coalesce(sum(total),0) from sevigo_invoices where user_id = v_uid and (status in ('sent','overdue') or (status = 'draft' and due_date < now()))),
    'overdue_count',  (select count(*) from sevigo_invoices where user_id = v_uid and (status = 'overdue' or (status in ('draft','sent') and due_date < now()))),
    'top_clients', (select coalesce(json_agg(t), '[]'::json) from (
        select client_name as name, sum(total)::int as total, count(*)::int as count
        from sevigo_invoices
        where user_id = v_uid and status not in ('pending_fee','cancelled') and created_at >= p_from and created_at < p_to
        group by client_name order by sum(total) desc limit 5) t),
    'series', (select coalesce(json_agg(s order by s.day), '[]'::json) from (
        select d::date as day,
          coalesce((select sum(total) from sevigo_invoices where user_id = v_uid and status not in ('pending_fee','cancelled') and created_at::date = d::date), 0)::int as invoiced,
          coalesce((select sum(total) from sevigo_invoices where user_id = v_uid and status = 'paid' and paid_at::date = d::date), 0)::int as paid
        from generate_series(p_from::date, p_from::date + v_days, interval '1 day') d
        where d::date < p_to::date) s)
  ) into v_inv;

  if v_plan = 'unlimited' then
    select json_build_object(
      'sales_count', (select count(*) from sevigo_sales where user_id = v_uid and status = 'completed' and created_at >= p_from and created_at < p_to),
      'sales_total', (select coalesce(sum(total),0) from sevigo_sales where user_id = v_uid and status = 'completed' and created_at >= p_from and created_at < p_to),
      'cash_total',  (select coalesce(sum(total),0) from sevigo_sales where user_id = v_uid and status = 'completed' and payment_method = 'cash' and created_at >= p_from and created_at < p_to),
      'mobile_total',(select coalesce(sum(total),0) from sevigo_sales where user_id = v_uid and status = 'completed' and payment_method = 'mobile' and created_at >= p_from and created_at < p_to),
      'voided_count',(select count(*) from sevigo_sales where user_id = v_uid and status = 'voided' and created_at >= p_from and created_at < p_to),
      'low_stock_count', (select count(*) from sevigo_products where user_id = v_uid and active and stock <= low_stock_threshold),
      'top_products', (select coalesce(json_agg(t), '[]'::json) from (
          select i.name, sum(i.qty)::int as qty, sum(i.line_total)::int as revenue
          from sevigo_sale_items i join sevigo_sales s on s.id = i.sale_id
          where s.user_id = v_uid and s.status = 'completed' and s.created_at >= p_from and s.created_at < p_to
          group by i.name order by sum(i.line_total) desc limit 5) t),
      'series', (select coalesce(json_agg(s order by s.day), '[]'::json) from (
          select d::date as day,
            coalesce((select sum(total) from sevigo_sales where user_id = v_uid and status = 'completed' and created_at::date = d::date), 0)::int as total
          from generate_series(p_from::date, p_from::date + v_days, interval '1 day') d
          where d::date < p_to::date) s)
    ) into v_pos;
  end if;

  return json_build_object('plan', v_plan, 'invoices', v_inv, 'pos', v_pos);
end; $$;
revoke all on function sevigo_report(timestamptz, timestamptz) from public, anon;
grant execute on function sevigo_report(timestamptz, timestamptz) to authenticated;

-- 3) Only super admins see money. Hiding it in the app isn't enough: a regular
-- admin's session could still read these tables directly. Each person keeps
-- access to their own rows.
drop policy if exists "admin reads all job payments" on job_payments;
create policy "admin reads all job payments" on job_payments for select using (is_super_admin());
drop policy if exists "admin reads all pro payments" on pro_payments;
create policy "admin reads all pro payments" on pro_payments for select using (is_super_admin());

drop policy if exists "provider reads own withdrawals" on withdrawal_requests;
create policy "provider reads own withdrawals" on withdrawal_requests for select using (
  auth.uid() = user_id or is_super_admin()
);
drop policy if exists "admin resolves withdrawal" on withdrawal_requests;
create policy "admin resolves withdrawal" on withdrawal_requests for update using (is_super_admin());

drop policy if exists "appointment parties" on appointments;
create policy "appointment parties" on appointments for select using (
  auth.uid() = client_id or auth.uid() = (select user_id from providers where id = appointments.provider_id) or is_super_admin()
);
