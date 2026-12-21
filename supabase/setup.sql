-- ============================================================================
-- Sèvizi — ONE-SHOT SETUP
-- Paste this whole file into Supabase → SQL Editor → Run.
-- It is idempotent: safe to run any number of times. Run it after schema.sql.
-- It brings the database fully in sync with the deployed app (all features).
-- ============================================================================


-- ============================================================
-- 1) Signup detail fields + verification (client & provider)
-- ============================================================
alter table profiles add column if not exists first_name text;
alter table profiles add column if not exists last_name  text;
alter table profiles add column if not exists email      text;
alter table profiles add column if not exists verified   boolean default false;
alter table profiles add column if not exists id_doc_url text;
alter table profiles add column if not exists onboarded  boolean default false;
alter table profiles add column if not exists is_admin   boolean default false;  -- admin back-office access

alter table verification_requests alter column provider_id drop not null;
alter table verification_requests add column if not exists user_id      uuid references auth.users(id) on delete cascade;
alter table verification_requests add column if not exists type         text not null default 'provider' check (type in ('client','provider'));
alter table verification_requests add column if not exists display_name text;
alter table verification_requests add column if not exists company_info text;

drop policy if exists "submit own verification" on verification_requests;
create policy "submit own verification" on verification_requests
  for insert with check (auth.uid() = user_id);
-- (read/update policies for verification_requests are defined in section 30)

insert into storage.buckets (id, name, public)
values ('documents', 'documents', true)
on conflict (id) do nothing;

drop policy if exists "upload documents" on storage.objects;
create policy "upload documents" on storage.objects
  for insert to authenticated with check (bucket_id = 'documents');
drop policy if exists "read documents" on storage.objects;
create policy "read documents" on storage.objects
  for select using (bucket_id = 'documents');


-- ============================================================
-- 2) Provider profile: gallery photos + avatar
-- ============================================================
alter table providers add column if not exists gallery    text[] default '{}';
alter table providers add column if not exists avatar_url text;


-- ============================================================
-- 3) Offer acceptance + denormalized client contact on jobs
-- ============================================================
alter table jobs add column if not exists client_name  text;
alter table jobs add column if not exists client_phone text;

drop policy if exists "client accepts offer" on offers;
create policy "client accepts offer" on offers for update
  using (exists (select 1 from requests r where r.id = offers.request_id and r.client_id = auth.uid()));


-- ============================================================
-- 4) Automatic notifications (SECURITY DEFINER triggers)
-- ============================================================
create or replace function notify_new_offer() returns trigger
language plpgsql security definer as $$
declare v_client uuid; v_name text;
begin
  select r.client_id into v_client from requests r where r.id = new.request_id;
  select p.name into v_name from providers p where p.id = new.provider_id;
  if v_client is not null then
    insert into notifications (user_id, type, title, body, action_route)
    values (v_client, 'offer', 'Nouvelle offre reçue',
            coalesce(v_name, 'Un prestataire') || ' a répondu à votre demande — '
              || coalesce(new.price::text, '?') || ' F.',
            '/client/offers?requestId=' || new.request_id::text);
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_new_offer on offers;
create trigger trg_notify_new_offer after insert on offers
  for each row execute function notify_new_offer();

create or replace function notify_job_created() returns trigger
language plpgsql security definer as $$
declare v_user uuid; v_client_name text;
begin
  select user_id into v_user from providers where id = new.provider_id;
  select full_name into v_client_name from profiles where id = new.client_id;
  if v_user is not null then
    insert into notifications (user_id, type, title, body, action_route)
    values (v_user, 'accepted', 'Offre acceptée 🎉',
            coalesce(v_client_name, 'Un client') || ' a accepté votre offre. Démarrez la mission.',
            '/provider/active-job');
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_job_created on jobs;
create trigger trg_notify_job_created after insert on jobs
  for each row execute function notify_job_created();

create or replace function notify_job_status() returns trigger
language plpgsql security definer as $$
declare v_label text;
begin
  if new.status = old.status then return new; end if;
  v_label := case new.status
    when 'en_route' then 'Votre prestataire est en route 🚗'
    when 'arrive'   then 'Votre prestataire est arrivé 📍'
    when 'en_cours' then 'La mission a commencé 🔧'
    when 'termine'  then 'Mission terminée 🏁 — laissez un avis !'
    else 'Mise à jour de votre mission' end;
  insert into notifications (user_id, type, title, body, action_route)
  values (new.client_id,
          (case new.status when 'arrive' then 'arrived' when 'termine' then 'completed' else 'accepted' end)::notif_type,
          v_label, '', '/client/job-status');
  -- Close the request once the mission is finished so it leaves "open missions".
  if new.status = 'termine' then
    update requests set status = 'terminee' where id = new.request_id;
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_job_status on jobs;
create trigger trg_notify_job_status after update on jobs
  for each row execute function notify_job_status();

create or replace function notify_new_message() returns trigger
language plpgsql security definer as $$
declare v_client uuid; v_recipient uuid; v_name text;
begin
  select r.client_id into v_client from requests r where r.id = new.request_id;
  if new.sender_id = v_client then
    select pr.user_id into v_recipient
      from jobs j join providers pr on pr.id = j.provider_id
      where j.request_id = new.request_id order by j.accepted_at desc limit 1;
    if v_recipient is null then
      select pr.user_id into v_recipient
        from offers o join providers pr on pr.id = o.provider_id
        where o.request_id = new.request_id order by o.created_at desc limit 1;
    end if;
  else
    v_recipient := v_client;
  end if;
  if v_recipient is not null and v_recipient <> new.sender_id then
    select coalesce(full_name, 'Quelqu''un') into v_name from profiles where id = new.sender_id;
    insert into notifications (user_id, type, title, body, action_route)
    values (v_recipient, 'system', 'Nouveau message',
            coalesce(v_name, 'Quelqu''un') || ' vous a envoyé un message.',
            '/client/thread?requestId=' || new.request_id::text);
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_new_message on messages;
create trigger trg_notify_new_message after insert on messages
  for each row execute function notify_new_message();


-- ============================================================
-- 5) Reviews: recompute provider rating + notify + one per job
-- ============================================================
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'reviews_job_unique') then
    alter table reviews add constraint reviews_job_unique unique (job_id);
  end if;
end $$;

create or replace function on_new_review() returns trigger
language plpgsql security definer as $$
declare v_avg numeric; v_count int; v_user uuid;
begin
  select round(avg(rating)::numeric, 1), count(*) into v_avg, v_count
    from reviews where provider_id = new.provider_id;
  update providers set rating = coalesce(v_avg, 0), reviews = coalesce(v_count, 0)
    where id = new.provider_id;
  select user_id into v_user from providers where id = new.provider_id;
  if v_user is not null then
    insert into notifications (user_id, type, title, body, action_route)
    values (v_user, 'review', 'Nouvel avis ⭐',
            coalesce(new.author_name, 'Un client') || ' vous a laissé ' || new.rating || '/5.',
            '/provider/profile');
  end if;
  return new;
end; $$;
drop trigger if exists trg_on_new_review on reviews;
create trigger trg_on_new_review after insert on reviews
  for each row execute function on_new_review();


-- ============================================================
-- 6) Messaging: precise thread access (no cross-account leaks)
-- ============================================================
drop policy if exists "msgs in own thread" on messages;
drop policy if exists "thread parties"    on messages;
create policy "thread parties" on messages for all using (
  sender_id = auth.uid()
  or exists (select 1 from requests r where r.id = messages.request_id and r.client_id = auth.uid())
  or exists (
    select 1 from jobs j join providers p on p.id = j.provider_id
    where j.request_id = messages.request_id and p.user_id = auth.uid()
  )
) with check (sender_id = auth.uid());


-- ============================================================
-- 7) Disputes: parties signal a problem → admin resolves
-- ============================================================
alter table disputes add column if not exists reporter_name text;
alter table disputes add column if not exists reporter_role text;

drop policy if exists "dispute parties" on disputes;
drop policy if exists "report dispute"  on disputes;
drop policy if exists "read disputes"   on disputes;
drop policy if exists "update disputes" on disputes;
create policy "report dispute" on disputes for insert with check (auth.uid() = reporter_id);
create policy "read disputes"  on disputes for select using (true);
create policy "update disputes" on disputes for update using (true);

create or replace function notify_new_dispute() returns trigger
language plpgsql security definer as $$
declare v_client uuid; v_provider_user uuid; v_recipient uuid;
begin
  select j.client_id, pr.user_id into v_client, v_provider_user
    from jobs j join providers pr on pr.id = j.provider_id
    where j.id = new.job_id;
  v_recipient := case when new.reporter_id = v_client then v_provider_user else v_client end;
  if v_recipient is not null and v_recipient <> new.reporter_id then
    insert into notifications (user_id, type, title, body, action_route)
    values (v_recipient, 'system', 'Problème signalé ⚠️',
            'Un problème a été signalé sur votre mission. Le support va intervenir.',
            '/client/job-status');
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_new_dispute on disputes;
create trigger trg_notify_new_dispute after insert on disputes
  for each row execute function notify_new_dispute();


-- ============================================================
-- 8) Real coordinates for "nearby" matching (maps efficiency)
-- ============================================================
alter table profiles add column if not exists location_lat double precision;
alter table profiles add column if not exists location_lng double precision;


-- ============================================================
-- 9) Keep client/provider contact info off the platform
-- ============================================================
revoke select (client_phone) on jobs from authenticated;

create or replace function redact_contact_info() returns trigger
language plpgsql as $$
begin
  if new.body is null then return new; end if;
  new.body := regexp_replace(
    new.body,
    '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}',
    '[coordonnées masquées]', 'g'
  );
  new.body := regexp_replace(
    new.body,
    '[0-9][ .()-]{0,2}[0-9][ .()-]{0,2}[0-9][ .()-]{0,2}[0-9][ .()-]{0,2}[0-9][ .()-]{0,2}[0-9][ .()-]{0,2}[0-9]',
    '[coordonnées masquées]', 'g'
  );
  return new;
end; $$;
drop trigger if exists trg_redact_contact_info on messages;
create trigger trg_redact_contact_info before insert on messages
  for each row execute function redact_contact_info();


-- ============================================================
-- 10) Sèvizi Pro: provider subscription tier
-- ============================================================
alter table providers add column if not exists tier text not null default 'free' check (tier in ('free','pro'));
alter table providers add column if not exists categories service_category[] not null default '{}';
alter table providers add column if not exists pro_since timestamptz;

-- Return columns changed (added tier, categories) — Postgres won't let
-- CREATE OR REPLACE change a table function's output shape, so drop first.
drop function if exists nearby_providers(double precision, double precision, service_category, double precision);
create or replace function nearby_providers(
  lat double precision,
  lng double precision,
  cat service_category default null,
  radius_km double precision default 10
)
returns table (
  id uuid, name text, category service_category,
  rating numeric, reviews int, verified boolean, online boolean,
  missions int, years_active int, response_rate int, bio text,
  tier text, categories service_category[],
  lat double precision, lng double precision, distance_km double precision
)
language sql stable as $$
  select p.id, p.name, p.category, p.rating, p.reviews, p.verified, p.online,
         p.missions, p.years_active, p.response_rate, p.bio,
         p.tier, p.categories,
         st_y(p.geo::geometry) as lat,
         st_x(p.geo::geometry) as lng,
         round((st_distance(p.geo, st_setsrid(st_makepoint(lng, lat),4326)::geography)/1000)::numeric, 2) as distance_km
  from providers p
  where p.online
    and (cat is null or p.category = cat or cat = any(p.categories))
    and st_dwithin(p.geo, st_setsrid(st_makepoint(lng, lat),4326)::geography, radius_km*1000)
  order by (p.tier = 'pro') desc, distance_km;
$$;


-- ============================================================
-- 11) PayDunya: real payment for the Sèvizi Pro subscription
-- ============================================================
create table if not exists pro_payments (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  status text not null default 'pending' check (status in ('pending','completed','failed','cancelled')),
  paydunya_token text unique,
  invoice_url text,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);

