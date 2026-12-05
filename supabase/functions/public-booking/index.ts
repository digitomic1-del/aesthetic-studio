// Función pública de turnos (Edge Function de Supabase, Deno).
// Desplegar SIN verificación JWT (la usan clientas sin cuenta). Toda la seguridad está acá:
// validación de entradas, límite de intentos, honeypot, Turnstile opcional y respuesta recortada.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;   // solo existe en el servidor
const SITE_ORIGIN = Deno.env.get('SITE_ORIGIN') ?? '';            // ej: https://mi-sitio.pages.dev
const TURNSTILE_SECRET = Deno.env.get('TURNSTILE_SECRET') ?? '';  // opcional (Cloudflare Turnstile, gratis)
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': SITE_ORIGIN || '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Vary': 'Origin',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

async function sha(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const SLUG = /^[a-z0-9]{10,32}$/;
const UUID = /^[0-9a-f-]{36}$/i;

async function allowed(key: string, limit: number, secs: number) {
  const { data, error } = await db.rpc('rl_hit', { p_key: key, p_limit: limit, p_window_secs: secs });
  return !error && data === true;
}

async function turnstileOk(token: string, ip: string) {
  if (!TURNSTILE_SECRET) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: TURNSTILE_SECRET, response: token, remoteip: ip });
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const j = await r.json().catch(() => ({}));
  return j.success === true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const ip = (req.headers.get('x-forwarded-for') ?? 'x').split(',')[0].trim();
  const ipHash = await sha(ip);
  const url = new URL(req.url);

  try {
    // ---------- Consulta pública: negocio, servicios, catálogo y turnos libres ----------
    if (req.method === 'GET') {
      if (!(await allowed(`get:${ipHash}`, 90, 60))) return json({ error: 'Demasiadas consultas. Probá en un minuto.' }, 429);
      const slug = clean(url.searchParams.get('e'), 40);
      if (!SLUG.test(slug)) return json({ error: 'Enlace inválido.' }, 404);
      const { data: p } = await db.from('profiles').select('id, business_name, city, province').eq('slug', slug).maybeSingle();
      if (!p) return json({ error: 'Enlace inválido.' }, 404);
      const [svc, cat, slots] = await Promise.all([
        db.from('public_services').select('name, price').eq('owner', p.id).order('name'),
        db.from('catalog_items').select('id, service_name, title, price, media_path, media_type').eq('owner', p.id).eq('published', true).order('created_at', { ascending: false }).limit(60),
        db.from('slots').select('id, starts_at').eq('owner', p.id).eq('status', 'open').gt('starts_at', new Date().toISOString()).order('starts_at').limit(500),
      ]);
      // respuesta recortada: nunca se expone id de usuaria, teléfono ni mail
      return json({
        business: { name: p.business_name, place: [p.city, p.province].filter(Boolean).join(', ') },
        services: svc.data ?? [],
        catalog: (cat.data ?? []).map((c) => ({ id: c.id, service: c.service_name, title: c.title, price: c.price, type: c.media_type, url: `${SUPABASE_URL}/storage/v1/object/public/catalog/${c.media_path}` })),
        slots: (slots.data ?? []).map((s) => ({ id: s.id, at: s.starts_at })),
      });
    }

    // ---------- Solicitud de turno ----------
    if (req.method === 'POST') {
      if (!(await allowed(`post:${ipHash}`, 6, 600))) return json({ error: 'Demasiadas solicitudes. Probá más tarde.' }, 429);
      const b = await req.json().catch(() => null);
      if (!b || typeof b !== 'object') return json({ error: 'Datos inválidos.' }, 400);
      if (clean(b.website, 50) !== '') return json({ ok: true });                  // honeypot: los bots lo completan
      if (!(await turnstileOk(clean(b.token, 2048), ip))) return json({ error: 'No pudimos verificar que sos una persona. Reintentá.' }, 400);

      const slug = clean(b.e, 40);
      const slotId = clean(b.slot_id, 40);
      const name = clean(b.name, 60);
      const contactType = b.contact_type === 'email' ? 'email' : b.contact_type === 'whatsapp' ? 'whatsapp' : '';
      let contact = clean(b.contact, 120);
      const notes = clean(b.notes, 300);
      const catalogId = clean(b.catalog_id, 40);
      if (!SLUG.test(slug) || !UUID.test(slotId)) return json({ error: 'Datos inválidos.' }, 400);
      if (name.length < 2) return json({ error: 'Escribí tu nombre.' }, 400);
      if (contactType === 'whatsapp') {
        let d = contact.replace(/\D/g, '');
        d = d.replace(/^549?/, '').replace(/^0/, '');
        if (!/^\d{10}$/.test(d)) return json({ error: 'WhatsApp inválido: código de área + número (10 dígitos).' }, 400);
        contact = '549' + d;
      } else if (contactType === 'email') {
        contact = contact.toLowerCase();
        if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(contact)) return json({ error: 'Mail inválido.' }, 400);
      } else return json({ error: 'Elegí cómo recibir la confirmación.' }, 400);

      const { data: p } = await db.from('profiles').select('id').eq('slug', slug).maybeSingle();
      if (!p) return json({ error: 'Enlace inválido.' }, 404);
      if (!(await allowed(`slug:${slug}`, 40, 3600))) return json({ error: 'Este estudio recibió muchas solicitudes. Probá más tarde.' }, 429);

      // servicios: solo los que realmente publicó esa administradora
      const { data: pub } = await db.from('public_services').select('name').eq('owner', p.id);
      const valid = new Set((pub ?? []).map((s) => s.name));
      const services = Array.isArray(b.services) ? [...new Set(b.services.map((s: unknown) => clean(s, 80)))].filter((s) => valid.has(s)).slice(0, 6) : [];
      if (!services.length) return json({ error: 'Elegí al menos un servicio.' }, 400);

      let catalogTitle: string | null = null;
      if (UUID.test(catalogId)) {
        const { data: c } = await db.from('catalog_items').select('title').eq('id', catalogId).eq('owner', p.id).eq('published', true).maybeSingle();
        catalogTitle = c ? c.title : null;
      }

      // reserva atómica del horario: si otra persona lo tomó, no se pisa
      const { data: held } = await db.from('slots').update({ status: 'requested' })
        .eq('id', slotId).eq('owner', p.id).eq('status', 'open').gt('starts_at', new Date().toISOString())
        .select('id, starts_at').maybeSingle();
      if (!held) return json({ error: 'Ese horario ya no está disponible. Elegí otro.' }, 409);

      const { error } = await db.from('appointment_requests').insert({
        owner: p.id, slot_id: held.id, slot_starts_at: held.starts_at, client_name: name,
        contact_type: contactType, contact_value: contact, services, catalog_title: catalogTitle, notes: notes || null,
      });
      if (error) {
        await db.from('slots').update({ status: 'open' }).eq('id', held.id);
        return json({ error: 'No se pudo enviar la solicitud.' }, 500);
      }
      return json({ ok: true });
    }
    return json({ error: 'Método no permitido.' }, 405);
  } catch (_e) {
    return json({ error: 'Error del servidor.' }, 500);   // sin detalles internos
  }
});
