-- Sèvizi — lets admins see who uses Sèvi Go.
-- A Sèvi Go user is anyone who signed up on Sèvi Go or has Sèvi Go data. Their
-- business profile is private to them under RLS, so this reads it on the admin's
-- behalf: identity, business name, plan and activity counts. Amounts go to super
-- admins only, like the revenue report. Never returns an invoice, sale or client.
create or replace function admin_sevigo_users()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_super boolean := is_super_admin();
  v_res jsonb;
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs.'; end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) into v_res
  from (
    select u.id,
           coalesce(nullif(p.full_name, ''), u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name') as full_name,
           coalesce(p.email, u.email) as email,
           coalesce(nullif(p.phone, ''), b.contact_phone) as phone,
           u.created_at,
           u.last_sign_in_at,
           b.business_name,
           coalesce(s.plan_id, 'payg') as plan_id,
           s.plan_expires_at,
           s.plan_source,
           (select count(*) from sevigo_invoices i where i.user_id = u.id) as invoices,
           (select count(*) from sevigo_sales x where x.user_id = u.id and x.status = 'completed') as sales,
           case when v_super then
             coalesce((select sum(i.total) from sevigo_invoices i where i.user_id = u.id and i.status <> 'cancelled'), 0)
             + coalesce((select sum(x.total) from sevigo_sales x where x.user_id = u.id and x.status = 'completed'), 0)
           end as amount
      from auth.users u
      left join profiles p on p.id = u.id
      left join sevigo_business_profiles b on b.user_id = u.id
      left join sevigo_subscriptions s on s.user_id = u.id
     where coalesce(p.is_admin, false) = false
       and (u.raw_user_meta_data->>'brand' = 'sevigo'
            or s.user_id is not null
            or b.user_id is not null
            or exists (select 1 from sevigo_invoices i where i.user_id = u.id)
            or exists (select 1 from sevigo_sales x where x.user_id = u.id))
  ) t;
  return v_res;
end; $$;
revoke all on function admin_sevigo_users() from public, anon;
grant execute on function admin_sevigo_users() to authenticated;