alter table pro_payments enable row level security;
drop policy if exists "read own pro payments" on pro_payments;
create policy "read own pro payments" on pro_payments for select using (auth.uid() = user_id);
-- No client insert/update policy: both Edge Functions write via the
-- service-role key, which bypasses RLS entirely.

-- Lock tier/pro_since/commission_discount_*/verified to service-role (or a
-- SECURITY DEFINER function like redeem_discount_code) writes only — a
-- provider's own session cannot self-grant Pro, a commission discount, or
-- the verified badge by writing straight to these columns.
create or replace function protect_provider_tier_columns() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      new.tier := 'free';
      new.pro_since := null;
      new.commission_discount_pct := 0;
      new.commission_discount_until := null;
      new.verified := false;
    elsif tg_op = 'UPDATE' then
      new.tier := old.tier;
      new.pro_since := old.pro_since;
      new.commission_discount_pct := old.commission_discount_pct;
      new.commission_discount_until := old.commission_discount_until;
      new.verified := old.verified;
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_provider_tier on providers;
create trigger trg_protect_provider_tier before insert or update on providers
  for each row execute function protect_provider_tier_columns();


-- ============================================================
-- 12) PayDunya: real client -> provider job payments
-- ============================================================
alter type payment_method add value if not exists 'paydunya';

alter table jobs add column if not exists payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed'));

create table if not exists job_payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  client_id uuid not null references auth.users(id) on delete cascade,
  provider_id uuid not null references providers(id) on delete cascade,
  amount int not null,
  commission int not null,
  net_amount int not null,
  status text not null default 'pending' check (status in ('pending','completed','failed','cancelled')),
  paydunya_token text unique,
  invoice_url text,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);

alter table job_payments enable row level security;
drop policy if exists "job payment parties" on job_payments;
create policy "job payment parties" on job_payments for select using (
  auth.uid() = client_id
  or auth.uid() = (select user_id from providers where id = job_payments.provider_id)
);

create or replace function protect_job_payment_status() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.payment_status := old.payment_status;
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_job_payment_status on jobs;
create trigger trg_protect_job_payment_status before update on jobs
  for each row execute function protect_job_payment_status();


-- ============================================================
-- 13) Provider wallet + manual withdrawal requests
-- ============================================================
-- Admin check as a SECURITY DEFINER function — bypasses RLS internally, so
-- policies that call it don't recurse into profiles' own RLS (an inline
-- `exists (select 1 from profiles where ...)` subquery on a profiles policy
-- would recurse into itself forever; on other tables like this one it's
-- safe either way, but this is used consistently everywhere below).
create or replace function is_admin() returns boolean
language sql security definer stable as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

create table if not exists withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null check (amount > 0),
  method text not null check (method in ('flooz','mixx')),
  phone text not null,
  status text not null default 'pending' check (status in ('pending','sent','rejected')),
  requested_at timestamptz default now(),
  resolved_at timestamptz,
  admin_note text
);

create or replace function provider_wallet_balance(p_provider_id uuid) returns int
language sql stable as $$
  select coalesce((
    select sum(net_amount) from job_payments
    where provider_id = p_provider_id and status = 'completed'
  ), 0) - coalesce((
    select sum(amount) from withdrawal_requests
    where provider_id = p_provider_id and status in ('pending','sent')
  ), 0);
$$;

create or replace function validate_withdrawal_request() returns trigger
language plpgsql as $$
declare v_balance int;
begin
  v_balance := provider_wallet_balance(new.provider_id);
  if new.amount > v_balance then
    raise exception 'Solde insuffisant pour ce retrait (solde disponible : % F).', v_balance;
  end if;
  return new;
end; $$;

drop trigger if exists trg_validate_withdrawal_request on withdrawal_requests;
create trigger trg_validate_withdrawal_request before insert on withdrawal_requests
  for each row execute function validate_withdrawal_request();

alter table withdrawal_requests enable row level security;

drop policy if exists "provider reads own withdrawals" on withdrawal_requests;
create policy "provider reads own withdrawals" on withdrawal_requests for select using (
  auth.uid() = user_id or is_admin()
);

drop policy if exists "provider requests withdrawal" on withdrawal_requests;
create policy "provider requests withdrawal" on withdrawal_requests for insert with check (auth.uid() = user_id);

drop policy if exists "admin resolves withdrawal" on withdrawal_requests;
create policy "admin resolves withdrawal" on withdrawal_requests for update using (is_admin());

create or replace function notify_withdrawal_sent() returns trigger
language plpgsql security definer as $$
begin
  if new.status = 'sent' and old.status is distinct from 'sent' then
    insert into notifications (user_id, type, title, body, action_route)
    values (new.user_id, 'system', 'Retrait envoyé 💸',
            'Votre retrait de ' || new.amount || ' F a été envoyé.',
            '/provider/withdraw');
  end if;
  return new;
end; $$;
drop trigger if exists trg_notify_withdrawal_sent on withdrawal_requests;
create trigger trg_notify_withdrawal_sent after update on withdrawal_requests
  for each row execute function notify_withdrawal_sent();


-- ============================================================
-- 14) Let admins actually see all users/jobs
-- ============================================================
drop policy if exists "admin reads all profiles" on profiles;
create policy "admin reads all profiles" on profiles for select using (is_admin());

drop policy if exists "admin reads all jobs" on jobs;
create policy "admin reads all jobs" on jobs for select using (is_admin());


-- ============================================================
-- 15) Self-service account deletion — protect financial ledger
-- ============================================================
-- See migration_account_deletion.sql for the full explanation. Deleting a
-- user cascades through most tables; these specific foreign keys are
-- switched from CASCADE to SET NULL so a job's payment/earnings record
-- survives even if the client or provider on it later deletes their account.
alter table requests drop constraint if exists requests_client_id_fkey;
alter table requests alter column client_id drop not null;
alter table requests add constraint requests_client_id_fkey
  foreign key (client_id) references auth.users(id) on delete set null;

alter table offers drop constraint if exists offers_provider_id_fkey;
alter table offers alter column provider_id drop not null;
alter table offers add constraint offers_provider_id_fkey
  foreign key (provider_id) references providers(id) on delete set null;

alter table jobs drop constraint if exists jobs_request_id_fkey;
alter table jobs alter column request_id drop not null;
alter table jobs add constraint jobs_request_id_fkey
  foreign key (request_id) references requests(id) on delete set null;

alter table jobs drop constraint if exists jobs_offer_id_fkey;
alter table jobs alter column offer_id drop not null;
alter table jobs add constraint jobs_offer_id_fkey
  foreign key (offer_id) references offers(id) on delete set null;

alter table jobs drop constraint if exists jobs_provider_id_fkey;
alter table jobs alter column provider_id drop not null;
alter table jobs add constraint jobs_provider_id_fkey
  foreign key (provider_id) references providers(id) on delete set null;

alter table jobs drop constraint if exists jobs_client_id_fkey;
alter table jobs alter column client_id drop not null;
alter table jobs add constraint jobs_client_id_fkey
  foreign key (client_id) references auth.users(id) on delete set null;

alter table job_payments drop constraint if exists job_payments_client_id_fkey;
alter table job_payments alter column client_id drop not null;
alter table job_payments add constraint job_payments_client_id_fkey
  foreign key (client_id) references auth.users(id) on delete set null;

alter table job_payments drop constraint if exists job_payments_provider_id_fkey;
alter table job_payments alter column provider_id drop not null;
alter table job_payments add constraint job_payments_provider_id_fkey
  foreign key (provider_id) references providers(id) on delete set null;

alter table pro_payments drop constraint if exists pro_payments_provider_id_fkey;
alter table pro_payments alter column provider_id drop not null;
alter table pro_payments add constraint pro_payments_provider_id_fkey
  foreign key (provider_id) references providers(id) on delete set null;

alter table pro_payments drop constraint if exists pro_payments_user_id_fkey;
alter table pro_payments alter column user_id drop not null;
alter table pro_payments add constraint pro_payments_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table withdrawal_requests drop constraint if exists withdrawal_requests_provider_id_fkey;
alter table withdrawal_requests alter column provider_id drop not null;
alter table withdrawal_requests add constraint withdrawal_requests_provider_id_fkey
  foreign key (provider_id) references providers(id) on delete set null;

alter table withdrawal_requests drop constraint if exists withdrawal_requests_user_id_fkey;
alter table withdrawal_requests alter column user_id drop not null;
alter table withdrawal_requests add constraint withdrawal_requests_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

alter table reviews drop constraint if exists reviews_author_id_fkey;
alter table reviews alter column author_id drop not null;
alter table reviews add constraint reviews_author_id_fkey
  foreign key (author_id) references auth.users(id) on delete set null;

alter table disputes drop constraint if exists disputes_reporter_id_fkey;
alter table disputes alter column reporter_id drop not null;
alter table disputes add constraint disputes_reporter_id_fkey
  foreign key (reporter_id) references auth.users(id) on delete set null;


-- ============================================================
-- 16) New service categories
-- ============================================================
-- jardinage/demenagement/securite/photographe were already shown as
-- browsable tiles on the client "Toutes les catégories" screen but were
-- never real category values — tapping them silently fell back to
-- "plomberie" on the request form. Promoting them to real categories here
-- fixes that, alongside the newly requested services.
alter type service_category add value if not exists 'jardinage';
alter type service_category add value if not exists 'demenagement';
alter type service_category add value if not exists 'securite';
alter type service_category add value if not exists 'photographe';
alter type service_category add value if not exists 'ferrailleur';
alter type service_category add value if not exists 'macon';
alter type service_category add value if not exists 'soudeur';
alter type service_category add value if not exists 'alu';
alter type service_category add value if not exists 'serigraphie';
alter type service_category add value if not exists 'coursier';
alter type service_category add value if not exists 'tapissier';
alter type service_category add value if not exists 'cordonnier';
alter type service_category add value if not exists 'onglerie';
alter type service_category add value if not exists 'impression';
alter type service_category add value if not exists 'esthetique';
alter type service_category add value if not exists 'froid';

-- ============================================================
-- 17) Appointment booking (Beauty & Wellness)
-- ============================================================
-- Any provider can flip `bookable = true` to switch their profile from
-- "Demander un devis" to "Prendre rendez-vous". See migration_booking.sql
-- for the full commented version of this block.
alter table providers add column if not exists bookable boolean not null default false;

create table if not exists provider_services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  name text not null,
  duration_minutes int not null check (duration_minutes > 0),
  price int not null check (price >= 0),
  deposit_amount int not null default 0 check (deposit_amount >= 0),
  active boolean not null default true,
  created_at timestamptz default now()
);
create index if not exists provider_services_provider_idx on provider_services(provider_id);

create table if not exists provider_availability (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  created_at timestamptz default now()
);
create index if not exists provider_availability_provider_idx on provider_availability(provider_id);

create table if not exists appointments (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references providers(id) on delete set null,
  client_id uuid references auth.users(id) on delete set null,
  service_id uuid references provider_services(id) on delete set null,
  service_name text not null,
  price int not null,
  duration_minutes int not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed','cancelled','completed','no_show')),
  deposit_amount int not null default 0,
  deposit_status text not null default 'pending' check (deposit_status in ('none','pending','paid','failed')),
  paydunya_token text unique,
  invoice_url text,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);
create index if not exists appointments_provider_idx on appointments(provider_id);
create index if not exists appointments_client_idx on appointments(client_id);
create index if not exists appointments_starts_idx on appointments(provider_id, starts_at);

alter table provider_services   enable row level security;
alter table provider_availability enable row level security;
alter table appointments        enable row level security;

create policy "services readable"    on provider_services    for select using (true);
create policy "own services"         on provider_services    for all using (
  exists (select 1 from providers p where p.id = provider_services.provider_id and p.user_id = auth.uid())
);

create policy "availability readable" on provider_availability for select using (true);
create policy "own availability"      on provider_availability for all using (
  exists (select 1 from providers p where p.id = provider_availability.provider_id and p.user_id = auth.uid())
);

