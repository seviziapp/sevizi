-- Sèvizi — race conditions: two requests at the same moment can no longer
-- both pass a check that only one of them should. Each fix is a single
-- conditional statement, a constraint, or a lock taken before the check.
-- Run in Supabase → SQL Editor, after migration_fedapay.sql. Idempotent.
--
-- About the locks: pg_advisory_xact_lock(key) makes a second transaction
-- with the same key wait until the first one commits. The check that follows
-- runs as a new statement, so it sees what the first one wrote.

-- ============================================================
-- Payments
-- ============================================================

-- 1) One prompt at a time per purchase. Two taps, or two devices, could
-- otherwise send two prompts and charge twice. Jobs, invoice fees and invoices
-- are paid once, so a completed payment blocks another one too.
create unique index if not exists pro_payments_one_open on pro_payments (provider_id)
  where status = 'pending' and payment_ref like 'pro-%';
create unique index if not exists sevigo_plan_payments_one_open on sevigo_plan_payments (user_id)
  where status = 'pending' and payment_ref like 'plan-%';
create unique index if not exists job_payments_one_open on job_payments (job_id)
  where status in ('pending', 'completed') and payment_ref like 'job-%';
create unique index if not exists sevigo_fees_one_open on sevigo_invoice_generation_fees (invoice_id)
  where status in ('pending', 'completed') and payment_ref like 'fee-%';
create unique index if not exists sevigo_invoice_payments_one_open on sevigo_invoice_payments (invoice_id)
  where status in ('pending', 'completed') and payment_ref like 'inv-%';

-- 2) Two clients booking the same slot: the database refuses the second
-- overlapping appointment. Cancelled ones don't hold their slot.
create extension if not exists btree_gist;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'appointments_no_overlap') then
    if exists (
      select 1 from appointments a join appointments b
        on a.provider_id = b.provider_id and a.id < b.id
       and a.status <> 'cancelled' and b.status <> 'cancelled'
       and tstzrange(a.starts_at, a.ends_at) && tstzrange(b.starts_at, b.ends_at)
    ) then
      raise exception 'Des rendez-vous se chevauchent déjà : annulez les doublons (même prestataire, mêmes heures) puis relancez ce script.';
    end if;
    alter table appointments add constraint appointments_no_overlap
      exclude using gist (provider_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'cancelled');
  end if;
end $$;

-- 3) Referral credit is taken from the balance when a payment starts, under a
-- per-user lock, instead of being read then spent at the end: two payments
-- could both use the same credit. An unpaid payment gives it back.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'referral_credits'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table referral_credits drop constraint %I', c.conname);
  end loop;
end $$;
alter table referral_credits add constraint referral_credits_kind_check
  check (kind in ('bonus_referrer', 'bonus_referee', 'spend_pro', 'spend_sevigo_plan', 'spend_sevigo_fee', 'refund_unpaid'));

