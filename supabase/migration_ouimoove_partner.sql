-- Sèvizi — OuiMoove partner bridge
-- Run in Supabase → SQL Editor. Safe to re-run.
--
-- OuiMoove (ouimoove.app) shows Sèvizi providers in its wedding planner and
-- sends quote requests here. A request from OuiMoove becomes a normal Sèvizi
-- request owned by ONE dedicated partner account, so providers answer with
-- their usual offer. OuiMoove then reads the offers back.
--
-- Everything the partner can do goes through the `partner-api` edge function
-- (service role, protected by PARTNER_API_KEY); nothing here is exposed to
-- the public. Contact details are never returned (price, availability and a
-- redacted message only), so the no-contact-sharing rule still holds.
--
-- BEFORE running: create the partner user (Authentication → Users → Add user,
-- e.g. partner-ouimoove@sevizi.app, with a long random password), then set its
-- id as PARTNER_USER_ID in the edge function secrets (see partner-api/index.ts).

-- 1) Wedding service categories. (Run these first, on their own; Postgres
--    cannot use a new enum value in the same transaction that adds it.)
alter type service_category add value if not exists 'wedding_planner';
alter type service_category add value if not exists 'salle';
alter type service_category add value if not exists 'traiteur';
alter type service_category add value if not exists 'decoration';
alter type service_category add value if not exists 'dj';
alter type service_category add value if not exists 'animateur';
alter type service_category add value if not exists 'videaste';
alter type service_category add value if not exists 'maquillage';
alter type service_category add value if not exists 'patisserie';