create policy "appointment parties"  on appointments for select using (
  auth.uid() = client_id or auth.uid() = (select user_id from providers where id = appointments.provider_id) or is_admin()
);
create policy "client cancels own appointment" on appointments for update using (
  auth.uid() = client_id
);
create policy "provider manages own appointment" on appointments for update using (
  auth.uid() = (select user_id from providers where id = appointments.provider_id)
);

create or replace function protect_appointment_deposit_status() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.deposit_status := old.deposit_status;
    new.paydunya_token := old.paydunya_token;
    new.invoice_url := old.invoice_url;
  end if;
  return new;
end; $$;
create trigger trg_protect_appointment_deposit_status before update on appointments
  for each row execute function protect_appointment_deposit_status();

create or replace function notify_appointment_booked() returns trigger
language plpgsql security definer as $$
declare v_provider_user uuid; v_client_name text;
begin
  if new.deposit_status in ('paid', 'none') and (old is null or old.deposit_status is distinct from new.deposit_status) then
    select user_id into v_provider_user from providers where id = new.provider_id;
    select coalesce(full_name, 'Client') into v_client_name from profiles where id = new.client_id;
    if v_provider_user is not null then
      insert into notifications (user_id, type, title, body, action_route)
      values (v_provider_user, 'system', 'Nouveau rendez-vous 📅',
              v_client_name || ' a réservé ' || new.service_name || '.', '/provider/agenda');
    end if;
    if new.client_id is not null then
      insert into notifications (user_id, type, title, body, action_route)
      values (new.client_id, 'system', 'Rendez-vous confirmé ✅',
              'Votre rendez-vous pour ' || new.service_name || ' est confirmé.', '/client/appointments');
    end if;
  end if;
  return new;
end; $$;
create trigger trg_notify_appointment_booked after insert or update on appointments
  for each row execute function notify_appointment_booked();

-- ============================================================
-- 18) Discount codes (commission + Sèvizi Pro membership)
-- ============================================================
create table if not exists discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label text,
  kind text not null check (kind in ('percent', 'flat')),
  applies_to text not null check (applies_to in ('commission', 'membership', 'both')),
  value int not null check (value >= 0),
  duration_days int,
  max_redemptions int,
  redemption_count int not null default 0,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists discount_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references discount_codes(id) on delete cascade,
  provider_id uuid references providers(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  purpose text not null check (purpose in ('commission', 'membership')),
  amount_saved int,
  created_at timestamptz default now(),
  unique (code_id, provider_id)
);

alter table providers add column if not exists commission_discount_pct int not null default 0 check (commission_discount_pct between 0 and 100);
alter table providers add column if not exists commission_discount_until timestamptz;
alter table pro_payments add column if not exists discount_code_id uuid references discount_codes(id) on delete set null;
alter table pro_payments add column if not exists discount_amount int not null default 0;

alter table discount_codes       enable row level security;
alter table discount_redemptions enable row level security;

create policy "admin manages discount codes" on discount_codes for all using (is_admin());
create policy "admin reads all redemptions"  on discount_redemptions for select using (is_admin());
create policy "provider reads own redemptions" on discount_redemptions for select using (auth.uid() = user_id);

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

  select * into v_code from discount_codes where code = upper(trim(p_code));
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

-- ============================================================
-- 19) "Devis sur place" — site visit required before a firm quote
-- ============================================================
alter table offers add column if not exists visit_required boolean not null default false;
alter table offers add column if not exists price_max int;

-- ============================================================
-- 20) Shareable booking link for Sèvizi Pro providers
-- ============================================================
alter table providers add column if not exists username text unique;
do $$ begin
  alter table providers add constraint providers_username_format
    check (username is null or username ~ '^[a-z0-9-]{3,30}$');
exception when duplicate_object then null;
end $$;

-- ============================================================
-- 21) Service photos + admin activity-feed read access
-- ============================================================
alter table provider_services add column if not exists photo_url text;
drop policy if exists "admin reads all job payments" on job_payments;
create policy "admin reads all job payments" on job_payments for select using (is_admin());
drop policy if exists "admin reads all pro payments" on pro_payments;
create policy "admin reads all pro payments" on pro_payments for select using (is_admin());

-- ============================================================
-- 22) Admin can close/cancel a stale open request
-- ============================================================
drop policy if exists "admin manages requests" on requests;
create policy "admin manages requests" on requests for update using (is_admin());

-- ============================================================
-- 23) Sèvi Go — POS / invoicing module (core)
-- ============================================================
create table if not exists sevigo_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id text not null default 'payg' check (plan_id in ('payg','starter','growth','unlimited')),
  cycle_start timestamptz not null default date_trunc('month', now()),
  invoices_this_cycle int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists sevigo_business_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  business_name text not null,
  logo_url text,
  brand_color text,
  contact_email text,
  contact_phone text,
  address text,
  updated_at timestamptz default now()
);

create table if not exists sevigo_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  number text not null,
  client_name text not null,
  client_contact text,
  client_email text,
  discount_pct numeric,
  discount_flat int,
  subtotal int not null default 0,
  total int not null default 0,
  status text not null default 'draft' check (status in ('pending_fee','draft','sent','paid','overdue','cancelled')),
  template text not null default 'classic' check (template in ('classic','modern','minimal')),
  due_date timestamptz,
  notes text,
  payment_url text,
  paydunya_token text unique,
  created_at timestamptz default now(),
  paid_at timestamptz
);
create index if not exists sevigo_invoices_user_idx on sevigo_invoices(user_id, created_at desc);
create unique index if not exists sevigo_invoices_user_number_idx on sevigo_invoices(user_id, number);

create table if not exists sevigo_invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references sevigo_invoices(id) on delete cascade,
  description text not null,
  quantity numeric not null default 1 check (quantity > 0),
  unit_price int not null check (unit_price >= 0),
  discount_pct numeric
);
create index if not exists sevigo_invoice_items_invoice_idx on sevigo_invoice_items(invoice_id);

create table if not exists sevigo_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references sevigo_invoices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  sevigo_fee int not null default 0,
  net_amount int not null,
  status text not null default 'pending' check (status in ('pending','completed','failed','cancelled')),
  paydunya_token text unique,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);
create index if not exists sevigo_invoice_payments_invoice_idx on sevigo_invoice_payments(invoice_id);

alter table sevigo_subscriptions      enable row level security;
alter table sevigo_business_profiles  enable row level security;
alter table sevigo_invoices           enable row level security;
alter table sevigo_invoice_items      enable row level security;
alter table sevigo_invoice_payments   enable row level security;

drop policy if exists "own subscription" on sevigo_subscriptions;
create policy "own subscription"      on sevigo_subscriptions     for all using (auth.uid() = user_id);
drop policy if exists "own business profile" on sevigo_business_profiles;
create policy "own business profile"  on sevigo_business_profiles for all using (auth.uid() = user_id);
drop policy if exists "own invoices" on sevigo_invoices;
create policy "own invoices"          on sevigo_invoices          for all using (auth.uid() = user_id);
drop policy if exists "own invoice items" on sevigo_invoice_items;
create policy "own invoice items"     on sevigo_invoice_items     for all using (
  exists (select 1 from sevigo_invoices i where i.id = sevigo_invoice_items.invoice_id and i.user_id = auth.uid())
);
drop policy if exists "own invoice payments" on sevigo_invoice_payments;
create policy "own invoice payments"  on sevigo_invoice_payments  for select using (auth.uid() = user_id);

create or replace function protect_sevigo_invoice_payment_fields() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.payment_url := old.payment_url;
    new.paydunya_token := old.paydunya_token;
    new.paid_at := old.paid_at;
  end if;
  return new;
end; $$;
drop trigger if exists trg_protect_sevigo_invoice_payment_fields on sevigo_invoices;
create trigger trg_protect_sevigo_invoice_payment_fields before update on sevigo_invoices
  for each row execute function protect_sevigo_invoice_payment_fields();

create or replace function bump_sevigo_invoice_usage() returns trigger
language plpgsql security definer as $$
begin
  insert into sevigo_subscriptions (user_id, invoices_this_cycle)
  values (new.user_id, 1)
  on conflict (user_id) do update
    set invoices_this_cycle = sevigo_subscriptions.invoices_this_cycle + 1,
        updated_at = now();
  return new;
end; $$;
drop trigger if exists trg_bump_sevigo_invoice_usage on sevigo_invoices;
create trigger trg_bump_sevigo_invoice_usage after insert on sevigo_invoices
  for each row execute function bump_sevigo_invoice_usage();

-- ============================================================
-- 24) Sèvi Go — invoice generation-fee gate
-- ============================================================
create table if not exists sevigo_invoice_generation_fees (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references sevigo_invoices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  status text not null default 'pending' check (status in ('pending','completed','failed','cancelled')),
  paydunya_token text unique,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);
create index if not exists sevigo_invoice_generation_fees_invoice_idx on sevigo_invoice_generation_fees(invoice_id);
alter table sevigo_invoice_generation_fees enable row level security;
drop policy if exists "own generation fees" on sevigo_invoice_generation_fees;
create policy "own generation fees" on sevigo_invoice_generation_fees for select using (auth.uid() = user_id);

-- ============================================================
-- 25) Sèvi Go — paid-plan payments + wallet integration
-- ============================================================
create table if not exists sevigo_plan_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null check (plan_id in ('starter','growth','unlimited')),
  amount int not null,
  status text not null default 'pending' check (status in ('pending','completed','failed','cancelled')),
  paydunya_token text unique,
  created_at timestamptz default now(),
  confirmed_at timestamptz
);
alter table sevigo_plan_payments enable row level security;
drop policy if exists "own plan payments" on sevigo_plan_payments;
create policy "own plan payments" on sevigo_plan_payments for select using (auth.uid() = user_id);

create or replace function provider_wallet_balance(p_provider_id uuid) returns int
language sql stable as $$
  select coalesce((
    select sum(net_amount) from job_payments
    where provider_id = p_provider_id and status = 'completed'
  ), 0)
  + coalesce((
    select sum(sip.net_amount) from sevigo_invoice_payments sip
    where sip.status = 'completed'
      and sip.user_id = (select user_id from providers where id = p_provider_id)
  ), 0)
  - coalesce((
    select sum(amount) from withdrawal_requests
    where provider_id = p_provider_id and status in ('pending','sent')
  ), 0);
$$;

create or replace function sevigo_wallet_balance(p_user_id uuid) returns int
language sql stable as $$
  select coalesce((
    select sum(net_amount) from sevigo_invoice_payments
    where user_id = p_user_id and status = 'completed'
  ), 0) - coalesce((
    select sum(amount) from withdrawal_requests
    where user_id = p_user_id and provider_id is null and status in ('pending','sent')
  ), 0);
$$;

create or replace function validate_withdrawal_request() returns trigger
language plpgsql as $$
declare v_balance int;
begin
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
-- 26) Admin hierarchy — super admins + exclusive admin accounts
-- ============================================================
-- See migration_admin_hierarchy.sql for full commentary. An account is
-- either a normal user (client/prestataire) OR an admin, never both.

alter table profiles add column if not exists is_super_admin boolean not null default false;
alter table profiles add column if not exists force_password_change boolean not null default false;

update profiles set is_super_admin = true where is_admin = true and not is_super_admin;

create or replace function is_super_admin() returns boolean
language sql security definer stable as $$
  select coalesce((select is_super_admin from profiles where id = auth.uid()), false);
$$;

create or replace function lock_admin_flags() returns trigger
language plpgsql as $$
begin
  if auth.role() is distinct from 'service_role' then
    new.is_admin := old.is_admin;
    new.is_super_admin := old.is_super_admin;
    if new.force_password_change and not old.force_password_change then
      new.force_password_change := old.force_password_change;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_lock_admin_flags on profiles;
create trigger trg_lock_admin_flags before update on profiles
  for each row execute function lock_admin_flags();

create or replace function block_admin_as_provider() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from profiles where id = new.user_id and is_admin) then
    raise exception 'Un compte administrateur ne peut pas être prestataire.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_block_admin_as_provider on providers;
create trigger trg_block_admin_as_provider before insert or update of user_id on providers
  for each row execute function block_admin_as_provider();