-- Returns how much credit was taken. Never leaves less than 100 F to pay
-- (FedaPay publishes no minimum; this keeps tiny charges out): the credit
-- covers everything or leaves at least that much.
create or replace function reserve_referral_credit(p_user_id uuid, p_owed int, p_kind text, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_credit int;
begin
  perform pg_advisory_xact_lock(hashtext('referral_credit:' || p_user_id::text));
  v_credit := least(greatest(referral_credit_balance(p_user_id), 0), greatest(p_owed, 0));
  if p_owed - v_credit > 0 and p_owed - v_credit < 100 then
    v_credit := greatest(p_owed - 100, 0);
  end if;
  if v_credit > 0 then
    insert into referral_credits (user_id, amount, kind, note) values (p_user_id, -v_credit, p_kind, p_note);
  end if;
  return v_credit;
end; $$;
revoke all on function reserve_referral_credit(uuid, int, text, text) from public, anon, authenticated;

-- 4) A discount code's last use: the count goes up only while under the cap,
-- in one statement, when the payment starts. An unpaid payment gives it back.
-- p_force (a payment that went through after we had given up on it) counts
-- it even past the cap: the provider paid the discounted price.
create or replace function reserve_discount_code(
  p_code_id uuid, p_provider_id uuid, p_user_id uuid, p_amount_saved int, p_force boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
begin
  update discount_codes set redemption_count = redemption_count + 1
   where id = p_code_id
     and (p_force or (active and (expires_at is null or expires_at > now())
          and (max_redemptions is null or redemption_count < max_redemptions)));
  if not found then
    raise exception 'Ce code a atteint sa limite d''utilisation.';
  end if;
  insert into discount_redemptions (code_id, provider_id, user_id, purpose, amount_saved)
  values (p_code_id, p_provider_id, p_user_id, 'membership', p_amount_saved);
exception when unique_violation then
  if not p_force then raise exception 'Vous avez déjà utilisé ce code.'; end if;
end; $$;
revoke all on function reserve_discount_code(uuid, uuid, uuid, int, boolean) from public, anon, authenticated;

create or replace function release_discount_code(p_code_id uuid, p_provider_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from discount_redemptions where code_id = p_code_id and provider_id = p_provider_id and purpose = 'membership';
  if found then
    update discount_codes set redemption_count = greatest(redemption_count - 1, 0) where id = p_code_id;
  end if;
end; $$;
revoke all on function release_discount_code(uuid, uuid) from public, anon, authenticated;

-- 5) Commission codes: the code row is locked while its cap is checked.
create or replace function redeem_discount_code(p_code text, p_purpose text) returns jsonb
language plpgsql security definer as $$
declare
  v_code discount_codes%rowtype;
  v_provider providers%rowtype;
begin
  select * into v_provider from providers where user_id = auth.uid() order by created_at limit 1;
  if v_provider.id is null then
    raise exception 'Profil prestataire introuvable.';
  end if;

  -- Locked only when it gets used up here; the membership check doesn't write.
  if p_purpose = 'commission' then
    select * into v_code from discount_codes where code = upper(trim(p_code)) for update;
  else
    select * into v_code from discount_codes where code = upper(trim(p_code));
  end if;
  if v_code.id is null then
    raise exception 'Code invalide.';
  end if;
  if not v_code.active then
    raise exception 'Ce code n''est plus actif.';
  end if;
  if v_code.expires_at is not null and v_code.expires_at < now() then
    raise exception 'Ce code a expiré.';
  end if;
  if v_code.applies_to <> p_purpose and v_code.applies_to <> 'both' then
    raise exception 'Ce code ne s''applique pas ici.';
  end if;
  if v_code.max_redemptions is not null and v_code.redemption_count >= v_code.max_redemptions then
    raise exception 'Ce code a atteint sa limite d''utilisation.';
  end if;
  if exists (select 1 from discount_redemptions where code_id = v_code.id and provider_id = v_provider.id) then
    raise exception 'Vous avez déjà utilisé ce code.';
  end if;

  if p_purpose = 'commission' then
    if v_code.kind <> 'percent' then
      raise exception 'Ce code ne s''applique pas à la commission.';
    end if;
    update providers set
      commission_discount_pct = v_code.value,
      commission_discount_until = case when v_code.duration_days is null then null else now() + (v_code.duration_days || ' days')::interval end
    where id = v_provider.id;

    insert into discount_redemptions (code_id, provider_id, user_id, purpose)
    values (v_code.id, v_provider.id, auth.uid(), p_purpose);
    update discount_codes set redemption_count = redemption_count + 1 where id = v_code.id;
  end if;

  return jsonb_build_object('codeId', v_code.id, 'kind', v_code.kind, 'value', v_code.value, 'label', v_code.label, 'durationDays', v_code.duration_days);
end; $$;

-- 6) Withdrawals: two requests at once could both fit the balance and
-- together overdraw it. Each wallet's requests now queue.
create or replace function validate_withdrawal_request() returns trigger
language plpgsql as $$
declare v_balance int;
begin
  perform pg_advisory_xact_lock(hashtext('wallet:' || coalesce(new.provider_id::text, new.user_id::text)));
  if new.provider_id is not null then
    v_balance := provider_wallet_balance(new.provider_id);
  else
    v_balance := sevigo_wallet_balance(new.user_id);
  end if;
  if new.amount > v_balance then
    raise exception 'Solde insuffisant pour ce retrait (solde disponible : % F).', v_balance;
  end if;
  return new;
end; $$;

-- ============================================================
-- Sèvi Go
-- ============================================================

