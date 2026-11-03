-- Sèvizi — OuiMoove partner bridge, part 2 (run AFTER migration_ouimoove_partner.sql)
-- Safe to re-run.

-- 2) Providers can say which city they work in (OuiMoove filters by it).
--    Providers without a city still match by map distance (see below).
alter table providers add column if not exists city text;

-- 3) Requests that come from a partner site.
alter table requests add column if not exists external_source text;   -- 'ouimoove'
alter table requests add column if not exists external_ref    text;   -- OuiMoove's id for the request
create unique index if not exists requests_external_uidx
  on requests (external_source, external_ref) where external_source is not null;

-- 4) The shared partner account must not trip the per-client spam limits
--    (they are for individual clients; many couples share this one account).
create or replace function enforce_request_rate_limit() returns trigger
language plpgsql as $$
declare
  v_recent_count int;
  v_daily_count int;
begin
  if new.client_id is null or new.external_source is not null then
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
end; $$;

-- 5) Search providers for partners. City match OR (no city on file AND within
--    p_radius_km of the given point). Public fields only: no phone, no email.
create or replace function partner_search_providers(
  p_categories text[], p_city text, p_lat double precision, p_lng double precision,
  p_q text default null, p_radius_km int default 30, p_limit int default 24
) returns table (
  id uuid, name text, category text, categories text[], bio text, city text,
  rating numeric, reviews int, missions int, verified boolean, avatar_url text,
  gallery text[], username text
) language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.category::text, p.categories::text[], p.bio, p.city,
         p.rating, p.reviews, p.missions, p.verified, p.avatar_url, p.gallery, p.username
  from providers p
  where (p.category::text = any(p_categories) or p.categories::text[] && p_categories)
    and (
      (p_city is not null and lower(p.city) = lower(p_city))
      or (p.city is null and p_lat is not null and p_lng is not null
          and st_dwithin(p.geo, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_radius_km * 1000))
      or (p_city is null and p_lat is null)
    )
    and (p_q is null or p_q = '' or p.name ilike '%' || p_q || '%' or p.bio ilike '%' || p_q || '%')
  order by p.verified desc, p.rating desc nulls last, p.missions desc
  limit least(coalesce(p_limit, 24), 50);
$$;
revoke all on function partner_search_providers(text[], text, double precision, double precision, text, int, int) from public, anon, authenticated;
grant execute on function partner_search_providers(text[], text, double precision, double precision, text, int, int) to service_role;