create or replace function block_admin_as_client() returns trigger
language plpgsql as $$
begin
  if new.client_id is not null and exists (select 1 from profiles where id = new.client_id and is_admin) then
    raise exception 'Un compte administrateur ne peut pas publier de demandes.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_block_admin_as_client on requests;
create trigger trg_block_admin_as_client before insert on requests
  for each row execute function block_admin_as_client();

-- ============================================================
-- 27) Admin broadcast notifications
-- ============================================================
-- See migration_admin_broadcast.sql for full commentary.

create or replace function admin_broadcast_notification(
  p_audience text, p_title text, p_body text, p_action_route text default null
) returns int
language plpgsql security definer as $$
declare v_count int;
begin
  if not is_admin() then
    raise exception 'Réservé aux administrateurs.';
  end if;
  if p_audience not in ('client', 'prestataire', 'all') then
    raise exception 'Audience invalide.';
  end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_body), '') = '' then
    raise exception 'Titre et message requis.';
  end if;

  insert into notifications (user_id, type, title, body, action_route)
  select id, 'system', p_title, p_body, p_action_route
  from profiles
  where not is_admin
    and (p_audience = 'all' or role = p_audience::user_role);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ============================================================
-- 28) Request creation rate limit (spam/bot protection)
-- ============================================================
-- See migration_request_rate_limit.sql for full commentary.

create or replace function enforce_request_rate_limit() returns trigger
language plpgsql as $$
declare
  v_recent_count int;
  v_daily_count int;
begin
  if new.client_id is null then
    return new;
  end if;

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

drop trigger if exists trg_enforce_request_rate_limit on requests;
create trigger trg_enforce_request_rate_limit before insert on requests
  for each row execute function enforce_request_rate_limit();

-- ============================================================
-- 29) Affiliate/referral program
-- ============================================================
-- See migration_referral_program.sql for full commentary.

create table if not exists referral_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  code text not null unique,
  created_at timestamptz default now()
);
alter table referral_codes enable row level security;
drop policy if exists "referral codes readable" on referral_codes;
create policy "referral codes readable" on referral_codes for select using (true);
drop policy if exists "own referral code insert" on referral_codes;
create policy "own referral code insert" on referral_codes for insert with check (auth.uid() = user_id);

create table if not exists referral_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  kind text not null check (kind in ('bonus_referrer', 'bonus_referee', 'spend_pro', 'spend_sevigo_plan', 'spend_sevigo_fee')),
  related_user_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz default now()
);
alter table referral_credits enable row level security;
drop policy if exists "own referral credits" on referral_credits;
create policy "own referral credits" on referral_credits for select using (auth.uid() = user_id);

create table if not exists referral_signups (
  id uuid primary key default gen_random_uuid(),
  referee_id uuid not null unique references auth.users(id) on delete cascade,
  referrer_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  created_at timestamptz default now()
);
alter table referral_signups enable row level security;
drop policy if exists "own referral signup" on referral_signups;
create policy "own referral signup" on referral_signups for select using (auth.uid() = referee_id or auth.uid() = referrer_id);

create or replace function referral_credit_balance(p_user_id uuid) returns int
language sql security definer stable as $$
  select coalesce(sum(amount), 0) from referral_credits where user_id = p_user_id;
$$;

create or replace function redeem_referral_code(p_code text) returns json
language plpgsql security definer as $$
declare
  v_referrer_id uuid;
  v_referee_id uuid := auth.uid();
begin
  if v_referee_id is null then
    raise exception 'Non connecté';
  end if;
  if exists (select 1 from referral_signups where referee_id = v_referee_id) then
    raise exception 'Vous avez déjà utilisé un code de parrainage.';
  end if;

  select user_id into v_referrer_id from referral_codes where code = upper(trim(p_code));
  if v_referrer_id is null then
    raise exception 'Code de parrainage introuvable.';
  end if;
  if v_referrer_id = v_referee_id then
    raise exception 'Vous ne pouvez pas utiliser votre propre code.';
  end if;

  insert into referral_signups (referee_id, referrer_id, code) values (v_referee_id, v_referrer_id, upper(trim(p_code)));

  insert into referral_credits (user_id, amount, kind, related_user_id, note)
  values (v_referrer_id, 300, 'bonus_referrer', v_referee_id, 'Filleul inscrit');
  insert into referral_credits (user_id, amount, kind, related_user_id, note)
  values (v_referee_id, 300, 'bonus_referee', v_referrer_id, 'Bonus de bienvenue (parrainage)');

  return json_build_object('ok', true);
end;
$$;

alter table pro_payments add column if not exists referral_credit_applied int not null default 0;
alter table sevigo_plan_payments add column if not exists referral_credit_applied int not null default 0;
alter table sevigo_invoice_generation_fees add column if not exists referral_credit_applied int not null default 0;

-- ============================================================
-- 30) Lock down verification / disputes / ID+CFE document storage
-- ============================================================
-- Sèvizi — lock down verification, disputes, and ID/CFE document storage
-- Run in Supabase → SQL Editor (idempotent).
--
-- Audit findings fixed here:
--  1. verification_requests was readable AND updatable by everyone
--     (using (true)) — any user could approve their own verification.
--  2. disputes was readable and updatable by everyone.
--  3. ID / CFE uploads lived in the PUBLIC 'documents' bucket — anyone with
--     a URL could open them. They now go to a private 'verification-docs'
--     bucket (signed, short-lived URLs for admins only). The public
--     'documents' bucket stays for gallery / service photos / invoice logos,
--     which are meant to be shown to other users.
--  4. protect_provider_tier_columns reverted providers.verified for EVERY
--     authenticated caller, admins included — so approving a verification
--     marked the request approved but never turned the badge on.
--  5. profiles.verified had no protection at all — a client could set their
--     own verified badge.

-- ---- 1) verification_requests ----
drop policy if exists "read verifications" on verification_requests;
drop policy if exists "update verifications" on verification_requests;
drop policy if exists "own or admin reads verifications" on verification_requests;
create policy "own or admin reads verifications" on verification_requests
  for select using (auth.uid() = user_id or is_admin());
drop policy if exists "admin updates verifications" on verification_requests;
create policy "admin updates verifications" on verification_requests
  for update using (is_admin());

-- ---- 2) disputes ----
drop policy if exists "read disputes" on disputes;
drop policy if exists "update disputes" on disputes;
drop policy if exists "reporter or admin reads disputes" on disputes;
create policy "reporter or admin reads disputes" on disputes
  for select using (auth.uid() = reporter_id or is_admin());
drop policy if exists "admin updates disputes" on disputes;
create policy "admin updates disputes" on disputes
  for update using (is_admin());

-- ---- 3) verified flag: only an admin (or service role) may change it ----
create or replace function protect_provider_tier_columns() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      new.tier := 'free';
      new.pro_since := null;
      new.commission_discount_pct := 0;
      new.commission_discount_until := null;
      new.verified := false;
    elsif tg_op = 'UPDATE' then
      new.tier := old.tier;
      new.pro_since := old.pro_since;
      new.commission_discount_pct := old.commission_discount_pct;
      new.commission_discount_until := old.commission_discount_until;
      -- Admin approving a verification is the one legitimate client-side
      -- change to this flag.
      if not is_admin() then
        new.verified := old.verified;
      end if;
    end if;
  end if;
  return new;
end; $$;

create or replace function protect_profile_verified() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and not is_admin() then
    if tg_op = 'INSERT' then
      new.verified := false;
    else
      new.verified := old.verified;
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_profile_verified on profiles;
create trigger trg_protect_profile_verified before insert or update on profiles
  for each row execute function protect_profile_verified();

-- ---- 4) private bucket for ID / CFE documents ----
insert into storage.buckets (id, name, public) values ('verification-docs', 'verification-docs', false)
on conflict (id) do update set public = false;

drop policy if exists "upload verification docs" on storage.objects;
create policy "upload verification docs" on storage.objects
  for insert to authenticated with check (bucket_id = 'verification-docs');

-- Owner (file name starts with "<folder>/<their uid>-") or admin can read.
drop policy if exists "read verification docs" on storage.objects;
create policy "read verification docs" on storage.objects
  for select to authenticated using (
    bucket_id = 'verification-docs'
    and (is_admin() or name like '%/' || auth.uid()::text || '-%')
  );

-- The public bucket must no longer accept ID / CFE uploads (older app
-- builds still upload there; they'll get an upload error until updated
-- rather than silently leaking IDs into a public bucket).
drop policy if exists "upload documents" on storage.objects;
create policy "upload documents" on storage.objects
  for insert with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] not in ('id-docs', 'trade-docs')
  );

-- ============================================================
-- 31) Restrict who can read service requests
-- ============================================================
-- Sèvizi — stop exposing every service request to everyone
-- Run in Supabase → SQL Editor (idempotent).
--
-- "requests readable" was `using (true)`: any visitor — even logged out —
-- could read every request's description, address label and exact
-- coordinates. Request text routinely contains personal details (phone
-- numbers, names, home locations).
--
-- Who legitimately needs to read a request row:
--   * its owner (the client)
--   * admins
--   * providers browsing OPEN requests (nearby_requests is SECURITY INVOKER,
--     so it depends on this policy) — any account with a provider listing
--   * a provider who already has an offer or a job on it, even after it
--     closes (their offers/earnings/thread screens embed the request)

drop policy if exists "requests readable" on requests;
drop policy if exists "requests visible to parties" on requests;
create policy "requests visible to parties" on requests for select using (
  auth.uid() = client_id
  or is_admin()
  or (status = 'ouverte' and exists (select 1 from providers p where p.user_id = auth.uid()))
  or exists (
    select 1 from offers o join providers p on p.id = o.provider_id
    where o.request_id = requests.id and p.user_id = auth.uid()
  )
  or exists (
    select 1 from jobs j join providers p on p.id = j.provider_id
    where j.request_id = requests.id and p.user_id = auth.uid()
  )
);

-- ============================================================
-- 32) Rate limits on offers, messages, appointments, disputes, verification
-- ============================================================
-- Sèvizi — rate limits on everything a user can spam
-- Run in Supabase → SQL Editor (idempotent).
--
-- migration_request_rate_limit.sql already covers request creation (a bot
-- posted 27 fake requests). Same approach for the other write paths an
-- automated account could flood. Thresholds sit well above real usage
-- (observed peaks: 2 messages/minute, 6 offers/hour) so they only ever bite
-- scripts. Enforced in the database, so they apply to the web app, the
-- Android app and direct API calls alike.
--
--   offers                 8 / 5 min,   40 / 24 h   per provider
--   messages              20 / 1 min,  300 / 1 h    per sender
--   appointments           5 / 1 h,     15 / 24 h   per client
--   disputes               5 / 24 h                 per reporter
--   verification_requests  3 / 24 h                 per user

create or replace function assert_under_rate_limit(
  p_table text, p_col text, p_id uuid, p_window interval, p_max int, p_message text
) returns void
language plpgsql as $$
declare v_count int;
begin
  if p_id is null then return; end if;
  execute format('select count(*) from %I where %I = $1 and created_at > now() - $2', p_table, p_col)
    into v_count using p_id, p_window;
  if v_count >= p_max then
    raise exception '%', p_message using errcode = 'P0001';
  end if;
end;
$$;

create or replace function rl_offers() returns trigger language plpgsql as $$
begin
  perform assert_under_rate_limit('offers', 'provider_id', new.provider_id, interval '5 minutes', 8,
    'Trop d''offres envoyées en peu de temps. Patientez quelques minutes.');
  perform assert_under_rate_limit('offers', 'provider_id', new.provider_id, interval '24 hours', 40,
    'Limite quotidienne d''offres atteinte. Réessayez demain.');
  return new;
end; $$;
drop trigger if exists trg_rl_offers on offers;
create trigger trg_rl_offers before insert on offers for each row execute function rl_offers();

create or replace function rl_messages() returns trigger language plpgsql as $$
begin
  perform assert_under_rate_limit('messages', 'sender_id', new.sender_id, interval '1 minute', 20,
    'Vous envoyez trop de messages. Patientez un instant.');
  perform assert_under_rate_limit('messages', 'sender_id', new.sender_id, interval '1 hour', 300,
    'Limite horaire de messages atteinte. Réessayez plus tard.');
  return new;