-- 7) Invoice number, usage count and generation fee, decided by the database
-- in the same statement that counts the invoice. The app used to count
-- invoices itself: two invoices at once got the same number, or both came out
-- free when only one should have. The fee is kept on the invoice, so paying
-- it later charges what applied when it was made.
alter table sevigo_invoices add column if not exists generation_fee int;
alter table sevigo_subscriptions add column if not exists invoice_seq int not null default 0;

insert into sevigo_subscriptions (user_id)
  select distinct user_id from sevigo_invoices
  on conflict (user_id) do nothing;
update sevigo_subscriptions s set invoice_seq = greatest(s.invoice_seq, coalesce((
    select max(nullif(regexp_replace(i.number, '\D', '', 'g'), '')::int) from sevigo_invoices i where i.user_id = s.user_id
  ), 0));

create or replace function sevigo_invoice_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_sub sevigo_subscriptions%rowtype;
  v_plan text;
  v_included int;
  v_fee int := 0;
begin
  insert into sevigo_subscriptions (user_id, invoices_this_cycle, invoice_seq) values (new.user_id, 1, 1)
  on conflict (user_id) do update set
    invoices_this_cycle = sevigo_subscriptions.invoices_this_cycle + 1,
    invoice_seq = sevigo_subscriptions.invoice_seq + 1,
    updated_at = now()
  returning * into v_sub;

  new.number := 'INV-' || lpad(v_sub.invoice_seq::text, greatest(4, length(v_sub.invoice_seq::text)), '0');

  -- A plan past its end counts as Pay As You Go even before the nightly job ends it.
  v_plan := case when v_sub.plan_expires_at is not null and v_sub.plan_expires_at <= now() then 'payg' else v_sub.plan_id end;
  v_included := case v_plan when 'payg' then 3 when 'starter' then 15 when 'growth' then 50 end;
  if v_included is not null and v_sub.invoices_this_cycle - 1 >= v_included then
    v_fee := case v_plan when 'growth' then 350 else 500 end;
  end if;
  new.status := case when v_fee > 0 then 'pending_fee' else 'draft' end;
  new.generation_fee := nullif(v_fee, 0);
  new.paid_at := null;
  return new;
end; $$;
drop trigger if exists trg_bump_sevigo_invoice_usage on sevigo_invoices;
drop trigger if exists trg_sevigo_invoice_before_insert on sevigo_invoices;
create trigger trg_sevigo_invoice_before_insert before insert on sevigo_invoices
  for each row execute function sevigo_invoice_before_insert();

-- 8) Saved clients: picking "save this client" on two invoices at once made
-- two copies. Finding and creating happen under one lock per business.
create or replace function sevigo_find_or_create_client(p_name text, p_phone text, p_email text) returns sevigo_clients
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\s', '', 'g'), '');
  v_row sevigo_clients;
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then raise exception 'Nom du client manquant.'; end if;
  perform pg_advisory_xact_lock(hashtext('sevigo_clients:' || v_uid::text));
  select * into v_row from sevigo_clients
   where user_id = v_uid and lower(btrim(name)) = lower(btrim(p_name))
     and (v_phone is null or phone is null or regexp_replace(phone, '\s', '', 'g') = v_phone)
   order by created_at limit 1;
  if found then return v_row; end if;
  insert into sevigo_clients (user_id, name, phone, email)
  values (v_uid, btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_email, '')), ''))
  returning * into v_row;
  return v_row;
end; $$;
revoke all on function sevigo_find_or_create_client(text, text, text) from public, anon;
grant execute on function sevigo_find_or_create_client(text, text, text) to authenticated;

-- 9) The 2 000-client cap, counted under the same lock.
create or replace function cap_sevigo_clients() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('sevigo_clients:' || new.user_id::text));
  if (select count(*) from sevigo_clients where user_id = new.user_id) >= 2000 then
    raise exception 'Limite de 2000 clients enregistrés atteinte.';
  end if;
  return new;
end; $$;

-- 10) Stock + and - add to the stock in place. The app used to write the
-- number it had computed from what it loaded, wiping out a sale made in between.
create or replace function sevigo_adjust_stock(p_product_id uuid, p_delta int) returns int
language sql security definer set search_path = public as $$
  update sevigo_products set stock = greatest(0, stock + p_delta)
   where id = p_product_id and user_id = auth.uid()
  returning stock;
$$;
revoke all on function sevigo_adjust_stock(uuid, int) from public, anon;
grant execute on function sevigo_adjust_stock(uuid, int) to authenticated;

