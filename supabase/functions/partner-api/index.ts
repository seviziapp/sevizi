// Sèvizi — partner API used by OuiMoove (ouimoove.app) wedding planner.
//
// Server-to-server only: OuiMoove's own edge function calls this with a shared
// secret in the `x-partner-key` header. It never reaches a browser.
//
//   POST { action: 'vendors',        categories[], city?, lat?, lng?, q?, limit? }
//   POST { action: 'create_request', ref, category, city, lat?, lng?, description, event_date?, guests?, budget? }
//   POST { action: 'offers',         refs[] }
//
// Secrets (Supabase → Edge Functions → Secrets):
//   PARTNER_API_KEY   long random string; the same value goes in OuiMoove's SEVIZI_PARTNER_KEY
//   PARTNER_USER_ID   id of the dedicated partner account that owns OuiMoove requests
//
// Privacy: only public provider fields are returned, and offer messages are
// stripped of phone numbers / e-mail addresses, like Sèvizi's own chat.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PARTNER_KEY = Deno.env.get('PARTNER_API_KEY') ?? '';
const PARTNER_USER = Deno.env.get('PARTNER_USER_ID') ?? '';
const SOURCE = 'ouimoove';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Constant-time compare so the key can't be guessed byte by byte.
function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const redact = (s: string | null) =>
  (s ?? '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[coordonnées masquées]')
    .replace(/(?:\+?\d[\s.\-()]*){7,}/g, '[coordonnées masquées]')
    .slice(0, 600);

// Fallback centres for the cities OuiMoove offers (used when a request has no coordinates).
const CITIES: Record<string, [number, number]> = {
  'lomé': [6.1725, 1.2314], kara: [9.5511, 1.1861], kpalimé: [6.9, 0.6333], atakpamé: [7.5333, 1.1333],
  sokodé: [8.9833, 1.1333], dapaong: [10.8624, 0.2076], aného: [6.2292, 1.5917], tsévié: [6.4258, 1.2133],
  cotonou: [6.3703, 2.3912], 'porto-novo': [6.4969, 2.6289], parakou: [9.3372, 2.6303], abomey: [7.1829, 1.9912],
  accra: [5.6037, -0.187], kumasi: [6.6885, -1.6244], abidjan: [5.3600, -4.0083], dakar: [14.7167, -17.4677],
  ouagadougou: [12.3714, -1.5197], bamako: [12.6392, -8.0029], lagos: [6.5244, 3.3792], niamey: [13.5116, 2.1254],
};