end; $$;
drop trigger if exists trg_rl_messages on messages;
create trigger trg_rl_messages before insert on messages for each row execute function rl_messages();

create or replace function rl_appointments() returns trigger language plpgsql as $$
begin
  perform assert_under_rate_limit('appointments', 'client_id', new.client_id, interval '1 hour', 5,
    'Trop de réservations en peu de temps. Réessayez plus tard.');
  perform assert_under_rate_limit('appointments', 'client_id', new.client_id, interval '24 hours', 15,
    'Limite quotidienne de réservations atteinte. Réessayez demain.');
  return new;
end; $$;
drop trigger if exists trg_rl_appointments on appointments;
create trigger trg_rl_appointments before insert on appointments for each row execute function rl_appointments();

create or replace function rl_disputes() returns trigger language plpgsql as $$
begin
  perform assert_under_rate_limit('disputes', 'reporter_id', new.reporter_id, interval '24 hours', 5,
    'Limite quotidienne de signalements atteinte.');
  return new;
end; $$;
drop trigger if exists trg_rl_disputes on disputes;
create trigger trg_rl_disputes before insert on disputes for each row execute function rl_disputes();

create or replace function rl_verification_requests() returns trigger language plpgsql as $$
begin
  perform assert_under_rate_limit('verification_requests', 'user_id', new.user_id, interval '24 hours', 3,
    'Trop de demandes de vérification aujourd''hui. Réessayez demain.');
  return new;
end; $$;
drop trigger if exists trg_rl_verification_requests on verification_requests;
create trigger trg_rl_verification_requests before insert on verification_requests for each row execute function rl_verification_requests();

-- ============================================================
-- 33) Test / automated accounts (hidden from real users)
-- ============================================================
-- Sèvizi — flag automated/test accounts so they stop polluting the marketplace
-- Run in Supabase → SQL Editor (idempotent).
--
-- Every Android release submitted to the Play Store triggers Google's
-- pre-launch report, which logs into the app with the test credentials and
-- taps through everything: it posted "urgent" requests (always the same
-- description and phone number) in a burst after each build, and the same
-- account is also a Pro "Test Company" provider that sends offers. Those
-- landed in the admin open-requests queue, in providers' request feeds and
-- in clients' provider search.
--
-- profiles.is_test marks such an account. It is set by an admin/service role
-- only (never by the user — otherwise a spammer could flag themselves to hide
-- from the admin queue). The account keeps working normally for the tester;
-- its requests and provider listing are just invisible to real users.

alter table profiles add column if not exists is_test boolean not null default false;

-- Never client-settable: reset on insert and update unless admin/service role.
create or replace function protect_profile_verified() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and not is_admin() then
    if tg_op = 'INSERT' then
      new.verified := false;
      new.is_test := false;
    else
      new.verified := old.verified;
      new.is_test := old.is_test;
    end if;
  end if;
  return new;
end; $$;

-- SECURITY DEFINER so any signed-in user's query can ask this without being
-- allowed to read other people's profile rows.
create or replace function is_test_account(p_user_id uuid) returns boolean
language sql security definer stable as $$
  select coalesce((select is_test from profiles where id = p_user_id), false);
$$;

-- Providers browse open requests: hide test accounts' requests from them.
-- (Owner, admins, and providers who already have an offer/job are unchanged.)
drop policy if exists "requests visible to parties" on requests;
create policy "requests visible to parties" on requests for select using (
  auth.uid() = client_id
  or is_admin()
  or (status = 'ouverte'
      and not is_test_account(client_id)
      and exists (select 1 from providers p where p.user_id = auth.uid()))
  or exists (
    select 1 from offers o join providers p on p.id = o.provider_id
    where o.request_id = requests.id and p.user_id = auth.uid()
  )
  or exists (
    select 1 from jobs j join providers p on p.id = j.provider_id
    where j.request_id = requests.id and p.user_id = auth.uid()
  )
);

-- Clients searching for providers: hide test accounts' provider listings.
create or replace function nearby_providers(
  lat double precision, lng double precision,
  cat service_category default null, radius_km double precision default 10
) returns table(id uuid, name text, category service_category, rating numeric, reviews integer,
  verified boolean, online boolean, missions integer, years_active integer, response_rate integer,
  bio text, tier text, categories service_category[], lat double precision, lng double precision,
  distance_km double precision)
language sql stable as $$
  select p.id, p.name, p.category, p.rating, p.reviews, p.verified, p.online,
         p.missions, p.years_active, p.response_rate, p.bio,
         p.tier, p.categories,
         st_y(p.geo::geometry) as lat,
         st_x(p.geo::geometry) as lng,
         round((st_distance(p.geo, st_setsrid(st_makepoint(lng, lat),4326)::geography)/1000)::numeric, 2) as distance_km
  from providers p
  where p.online
    and not is_test_account(p.user_id)
    and (cat is null or p.category = cat or cat = any(p.categories))
    and st_dwithin(p.geo, st_setsrid(st_makepoint(lng, lat),4326)::geography, radius_km*1000)
  order by (p.tier = 'pro') desc, distance_km;
$$;

-- ============================================================
-- 34) Block self-granted Sèvi Go plans
-- ============================================================
-- Sèvizi — stop users from granting themselves a paid Sèvi Go plan
-- Run in Supabase → SQL Editor (idempotent).
--
-- The "own subscription" policy is `for all using (auth.uid() = user_id)`,
-- so any signed-in user could write plan_id = 'unlimited' (or reset their
-- invoice counter) straight into their own row and skip the monthly fee —
-- the payment gate only existed in the app. Paid plans may only be written
-- by the service role (sevigo-plan-payment-webhook / sevigo-create-plan-payment).
--
-- A user may still: downgrade to 'payg' (free) and have the usage counter
-- bumped by bump_sevigo_invoice_usage. pg_trigger_depth() tells those two
-- apart: a direct user write runs at depth 1, the counter bump (an upsert
-- fired from inside the invoice trigger) runs deeper.

create or replace function protect_sevigo_subscription() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and pg_trigger_depth() = 1 then
    if tg_op = 'INSERT' then
      new.plan_id := 'payg';
      new.invoices_this_cycle := 0;
    else
      if new.plan_id is distinct from old.plan_id and new.plan_id <> 'payg' then
        new.plan_id := old.plan_id;
      end if;
      new.invoices_this_cycle := old.invoices_this_cycle;
      new.cycle_start := old.cycle_start;
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists trg_protect_sevigo_subscription on sevigo_subscriptions;
create trigger trg_protect_sevigo_subscription before insert or update on sevigo_subscriptions
  for each row execute function protect_sevigo_subscription();

-- ============================================================
-- 35) Sèvi Go POS & inventory (Unlimited)
-- ============================================================
-- Sèvi Go — POS & inventory (Unlimited plan)
-- Run in Supabase → SQL Editor (idempotent). Requires
-- migration_protect_sevigo_subscription.sql (so the plan check can be trusted).
--
-- Deliberately separate from invoicing: sales are NOT invoices, never touch
-- sevigo_invoices / invoices_this_cycle / generation fees, and have no
-- PayDunya step — the seller records how they were paid (cash, or mobile
-- money received on their own number) at the till.
--
-- Sales are written ONLY through sevigo_create_sale / sevigo_void_sale
-- (SECURITY DEFINER): prices come from the products table (never from the
-- client), stock is checked and decremented in the same transaction, and a
-- sale that can't be fully covered by stock fails as a whole.

create or replace function sevigo_has_pos(p_user_id uuid) returns boolean
language sql security definer stable as $$
  select exists (select 1 from sevigo_subscriptions where user_id = p_user_id and plan_id = 'unlimited');
$$;

-- ---- Products / stock ----
create table if not exists sevigo_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  price int not null check (price between 0 and 100000000),
  stock int not null default 0 check (stock >= 0),
  low_stock_threshold int not null default 5 check (low_stock_threshold >= 0),
  photo_url text,
  active boolean not null default true,   -- archived products stay in sales history
  created_at timestamptz default now()
);
create index if not exists sevigo_products_user_idx on sevigo_products(user_id);
alter table sevigo_products enable row level security;
drop policy if exists "own products read" on sevigo_products;
create policy "own products read" on sevigo_products for select using (auth.uid() = user_id);
drop policy if exists "own products insert" on sevigo_products;
create policy "own products insert" on sevigo_products for insert
  with check (auth.uid() = user_id and sevigo_has_pos(auth.uid()));
drop policy if exists "own products update" on sevigo_products;
create policy "own products update" on sevigo_products for update
  using (auth.uid() = user_id and sevigo_has_pos(auth.uid()))
  with check (auth.uid() = user_id);

-- ---- Sales ----
create table if not exists sevigo_sales (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  seq int not null,
  number text not null,
  total int not null default 0,
  payment_method text not null check (payment_method in ('cash', 'mobile')),
  status text not null default 'completed' check (status in ('completed', 'voided')),
  created_at timestamptz default now(),
  voided_at timestamptz,
  unique (user_id, seq)
);
create table if not exists sevigo_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sevigo_sales(id) on delete cascade,
  product_id uuid references sevigo_products(id) on delete set null,
  name text not null,
  unit_price int not null,
  qty int not null check (qty > 0),
  line_total int not null
);
create index if not exists sevigo_sales_user_idx on sevigo_sales(user_id, created_at desc);
create index if not exists sevigo_sale_items_sale_idx on sevigo_sale_items(sale_id);
alter table sevigo_sales enable row level security;
alter table sevigo_sale_items enable row level security;
drop policy if exists "own sales read" on sevigo_sales;
create policy "own sales read" on sevigo_sales for select using (auth.uid() = user_id);
drop policy if exists "own sale items read" on sevigo_sale_items;
create policy "own sale items read" on sevigo_sale_items for select
  using (exists (select 1 from sevigo_sales s where s.id = sale_id and s.user_id = auth.uid()));
-- No insert/update/delete policies: only the two functions below write here.

create or replace function sevigo_create_sale(p_items jsonb, p_method text) returns json
language plpgsql security definer as $$
declare
  v_uid uuid := auth.uid();
  v_sale_id uuid;
  v_seq int;
  v_total int := 0;
  v_item jsonb;
  v_qty int;
  v_prod sevigo_products%rowtype;
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  if not sevigo_has_pos(v_uid) then
    raise exception 'La caisse est réservée à la formule Unlimited.';
  end if;
  if p_method not in ('cash', 'mobile') then raise exception 'Mode de paiement invalide.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then
    raise exception 'Panier vide.';
  end if;

  perform pg_advisory_xact_lock(hashtext('sevigo_sale:' || v_uid::text));
  select coalesce(max(seq), 0) + 1 into v_seq from sevigo_sales where user_id = v_uid;
  insert into sevigo_sales (user_id, seq, number, payment_method)
  values (v_uid, v_seq, 'V-' || lpad(v_seq::text, 4, '0'), p_method)
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 10000 then raise exception 'Quantité invalide.'; end if;
    select * into v_prod from sevigo_products
      where id = (v_item ->> 'productId')::uuid and user_id = v_uid and active
      for update;
    if not found then raise exception 'Produit introuvable ou archivé.'; end if;
    if v_prod.stock < v_qty then
      raise exception 'Stock insuffisant pour « % » (reste %).', v_prod.name, v_prod.stock;
    end if;
    update sevigo_products set stock = stock - v_qty where id = v_prod.id;
    insert into sevigo_sale_items (sale_id, product_id, name, unit_price, qty, line_total)
    values (v_sale_id, v_prod.id, v_prod.name, v_prod.price, v_qty, v_prod.price * v_qty);
    v_total := v_total + v_prod.price * v_qty;
  end loop;

  update sevigo_sales set total = v_total where id = v_sale_id;
  return json_build_object('id', v_sale_id, 'number', 'V-' || lpad(v_seq::text, 4, '0'), 'total', v_total);
end; $$;