-- 11) The nightly plan job ends a plan only if it is still over when the row
-- is written: a renewal paid in between is no longer undone. Reminders and
-- end notices go out only for rows actually changed.
create or replace function maintain_sevigo_plans() returns void
language plpgsql security definer as $$
declare r record;
begin
  perform set_config('sevigo.plan_writer', '1', true);

  for r in
    select user_id, plan_id, plan_expires_at from sevigo_subscriptions
    where plan_id <> 'payg' and plan_expires_at is not null
      and plan_expires_at > now() and plan_expires_at <= now() + interval '3 days'
      and reminded_for is distinct from plan_expires_at
  loop
    update sevigo_subscriptions set reminded_for = plan_expires_at
     where user_id = r.user_id and plan_expires_at = r.plan_expires_at
       and reminded_for is distinct from plan_expires_at;
    if found then
      insert into notifications (user_id, type, title, body, action_route)
      values (r.user_id, 'system', 'Votre formule Sèvi Go expire bientôt',
        'Votre formule ' || initcap(r.plan_id) || ' se termine le ' || to_char(r.plan_expires_at, 'DD/MM/YYYY')
          || '. Renouvelez-la pour garder vos avantages.', '/sevigo/plan');
    end if;
  end loop;

  for r in
    select user_id, plan_id from sevigo_subscriptions
    where plan_id <> 'payg' and plan_expires_at is not null and plan_expires_at <= now()
  loop
    update sevigo_subscriptions
       set plan_id = 'payg', plan_expires_at = null, plan_source = 'paid', reminded_for = null, updated_at = now()
     where user_id = r.user_id and plan_id <> 'payg' and plan_expires_at is not null and plan_expires_at <= now();
    if found then
      insert into notifications (user_id, type, title, body, action_route)
      values (r.user_id, 'system', 'Votre formule Sèvi Go a pris fin',
        'Votre formule ' || initcap(r.plan_id) || ' est terminée : vous êtes repassé en Pay As You Go. Vous pouvez la renouveler à tout moment.',
        '/sevigo/plan');
    end if;
  end loop;

  update sevigo_subscriptions set invoices_this_cycle = 0, cycle_start = date_trunc('month', now())
    where cycle_start < date_trunc('month', now());
  perform set_config('sevigo.plan_writer', '', true);
end; $$;

-- ============================================================
-- Marketplace
-- ============================================================

-- 12) A provider's rating: the provider row is locked before the average is
-- taken, so two reviews at once both count.
create or replace function on_new_review() returns trigger
language plpgsql security definer as $$
declare v_avg numeric; v_count int; v_user uuid;
begin
  select user_id into v_user from providers where id = new.provider_id for update;
  select round(avg(rating)::numeric, 1), count(*) into v_avg, v_count
    from reviews where provider_id = new.provider_id;
  update providers set rating = coalesce(v_avg, 0), reviews = coalesce(v_count, 0)
    where id = new.provider_id;
  if v_user is not null then
    insert into notifications (user_id, type, title, body, action_route)
    values (v_user, 'review', 'Nouvel avis ⭐',
            coalesce(new.author_name, 'Un client') || ' vous a laissé ' || new.rating || '/5.',
            '/provider/profile');
  end if;
  return new;
end; $$;

-- 13) Rate limits: requests sent together could all be counted before any of
-- them was saved, and all get through. Each account's are now counted in turn.
create or replace function assert_under_rate_limit(
  p_table text, p_col text, p_id uuid, p_window interval, p_max int, p_message text
) returns void
language plpgsql as $$
declare v_count int;
begin
  if p_id is null then return; end if;
  perform pg_advisory_xact_lock(hashtext('rate:' || p_table || ':' || p_col || ':' || p_id::text));
  execute format('select count(*) from %I where %I = $1 and created_at > now() - $2', p_table, p_col)
    into v_count using p_id, p_window;
  if v_count >= p_max then
    raise exception '%', p_message using errcode = 'P0001';
  end if;
end;
$$;

create or replace function enforce_request_rate_limit() returns trigger
language plpgsql as $$
declare
  v_recent_count int;
  v_daily_count int;