// OuiMoove category → Sèvizi categories (a request is shown to all of them).
const CATEGORY_MAP: Record<string, string[]> = {
  planner: ['wedding_planner'], venue: ['salle'], catering: ['traiteur'], decor: ['decoration', 'tapissier'],
  photo: ['photographe'], video: ['videaste', 'photographe'], music: ['dj'], mc: ['animateur'],
  makeup: ['maquillage', 'esthetique', 'coiffure'], attire: ['couture'], cake: ['patisserie', 'cuisine'],
  transport: ['transport'], stationery: ['impression'], rentals: ['tapissier', 'salle'],
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!PARTNER_KEY || !PARTNER_USER) return json({ error: 'not_configured' }, 503);
  if (!sameKey(req.headers.get('x-partner-key') ?? '', PARTNER_KEY)) return json({ error: 'unauthorized' }, 401);

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }

  const db = createClient(SUPABASE_URL, SERVICE_KEY);

  try {
    // ── Suggest providers ────────────────────────────────────────────
    if (body.action === 'vendors') {
      const cats = (Array.isArray(body.categories) ? body.categories : [])
        .flatMap((c: string) => CATEGORY_MAP[c] ?? [c]).filter(Boolean);
      if (!cats.length) return json({ vendors: [] });
      const city = typeof body.city === 'string' && body.city.trim() ? body.city.trim() : null;
      const center = city ? CITIES[city.toLowerCase()] : undefined;
      const { data, error } = await db.rpc('partner_search_providers', {
        p_categories: cats, p_city: city,
        p_lat: Number.isFinite(body.lat) ? body.lat : center?.[0] ?? null,
        p_lng: Number.isFinite(body.lng) ? body.lng : center?.[1] ?? null,
        p_q: typeof body.q === 'string' ? body.q.slice(0, 80) : null,
        p_radius_km: 30, p_limit: Math.min(Number(body.limit) || 24, 50),
      });
      if (error) throw error;
      return json({
        vendors: (data ?? []).map((p: any) => ({
          id: p.id, name: p.name, category: p.category, bio: p.bio, city: p.city,
          rating: p.rating, reviews: p.reviews, missions: p.missions, verified: p.verified,
          photo_url: p.avatar_url ?? p.gallery?.[0] ?? null,
          profile_url: p.username ? `https://sevizi.app/b/${p.username}` : null,
        })),
      });
    }

    // ── Create a quote request (idempotent on ref) ───────────────────
    if (body.action === 'create_request') {
      const ref = String(body.ref ?? '').slice(0, 80);
      const cats = CATEGORY_MAP[String(body.category)] ?? [];
      const category = cats[0];
      if (!ref || !category) return json({ error: 'invalid_request' }, 400);
      const city = String(body.city ?? '').trim();
      const center = CITIES[city.toLowerCase()] ?? CITIES['lomé'];
      const lat = Number.isFinite(body.lat) ? body.lat : center[0];
      const lng = Number.isFinite(body.lng) ? body.lng : center[1];

      const existing = await db.from('requests').select('id,status')
        .eq('external_source', SOURCE).eq('external_ref', ref).maybeSingle();
      if (existing.data) return json({ request_id: existing.data.id, status: existing.data.status, duplicate: true });

      const lines = [
        'Demande de devis — mariage (via OuiMoove)',
        body.event_date ? `Date : ${String(body.event_date).slice(0, 10)}` : null,
        body.guests ? `Invités : ${Number(body.guests) || ''}` : null,
        body.budget ? `Budget : ${Number(body.budget).toLocaleString('fr-FR')} FCFA` : null,
        city ? `Ville : ${city}` : null,
        '',
        redact(body.description),
      ].filter((l) => l !== null);

      const { data, error } = await db.from('requests').insert({
        client_id: PARTNER_USER,
        description: lines.join('\n').slice(0, 1500),
        category,
        urgent: false,
        geo: `SRID=4326;POINT(${lng} ${lat})`,
        location_label: city || null,
        external_source: SOURCE,
        external_ref: ref,
      }).select('id,status').single();
      // The same request sent twice at once: the unique index stopped the second one.
      if (error?.code === '23505') {
        const again = await db.from('requests').select('id,status')
          .eq('external_source', SOURCE).eq('external_ref', ref).single();
        if (again.data) return json({ request_id: again.data.id, status: again.data.status, duplicate: true });
      }
      if (error) throw error;
      return json({ request_id: data.id, status: data.status });
    }

    // ── Offers for OuiMoove's requests ───────────────────────────────
    if (body.action === 'offers') {
      const refs = (Array.isArray(body.refs) ? body.refs : []).map(String).slice(0, 50);
      if (!refs.length) return json({ requests: [] });
      const { data: reqs, error } = await db.from('requests')
        .select('id,status,external_ref').eq('external_source', SOURCE).in('external_ref', refs);
      if (error) throw error;
      const ids = (reqs ?? []).map((r) => r.id);
      const { data: offers, error: oerr } = ids.length
        ? await db.from('offers')
            .select('id,request_id,price,price_max,visit_required,availability,message,accepted,created_at,providers(id,name,rating,verified,username,avatar_url)')
            .in('request_id', ids).order('created_at', { ascending: true })
        : { data: [], error: null };
      if (oerr) throw oerr;
      return json({
        requests: (reqs ?? []).map((r) => ({
          ref: r.external_ref, status: r.status,
          offers: (offers ?? []).filter((o: any) => o.request_id === r.id).map((o: any) => ({
            id: o.id, price: o.price, price_max: o.price_max, visit_required: o.visit_required,
            availability: o.availability, message: redact(o.message), accepted: o.accepted, created_at: o.created_at,
            provider: o.providers && {
              id: o.providers.id, name: o.providers.name, rating: o.providers.rating, verified: o.providers.verified,
              photo_url: o.providers.avatar_url,
              profile_url: o.providers.username ? `https://sevizi.app/b/${o.providers.username}` : null,
            },
          })),
        })),
      });
    }

    return json({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('partner-api', e);
    return json({ error: 'server_error' }, 500);
  }
});