-- Cancels a sale made by mistake and puts the stock back.
create or replace function sevigo_void_sale(p_sale_id uuid) returns void
language plpgsql security definer as $$
declare
  v_uid uuid := auth.uid();
  v_sale sevigo_sales%rowtype;
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  select * into v_sale from sevigo_sales where id = p_sale_id and user_id = v_uid for update;
  if not found then raise exception 'Vente introuvable.'; end if;
  if v_sale.status <> 'completed' then raise exception 'Cette vente est déjà annulée.'; end if;
  update sevigo_products p set stock = p.stock + i.qty
    from sevigo_sale_items i where i.sale_id = p_sale_id and i.product_id = p.id;
  update sevigo_sales set status = 'voided', voided_at = now() where id = p_sale_id;
end; $$;

revoke all on function sevigo_create_sale(jsonb, text) from public, anon;
revoke all on function sevigo_void_sale(uuid) from public, anon;
grant execute on function sevigo_create_sale(jsonb, text) to authenticated;
grant execute on function sevigo_void_sale(uuid) to authenticated;

-- ============================================================
-- 36) Sèvi Go client file (Unlimited) + reports
-- ============================================================
-- Sèvi Go — client file (Unlimited) and reports & analytics (paid plans)
-- Run in Supabase → SQL Editor (idempotent). Needs migration_sevigo_pos.sql.
--
-- Clients: a per-business address book. A saved client can be attached to a
-- till sale and to an invoice, so each client has a purchase history and a
-- total spent. Writing requires the Unlimited plan (same sevigo_has_pos gate
-- as the rest of the POS); a business always reads only its own rows.
--
-- Reports: sevigo_report() aggregates on the server (so it stays fast with
-- thousands of rows) and is limited to the caller's own data. Invoice
-- analytics need any paid plan; the till section is added only for Unlimited.

create table if not exists sevigo_clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  phone text check (phone is null or char_length(phone) <= 30),
  email text check (email is null or char_length(email) <= 120),
  address text check (address is null or char_length(address) <= 200),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz default now()
);
create index if not exists sevigo_clients_user_idx on sevigo_clients(user_id, name);
alter table sevigo_clients enable row level security;
drop policy if exists "own clients read" on sevigo_clients;
create policy "own clients read" on sevigo_clients for select using (auth.uid() = user_id);
drop policy if exists "own clients insert" on sevigo_clients;
create policy "own clients insert" on sevigo_clients for insert
  with check (auth.uid() = user_id and sevigo_has_pos(auth.uid()));
drop policy if exists "own clients update" on sevigo_clients;
create policy "own clients update" on sevigo_clients for update
  using (auth.uid() = user_id and sevigo_has_pos(auth.uid())) with check (auth.uid() = user_id);
drop policy if exists "own clients delete" on sevigo_clients;
create policy "own clients delete" on sevigo_clients for delete
  using (auth.uid() = user_id and sevigo_has_pos(auth.uid()));

alter table sevigo_sales add column if not exists client_id uuid references sevigo_clients(id) on delete set null;
alter table sevigo_invoices add column if not exists client_id uuid references sevigo_clients(id) on delete set null;
create index if not exists sevigo_sales_client_idx on sevigo_sales(client_id);
create index if not exists sevigo_invoices_client_idx on sevigo_invoices(client_id);

-- An invoice/sale may only point at one of the caller's own clients.
create or replace function enforce_own_sevigo_client() returns trigger
language plpgsql security definer as $$
begin
  if new.client_id is not null and not exists (
    select 1 from sevigo_clients where id = new.client_id and user_id = new.user_id
  ) then
    new.client_id := null;
  end if;
  return new;
end; $$;
drop trigger if exists trg_own_client_invoices on sevigo_invoices;
create trigger trg_own_client_invoices before insert or update of client_id on sevigo_invoices
  for each row execute function enforce_own_sevigo_client();

-- Same till function, now with an optional saved client.
drop function if exists sevigo_create_sale(jsonb, text);
create or replace function sevigo_create_sale(p_items jsonb, p_method text, p_client_id uuid default null) returns json
language plpgsql security definer as $$
declare
  v_uid uuid := auth.uid();
  v_sale_id uuid;
  v_seq int;
  v_total int := 0;
  v_item jsonb;
  v_qty int;
  v_prod sevigo_products%rowtype;
begin
  if v_uid is null then raise exception 'Non connecté'; end if;
  if not sevigo_has_pos(v_uid) then
    raise exception 'La caisse est réservée à la formule Unlimited.';
  end if;
  if p_method not in ('cash', 'mobile') then raise exception 'Mode de paiement invalide.'; end if;
  if p_client_id is not null and not exists (select 1 from sevigo_clients where id = p_client_id and user_id = v_uid) then
    raise exception 'Client introuvable.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 100 then
    raise exception 'Panier vide.';
  end if;

  perform pg_advisory_xact_lock(hashtext('sevigo_sale:' || v_uid::text));
  select coalesce(max(seq), 0) + 1 into v_seq from sevigo_sales where user_id = v_uid;
  insert into sevigo_sales (user_id, seq, number, payment_method, client_id)
  values (v_uid, v_seq, 'V-' || lpad(v_seq::text, 4, '0'), p_method, p_client_id)
  returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'qty')::int;
    if v_qty is null or v_qty <= 0 or v_qty > 10000 then raise exception 'Quantité invalide.'; end if;
    select * into v_prod from sevigo_products
      where id = (v_item ->> 'productId')::uuid and user_id = v_uid and active
      for update;
    if not found then raise exception 'Produit introuvable ou archivé.'; end if;
    if v_prod.stock < v_qty then
      raise exception 'Stock insuffisant pour « % » (reste %).', v_prod.name, v_prod.stock;
    end if;
    update sevigo_products set stock = stock - v_qty where id = v_prod.id;
    insert into sevigo_sale_items (sale_id, product_id, name, unit_price, qty, line_total)
    values (v_sale_id, v_prod.id, v_prod.name, v_prod.price, v_qty, v_prod.price * v_qty);
    v_total := v_total + v_prod.price * v_qty;
  end loop;

  update sevigo_sales set total = v_total where id = v_sale_id;
  return json_build_object('id', v_sale_id, 'number', 'V-' || lpad(v_seq::text, 4, '0'), 'total', v_total);
end; $$;
revoke all on function sevigo_create_sale(jsonb, text, uuid) from public, anon;
grant execute on function sevigo_create_sale(jsonb, text, uuid) to authenticated;

-- ---- Reports ----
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
    'outstanding_count', (select count(*) from sevigo_invoices where user_id = v_uid and status in ('sent','overdue')),
    'outstanding_total', (select coalesce(sum(total),0) from sevigo_invoices where user_id = v_uid and status in ('sent','overdue')),
    'overdue_count',  (select count(*) from sevigo_invoices where user_id = v_uid and status = 'overdue'),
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

-- ============================================================
-- 37) Sèvi Go clients for every plan + per-account thermal printing
-- ============================================================
-- Sèvi Go — saved clients for every plan + per-account USB thermal printing
-- Run in Supabase → SQL Editor (idempotent). Needs
-- migration_sevigo_clients_reports.sql.
--
-- 1) Clients: every Sèvi Go user can pick a saved client on an invoice or
--    create a new one. (Writing used to need the Unlimited plan; the till,
--    stock and sales stay Unlimited-only.) Capped per account so the list
--    can't be used to dump unbounded rows.
--
-- 2) profiles.thermal_printer: direct USB thermal printing is a per-account
--    switch, off for everyone by default. Only an admin (via
--    admin_set_thermal_printer) or the service role can change it — a user
--    can't turn it on for themselves (reset by protect_profile_verified).

drop policy if exists "own clients insert" on sevigo_clients;
create policy "own clients insert" on sevigo_clients for insert with check (auth.uid() = user_id);
drop policy if exists "own clients update" on sevigo_clients;
create policy "own clients update" on sevigo_clients for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own clients delete" on sevigo_clients;
create policy "own clients delete" on sevigo_clients for delete using (auth.uid() = user_id);

create or replace function cap_sevigo_clients() returns trigger
language plpgsql as $$
begin
  if (select count(*) from sevigo_clients where user_id = new.user_id) >= 2000 then
    raise exception 'Limite de 2000 clients enregistrés atteinte.';
  end if;
  return new;
end; $$;
drop trigger if exists trg_cap_sevigo_clients on sevigo_clients;
create trigger trg_cap_sevigo_clients before insert on sevigo_clients
  for each row execute function cap_sevigo_clients();

alter table profiles add column if not exists thermal_printer boolean not null default false;

create or replace function protect_profile_verified() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and not is_admin() then
    if tg_op = 'INSERT' then
      new.verified := false;
      new.is_test := false;
      new.thermal_printer := false;
    else
      new.verified := old.verified;
      new.is_test := old.is_test;
      new.thermal_printer := old.thermal_printer;
    end if;
  end if;
  return new;
end; $$;

create or replace function admin_set_thermal_printer(p_user_id uuid, p_enabled boolean) returns void
language plpgsql security definer as $$
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs.'; end if;
  update profiles set thermal_printer = p_enabled where id = p_user_id;
end; $$;
revoke all on function admin_set_thermal_printer(uuid, boolean) from public, anon;
grant execute on function admin_set_thermal_printer(uuid, boolean) to authenticated;

-- ============================================================
-- 38) Sèvi Go plan lifecycle: 30-day periods, expiry, reminders, monthly reset, admin free plans
-- ============================================================
-- Sèvi Go — plan lifecycle: 30-day paid periods, expiry, renewal reminders,
-- monthly invoice-counter reset, and admin-granted free plans/trials.
-- Run in Supabase → SQL Editor (idempotent).
--
-- Before this, paying once for a "monthly" plan kept it forever (nothing
-- recorded an end date or downgraded it), and the included-invoice counter
-- never reset, so Starter/Growth users ran out of their quota for good.
--
-- Model (on sevigo_subscriptions):
--   plan_expires_at  end of the current period; NULL = no end (Pay As You Go,
--                    or a free plan granted with no end date)
--   plan_source      'paid' (customer paid PayDunya) | 'granted' (admin gave it)
--   reminded_for     the plan_expires_at we already reminded about (no repeats)
--
-- Everything that writes a plan goes through activate_sevigo_plan() (payments,
-- admin grants) or the hourly maintain_sevigo_plans(). A signed-in user can
-- still only downgrade themselves to 'payg'; they can't set a plan, an end
-- date or a source. Functions that legitimately write set a transaction-local
-- flag so the protection trigger lets them through (clients can't set it).

alter table sevigo_subscriptions add column if not exists plan_expires_at timestamptz;
alter table sevigo_subscriptions add column if not exists plan_source text not null default 'paid';
alter table sevigo_subscriptions add column if not exists reminded_for timestamptz;
do $$ begin
  alter table sevigo_subscriptions add constraint sevigo_subscriptions_plan_source_check check (plan_source in ('paid', 'granted'));
exception when duplicate_object then null; end $$;

-- ---- audit trail of admin grants / revokes ----
create table if not exists sevigo_plan_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null,
  days int,                                  -- NULL = no end date
  kind text not null check (kind in ('grant', 'revoke')),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);
alter table sevigo_plan_grants enable row level security;
drop policy if exists "admin reads plan grants" on sevigo_plan_grants;
create policy "admin reads plan grants" on sevigo_plan_grants for select using (is_admin());

-- Admins need to see a user's plan on the user screen.
drop policy if exists "admin reads subscriptions" on sevigo_subscriptions;
create policy "admin reads subscriptions" on sevigo_subscriptions for select using (is_admin());

-- ---- protection: users may only downgrade to payg ----
create or replace function protect_sevigo_subscription() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated'
     and pg_trigger_depth() = 1
     and coalesce(current_setting('sevigo.plan_writer', true), '') <> '1' then
    if tg_op = 'INSERT' then
      new.plan_id := 'payg';
      new.invoices_this_cycle := 0;
      new.plan_expires_at := null;
      new.plan_source := 'paid';
      new.reminded_for := null;
    else
      if new.plan_id is distinct from old.plan_id and new.plan_id <> 'payg' then
        new.plan_id := old.plan_id;
      end if;
      if new.plan_id = 'payg' then
        new.plan_expires_at := null;
        new.plan_source := 'paid';
      else
        new.plan_expires_at := old.plan_expires_at;
        new.plan_source := old.plan_source;
      end if;
      new.reminded_for := old.reminded_for;
      new.invoices_this_cycle := old.invoices_this_cycle;
      new.cycle_start := old.cycle_start;
    end if;
  end if;
  return new;