begin
  if new.client_id is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('rate:requests:' || new.client_id::text));

  select count(*) into v_recent_count
  from requests
  where client_id = new.client_id
    and created_at > now() - interval '10 minutes';
  if v_recent_count >= 3 then
    raise exception 'Trop de demandes créées en peu de temps. Patientez quelques minutes avant de réessayer.';
  end if;

  select count(*) into v_daily_count
  from requests
  where client_id = new.client_id
    and created_at > now() - interval '24 hours';
  if v_daily_count >= 8 then
    raise exception 'Limite quotidienne de demandes atteinte. Réessayez demain.';
  end if;

  return new;
end;
$$;

-- 14) One provider profile per account: a double tap on sign-up made two.
-- Accounts that already have two keep them; no new duplicate can appear.
create or replace function one_provider_per_user() returns trigger
language plpgsql as $$
begin
  if new.user_id is not null then
    perform pg_advisory_xact_lock(hashtext('provider:' || new.user_id::text));
    if exists (select 1 from providers where user_id = new.user_id) then
      raise exception 'Profil prestataire déjà créé.' using errcode = '23505';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists trg_one_provider_per_user on providers;
create trigger trg_one_provider_per_user before insert on providers
  for each row execute function one_provider_per_user();

-- 15) Verification: sending documents again while a request of the same kind
-- is pending updates that request instead of queueing a second one.
create or replace function merge_pending_verification() returns trigger
language plpgsql as $$
begin
  if new.user_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('verification:' || new.user_id::text || ':' || coalesce(new.type, '')));
  update verification_requests set
    display_name = coalesce(new.display_name, display_name),
    company_info = coalesce(new.company_info, company_info),
    id_doc_url = coalesce(new.id_doc_url, id_doc_url),
    trade_doc_url = coalesce(new.trade_doc_url, trade_doc_url),
    created_at = now()
  where user_id = new.user_id and type = new.type and status = 'pending';
  if found then return null; end if;
  return new;
end; $$;
drop trigger if exists trg_merge_pending_verification on verification_requests;
create trigger trg_merge_pending_verification before insert on verification_requests
  for each row execute function merge_pending_verification();

-- 16) Weekly availability is replaced in one transaction under the provider
-- row's lock. Two saves at once used to leave both sets of hours.
create or replace function replace_my_availability(p_slots jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_provider uuid;
begin
  select id into v_provider from providers where user_id = auth.uid() order by created_at limit 1 for update;
  if v_provider is null then raise exception 'Profil prestataire introuvable'; end if;
  delete from provider_availability where provider_id = v_provider;
  insert into provider_availability (provider_id, day_of_week, start_time, end_time)
  select v_provider, (s ->> 'dayOfWeek')::int, (s ->> 'startTime')::time, (s ->> 'endTime')::time
    from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) s;
end; $$;
revoke all on function replace_my_availability(jsonb) from public, anon;
grant execute on function replace_my_availability(jsonb) to authenticated;

-- 17) Waitlist: two sign-ups with the same number at once both got past the
-- duplicate check and the second hit the unique index as an error.
create or replace function join_client_waitlist(p_phone text, p_email text, p_service text) returns text
language plpgsql security definer as $$
declare
  -- Digits only, Togo country code (228) dropped, so "+228 90 11 22 33" and "90112233" are the same person.
  v_phone text := nullif(regexp_replace(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^(00)?228(?=[0-9]{8}$)', ''), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_service text := nullif(left(btrim(coalesce(p_service, '')), 200), '');
  v_added int;
begin
  if v_phone is not null and length(v_phone) not between 8 and 15 then
    raise exception 'Numéro de téléphone invalide.';
  end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Adresse e-mail invalide.';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'Indiquez un numéro de téléphone ou une adresse e-mail.';
  end if;
  -- Crude flood guard for an endpoint open to anyone.
  if (select count(*) from client_waitlist where created_at > now() - interval '1 hour') > 300 then
    raise exception 'Trop d''inscriptions en ce moment, réessayez dans un moment.';
  end if;
  if exists (select 1 from client_waitlist where (v_phone is not null and phone = v_phone) or (v_email is not null and lower(email) = v_email)) then
    return 'already';
  end if;
  insert into client_waitlist (phone, email, service, user_id) values (v_phone, v_email, v_service, auth.uid())
  on conflict do nothing;
  get diagnostics v_added = row_count;
  return case when v_added = 0 then 'already' else 'joined' end;
end; $$;