end; $$;

-- ---- activate / extend a plan (the single write path) ----
-- Same plan still running -> extend from its current end (renewing early
-- never wastes days). Different plan -> starts now. A plan with no end date
-- keeps having none. Resets the monthly invoice counter.
create or replace function activate_sevigo_plan(
  p_user_id uuid, p_plan_id text, p_days int default 30, p_source text default 'paid'
) returns timestamptz
language plpgsql security definer as $$
declare
  v_cur sevigo_subscriptions%rowtype;
  v_had boolean;
  v_exp timestamptz;
begin
  if p_plan_id not in ('starter', 'growth', 'unlimited') then raise exception 'Formule invalide.'; end if;
  if p_source not in ('paid', 'granted') then raise exception 'Source invalide.'; end if;
  perform set_config('sevigo.plan_writer', '1', true);

  select * into v_cur from sevigo_subscriptions where user_id = p_user_id for update;
  v_had := found;

  if p_days is null then
    v_exp := null;
  elsif v_had and v_cur.plan_id = p_plan_id and v_cur.plan_expires_at is null then
    v_exp := null;                                           -- already has no end date: never shorten it
  elsif v_had and v_cur.plan_id = p_plan_id and v_cur.plan_expires_at > now() then
    v_exp := v_cur.plan_expires_at + make_interval(days => p_days);
  else
    v_exp := now() + make_interval(days => p_days);
  end if;

  insert into sevigo_subscriptions (user_id, plan_id, plan_expires_at, plan_source, invoices_this_cycle, cycle_start, reminded_for)
  values (p_user_id, p_plan_id, v_exp, case when v_exp is null then 'granted' else p_source end, 0, date_trunc('month', now()), null)
  on conflict (user_id) do update set
    plan_id = excluded.plan_id,
    plan_expires_at = excluded.plan_expires_at,
    plan_source = case when excluded.plan_expires_at is null then 'granted' else excluded.plan_source end,
    invoices_this_cycle = 0,
    cycle_start = excluded.cycle_start,
    reminded_for = null,
    updated_at = now();
  perform set_config('sevigo.plan_writer', '', true);
  return v_exp;
end; $$;
revoke all on function activate_sevigo_plan(uuid, text, int, text) from public, anon, authenticated;

-- ---- admin: grant a free plan / trial of a chosen length ----
create or replace function admin_grant_sevigo_plan(p_user_id uuid, p_plan_id text, p_days int) returns timestamptz
language plpgsql security definer as $$
declare v_exp timestamptz; v_label text := initcap(p_plan_id);
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs.'; end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then raise exception 'Durée invalide (1 à 3650 jours).'; end if;
  if not exists (select 1 from profiles where id = p_user_id) then raise exception 'Utilisateur introuvable.'; end if;

  v_exp := activate_sevigo_plan(p_user_id, p_plan_id, p_days, 'granted');
  insert into sevigo_plan_grants (user_id, plan_id, days, kind, granted_by) values (p_user_id, p_plan_id, p_days, 'grant', auth.uid());
  insert into notifications (user_id, type, title, body, action_route)
  values (p_user_id, 'system', 'Sèvi Go offert',
    case when v_exp is null
      then 'Votre formule Sèvi Go ' || v_label || ' est offerte, sans date de fin.'
      else 'Votre formule Sèvi Go ' || v_label || ' est offerte jusqu''au ' || to_char(v_exp, 'DD/MM/YYYY') || '.' end,
    '/sevigo/dashboard');
  return v_exp;
end; $$;
revoke all on function admin_grant_sevigo_plan(uuid, text, int) from public, anon;
grant execute on function admin_grant_sevigo_plan(uuid, text, int) to authenticated;

create or replace function admin_revoke_sevigo_plan(p_user_id uuid) returns void
language plpgsql security definer as $$
declare v_plan text;
begin
  if not is_admin() then raise exception 'Réservé aux administrateurs.'; end if;
  perform set_config('sevigo.plan_writer', '1', true);
  select plan_id into v_plan from sevigo_subscriptions where user_id = p_user_id;
  if v_plan is null or v_plan = 'payg' then return; end if;
  update sevigo_subscriptions set plan_id = 'payg', plan_expires_at = null, plan_source = 'paid', reminded_for = null, updated_at = now()
    where user_id = p_user_id;
  perform set_config('sevigo.plan_writer', '', true);
  insert into sevigo_plan_grants (user_id, plan_id, days, kind, granted_by) values (p_user_id, v_plan, null, 'revoke', auth.uid());
end; $$;
revoke all on function admin_revoke_sevigo_plan(uuid) from public, anon;
grant execute on function admin_revoke_sevigo_plan(uuid) to authenticated;

-- ---- hourly: reminders (3 days before), expiry -> payg, monthly counter reset ----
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
    insert into notifications (user_id, type, title, body, action_route)
    values (r.user_id, 'system', 'Votre formule Sèvi Go expire bientôt',
      'Votre formule ' || initcap(r.plan_id) || ' se termine le ' || to_char(r.plan_expires_at, 'DD/MM/YYYY')
        || '. Renouvelez-la pour garder vos avantages.', '/sevigo/plan');
    update sevigo_subscriptions set reminded_for = r.plan_expires_at where user_id = r.user_id;
  end loop;

  for r in
    select user_id, plan_id from sevigo_subscriptions
    where plan_id <> 'payg' and plan_expires_at is not null and plan_expires_at <= now()
  loop
    update sevigo_subscriptions
      set plan_id = 'payg', plan_expires_at = null, plan_source = 'paid', reminded_for = null, updated_at = now()
      where user_id = r.user_id;
    insert into notifications (user_id, type, title, body, action_route)
    values (r.user_id, 'system', 'Votre formule Sèvi Go a pris fin',
      'Votre formule ' || initcap(r.plan_id) || ' est terminée : vous êtes repassé en Pay As You Go. Vous pouvez la renouveler à tout moment.',
      '/sevigo/plan');
  end loop;

  update sevigo_subscriptions set invoices_this_cycle = 0, cycle_start = date_trunc('month', now())
    where cycle_start < date_trunc('month', now());
  perform set_config('sevigo.plan_writer', '', true);
end; $$;
revoke all on function maintain_sevigo_plans() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('sevigo-plan-maintenance') from cron.job where jobname = 'sevigo-plan-maintenance';
  perform cron.schedule('sevigo-plan-maintenance', '0 * * * *', 'select maintain_sevigo_plans()');
end $$;

-- ---- one-time backfill of plans that predate the lifecycle ----
-- Paid before: period = last confirmed payment + 30 days. On a paid plan with
-- no payment on record (given for free by hand): no end date.
update sevigo_subscriptions s
  set plan_expires_at = p.last_paid + interval '30 days', plan_source = 'paid'
  from (select user_id, max(confirmed_at) as last_paid from sevigo_plan_payments where status = 'completed' group by user_id) p
  where s.user_id = p.user_id and s.plan_id <> 'payg' and s.plan_expires_at is null and s.plan_source = 'paid';
update sevigo_subscriptions s
  set plan_source = 'granted'
  where s.plan_id <> 'payg' and s.plan_expires_at is null and s.plan_source = 'paid'
    and not exists (select 1 from sevigo_plan_payments p where p.user_id = s.user_id and p.status = 'completed');

-- ============================================================
-- 39) Super-admin revenue dashboard & reports
-- ============================================================
-- Sèvizi — super-admin revenue dashboard & reports.
-- Run in Supabase → SQL Editor (idempotent).
--
-- Sèvizi's own income (cash actually collected through PayDunya, after any
-- discount code / referral credit):
--   pro          Sèvizi Pro memberships              pro_payments.amount
--   sevigo_plan  Sèvi Go monthly plans               sevigo_plan_payments.amount
--   sevigo_fee   Sèvi Go per-invoice generation fee  sevigo_invoice_generation_fees.amount
--   sevigo_comm  Sèvi Go commission on client pay    sevigo_invoice_payments.sevigo_fee
--   job_comm     Marketplace commission on jobs      job_payments.commission
-- Not income: job/invoice amounts that pass through to the provider, and
-- appointment deposits (no commission is kept on those).
-- Only completed payments count. Money covered by referral credit or a
-- discount code is reported separately ("covered") — it's not cash.
--
-- Super admin only, enforced inside the function (SECURITY DEFINER bypasses
-- RLS, so the check is the whole gate).

create or replace function admin_revenue_report(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql security definer as $$
declare
  v_days int := greatest(1, ceil(extract(epoch from (p_to - p_from)) / 86400)::int);
  v_unit text := case when ceil(extract(epoch from (p_to - p_from)) / 86400) <= 92 then 'day' else 'month' end;
  v_streams jsonb; v_series jsonb; v_tx jsonb; v_covered jsonb; v_active jsonb; v_volume jsonb; v_pending jsonb;
begin
  if not is_super_admin() then raise exception 'Réservé aux super admins.'; end if;

  drop table if exists _rev;
  create temp table _rev (at timestamptz, stream text, who text, amount int, uid uuid) on commit drop;

  insert into _rev
  select p.confirmed_at, 'pro', coalesce(pr.name, pf.full_name, '—'), p.amount, p.user_id
    from pro_payments p
    left join providers pr on pr.id = p.provider_id
    left join profiles pf on pf.id = p.user_id
    where p.status = 'completed' and p.amount > 0 and p.confirmed_at >= p_from and p.confirmed_at < p_to;

  insert into _rev
  select p.confirmed_at, 'sevigo_plan', coalesce(pf.full_name, '—') || ' · ' || initcap(p.plan_id), p.amount, p.user_id
    from sevigo_plan_payments p left join profiles pf on pf.id = p.user_id
    where p.status = 'completed' and p.amount > 0 and p.confirmed_at >= p_from and p.confirmed_at < p_to;

  insert into _rev
  select p.confirmed_at, 'sevigo_fee', coalesce(pf.full_name, '—'), p.amount, p.user_id
    from sevigo_invoice_generation_fees p left join profiles pf on pf.id = p.user_id
    where p.status = 'completed' and p.amount > 0 and p.confirmed_at >= p_from and p.confirmed_at < p_to;

  insert into _rev
  select p.confirmed_at, 'sevigo_comm', coalesce(pf.full_name, '—'), p.sevigo_fee, p.user_id
    from sevigo_invoice_payments p left join profiles pf on pf.id = p.user_id
    where p.status = 'completed' and p.sevigo_fee > 0 and p.confirmed_at >= p_from and p.confirmed_at < p_to;

  insert into _rev
  select p.confirmed_at, 'job_comm', coalesce(pr.name, '—'), p.commission, pr.user_id
    from job_payments p left join providers pr on pr.id = p.provider_id
    where p.status = 'completed' and p.commission > 0 and p.confirmed_at >= p_from and p.confirmed_at < p_to;

  select coalesce(jsonb_agg(jsonb_build_object('stream', s.stream, 'amount', coalesce(r.amt, 0), 'count', coalesce(r.n, 0)) order by s.ord), '[]'::jsonb)
    into v_streams
    from (values ('pro',1),('sevigo_plan',2),('sevigo_fee',3),('sevigo_comm',4),('job_comm',5)) s(stream, ord)
    left join (select stream, sum(amount) amt, count(*) n from _rev group by stream) r on r.stream = s.stream;

  select coalesce(jsonb_agg(jsonb_build_object(
      'bucket', to_char(b.bucket, case when v_unit = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end),
      'total', coalesce(r.total, 0),
      'pro', coalesce(r.pro, 0), 'sevigo_plan', coalesce(r.sp, 0), 'sevigo_fee', coalesce(r.sf, 0),
      'sevigo_comm', coalesce(r.sc, 0), 'job_comm', coalesce(r.jc, 0)) order by b.bucket), '[]'::jsonb)
    into v_series
    from generate_series(date_trunc(v_unit, p_from), date_trunc(v_unit, p_to - interval '1 second'), ('1 ' || v_unit)::interval) b(bucket)
    left join (
      select date_trunc(v_unit, at) bucket, sum(amount) total,
        sum(amount) filter (where stream = 'pro') pro, sum(amount) filter (where stream = 'sevigo_plan') sp,
        sum(amount) filter (where stream = 'sevigo_fee') sf, sum(amount) filter (where stream = 'sevigo_comm') sc,
        sum(amount) filter (where stream = 'job_comm') jc
      from _rev group by 1) r on r.bucket = b.bucket;

  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'stream', stream, 'who', who, 'amount', amount) order by at desc), '[]'::jsonb)
    into v_tx from (select * from _rev order by at desc limit 1000) t;

  v_covered := jsonb_build_object(
    'credit',
      coalesce((select sum(referral_credit_applied) from pro_payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0)
      + coalesce((select sum(referral_credit_applied) from sevigo_plan_payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0)
      + coalesce((select sum(referral_credit_applied) from sevigo_invoice_generation_fees where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0),
    'discounts', coalesce((select sum(discount_amount) from pro_payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0));

  v_volume := jsonb_build_object(
    'jobs', coalesce((select sum(amount) from job_payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0),
    'invoices', coalesce((select sum(amount) from sevigo_invoice_payments where status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0),
    'deposits', coalesce((select sum(deposit_amount) from appointments where deposit_status = 'completed' and confirmed_at >= p_from and confirmed_at < p_to), 0));

  v_pending := jsonb_build_object(
    'count',
      (select count(*) from pro_payments where status = 'pending' and created_at >= now() - interval '2 days')
      + (select count(*) from sevigo_plan_payments where status = 'pending' and created_at >= now() - interval '2 days'),
    'amount',
      coalesce((select sum(amount) from pro_payments where status = 'pending' and created_at >= now() - interval '2 days'), 0)
      + coalesce((select sum(amount) from sevigo_plan_payments where status = 'pending' and created_at >= now() - interval '2 days'), 0));

  v_active := jsonb_build_object(
    'sevigo_paid', (select count(*) from sevigo_subscriptions where plan_id <> 'payg' and plan_source = 'paid' and (plan_expires_at is null or plan_expires_at > now())),
    'sevigo_free', (select count(*) from sevigo_subscriptions where plan_id <> 'payg' and plan_source = 'granted' and (plan_expires_at is null or plan_expires_at > now())),
    'sevigo_mrr', coalesce((select sum(case plan_id when 'starter' then 2000 when 'growth' then 5000 when 'unlimited' then 10000 else 0 end)
        from sevigo_subscriptions where plan_id <> 'payg' and plan_source = 'paid' and (plan_expires_at is null or plan_expires_at > now())), 0),
    'pro_providers', (select count(*) from providers where tier <> 'free'),
    'users', (select count(*) from profiles),
    'providers', (select count(*) from providers));

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'unit', v_unit, 'days', v_days,
    'total', coalesce((select sum(amount) from _rev), 0),
    'streams', v_streams, 'series', v_series, 'transactions', v_tx,
    'covered', v_covered, 'volume', v_volume, 'pending', v_pending, 'active', v_active);
end; $$;
revoke all on function admin_revenue_report(timestamptz, timestamptz) from public, anon;
grant execute on function admin_revenue_report(timestamptz, timestamptz) to authenticated;

-- ============================================================
-- 40) Sèvi Go annual plans (billing cycle on plan payments)
-- ============================================================
-- Sèvi Go annual plans: remember whether a plan payment was for a month or a
-- year, so the webhook (and the reconcile job replaying it) grants the right
-- period (30 vs 365 days). Existing payments are monthly. Idempotent.
alter table sevigo_plan_payments add column if not exists billing_cycle text not null default 'monthly';
do $$ begin
  alter table sevigo_plan_payments add constraint sevigo_plan_payments_billing_cycle_check check (billing_cycle in ('monthly', 'annual'));
exception when duplicate_object then null; end $$;

-- ============================================================
-- 41) Providers-first launch: client access gate + waitlist
-- ============================================================
-- Sèvizi — providers-first launch: close client access until an opening
-- date, with a waitlist. Run in Supabase → SQL Editor (idempotent).
--
-- Until app_config.client_opening_at passes:
--   * new accounts can't act as clients: posting a request and booking an
--     appointment are refused by the database itself (so an old app build or a
--     direct API call can't get around it),
--   * the sign-up screen shows "ouverture le 1er janvier" and a waitlist form,
--   * everyone who already has an account, every test account and every admin
--     keeps working (profiles.client_access, backfilled to true below).
-- After the date, everything opens by itself. Change or clear the date any
-- time (super admin: update app_config) — no app build needed.

create table if not exists app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table app_config enable row level security;
drop policy if exists "anyone reads app config" on app_config;
create policy "anyone reads app config" on app_config for select using (true);
drop policy if exists "super admin writes app config" on app_config;
create policy "super admin writes app config" on app_config for all using (is_super_admin()) with check (is_super_admin());

insert into app_config (key, value) values ('client_opening_at', '"2027-01-01T00:00:00Z"')
  on conflict (key) do nothing;

alter table profiles add column if not exists client_access boolean not null default false;
-- Everyone who exists today keeps the access they have.
update profiles set client_access = true where client_access = false;

-- Same as before, plus: users can't grant themselves client_access.
create or replace function protect_profile_verified() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and not is_admin() then
    if tg_op = 'INSERT' then
      new.verified := false;
      new.is_test := false;
      new.thermal_printer := false;
      new.client_access := false;
    else
      new.verified := old.verified;
      new.is_test := old.is_test;
      new.thermal_printer := old.thermal_printer;
      new.client_access := old.client_access;
    end if;
  end if;
  return new;
end; $$;

create or replace function clients_open() returns boolean
language sql stable security definer as $$
  select coalesce(now() >= (select (value #>> '{}')::timestamptz from app_config where key = 'client_opening_at'), true);
$$;

create or replace function client_access_ok(p_user uuid) returns boolean
language sql stable security definer as $$
  select clients_open() or coalesce(
    (select client_access or coalesce(is_test, false) or coalesce(is_admin, false) from profiles where id = p_user), false);
$$;

-- What the app needs to decide which screen to show. Open to signed-out
-- visitors too (the sign-up screen asks before anyone has an account).
create or replace function client_access_status() returns jsonb
language sql stable security definer as $$
  select jsonb_build_object(
    'open', clients_open(),
    'opens_at', (select value #>> '{}' from app_config where key = 'client_opening_at'),
    'has_access', case when auth.uid() is null then false else client_access_ok(auth.uid()) end);
$$;
grant execute on function client_access_status() to anon, authenticated;

create or replace function enforce_client_access() returns trigger
language plpgsql security definer as $$
declare
  v_at timestamptz := (select (value #>> '{}')::timestamptz from app_config where key = 'client_opening_at');
  v_months text[] := array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
begin
  if new.client_id is not null and not client_access_ok(new.client_id) then
    raise exception 'Sèvizi ouvre aux clients le % % %. Pour le moment, nous accueillons les prestataires.',
      case when extract(day from v_at) = 1 then '1er' else extract(day from v_at)::int::text end,
      v_months[extract(month from v_at)::int], extract(year from v_at)::int;
  end if;
  return new;
end; $$;
drop trigger if exists trg_enforce_client_access_requests on requests;
create trigger trg_enforce_client_access_requests before insert on requests for each row execute function enforce_client_access();
drop trigger if exists trg_enforce_client_access_appointments on appointments;
create trigger trg_enforce_client_access_appointments before insert on appointments for each row execute function enforce_client_access();

-- ---- waitlist ----
create table if not exists client_waitlist (
  id uuid primary key default gen_random_uuid(),
  phone text,
  email text,
  service text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (phone is not null or email is not null)
);
create unique index if not exists client_waitlist_phone_key on client_waitlist (phone) where phone is not null;
create unique index if not exists client_waitlist_email_key on client_waitlist (lower(email)) where email is not null;
alter table client_waitlist enable row level security;
drop policy if exists "admin reads waitlist" on client_waitlist;
create policy "admin reads waitlist" on client_waitlist for select using (is_admin());
drop policy if exists "admin deletes waitlist" on client_waitlist;
create policy "admin deletes waitlist" on client_waitlist for delete using (is_admin());
-- No insert policy on purpose: people join only through join_client_waitlist().

create or replace function join_client_waitlist(p_phone text, p_email text, p_service text) returns text
language plpgsql security definer as $$
declare
  -- Digits only, Togo country code (228) dropped, so "+228 90 11 22 33" and "90112233" are the same person.
  v_phone text := nullif(regexp_replace(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^(00)?228(?=[0-9]{8}$)', ''), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_service text := nullif(left(btrim(coalesce(p_service, '')), 200), '');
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
  insert into client_waitlist (phone, email, service, user_id) values (v_phone, v_email, v_service, auth.uid());
  return 'joined';
end; $$;
grant execute on function join_client_waitlist(text, text, text) to anon, authenticated;

-- 42) Super-admin Sèvi Go totals (aggregates only)
-- Sèvizi — super-admin Sèvi Go totals (aggregates only).
-- Shows how much Sèvi Go is used (businesses, invoices, till sales, volume) without
-- exposing any individual invoice, sale or client. Business names are shown only
-- in the "top businesses" ranking, with their counts and amounts.
create or replace function admin_sevigo_totals(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_res jsonb;
begin
  if not is_super_admin() then raise exception 'Réservé aux super admins.'; end if;

  select jsonb_build_object(
    'businesses', jsonb_build_object(
      'total', (select count(*) from sevigo_business_profiles),
      'new', (select count(*) from sevigo_business_profiles where updated_at >= p_from and updated_at < p_to),
      'active', (select count(distinct user_id) from (
          select user_id from sevigo_invoices where created_at >= p_from and created_at < p_to
          union all
          select user_id from sevigo_sales where created_at >= p_from and created_at < p_to
        ) x)
    ),
    'invoices', (select jsonb_build_object(
        'created', count(*),
        'paid', count(*) filter (where status = 'paid'),
        'total_amount', coalesce(sum(total), 0),
        'paid_amount', coalesce(sum(total) filter (where status = 'paid'), 0))
      from sevigo_invoices where created_at >= p_from and created_at < p_to),
    'till', (select jsonb_build_object(
        'sales', count(*) filter (where status = 'completed'),
        'amount', coalesce(sum(total) filter (where status = 'completed'), 0),
        'cash', coalesce(sum(total) filter (where status = 'completed' and payment_method = 'cash'), 0),
        'mobile', coalesce(sum(total) filter (where status = 'completed' and payment_method = 'mobile'), 0))
      from sevigo_sales where created_at >= p_from and created_at < p_to),
    'top', coalesce((select jsonb_agg(t order by t.amount desc) from (
        select coalesce(b.business_name, '—') as name,
               count(*) filter (where k = 'invoice') as invoices,
               count(*) filter (where k = 'sale') as sales,
               sum(amt) as amount
          from (
            select user_id, 'invoice' as k, total as amt from sevigo_invoices
              where created_at >= p_from and created_at < p_to and status <> 'cancelled'
            union all
            select user_id, 'sale', total from sevigo_sales
              where created_at >= p_from and created_at < p_to and status = 'completed'
          ) u
          left join sevigo_business_profiles b on b.user_id = u.user_id
          group by u.user_id, b.business_name
          order by sum(amt) desc limit 10
      ) t), '[]'::jsonb)
  ) into v_res;
  return v_res;
end; $$;
grant execute on function admin_sevigo_totals(timestamptz, timestamptz) to authenticated;

-- 43) Admins can see who uses Sèvi Go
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

-- 44) Sèvi Go invoice cancelling and due dates; money for super admins only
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

-- 45) Payments move from PayDunya to FedaPay; Sèvi Go cash payments get a date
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

-- 46) Race conditions: payments, Sèvi Go invoices and stock, marketplace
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

-- Done ✅
