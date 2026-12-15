// Función pública de turnos (Edge Function de Supabase, Deno).
// Desplegar SIN verificación JWT (la usan clientas sin cuenta). Toda la seguridad está acá:
// validación de entradas, límite de intentos, honeypot, Turnstile opcional y respuesta recortada.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE_ORIGIN = (Deno.env.get('SITE_ORIGIN') ?? '').replace(/\/$/, '');
const TURNSTILE_SECRET = Deno.env.get('TURNSTILE_SECRET') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const CAPTCHA = TURNSTILE_SECRET !== '';
const REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': SITE_ORIGIN || '*',
  'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-cron-secret',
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

async function publicData(slug: string, ipHash: string) {
  if (!(await allowed(`get:${ipHash}`, 90, 60))) return { error: 'Demasiadas consultas. Probá en un minuto.', status: 429 };
  if (!SLUG.test(slug)) return { error: 'Enlace inválido.', status: 404 };
  const { data: p } = await db.from('profiles').select('id, business_name, city, province').eq('slug', slug).maybeSingle();
  if (!p) return { error: 'Enlace inválido.', status: 404 };
  await db.from('slots').update({ status: 'open', request_expires_at: null })
    .eq('owner', p.id).eq('status', 'requested').lt('request_expires_at', new Date().toISOString());
  const [svc, cat, slots, settings] = await Promise.all([
    db.from('public_services').select('name, price').eq('owner', p.id).order('name'),
    db.from('catalog_items').select('id, service_name, title, price, media_path, media_type').eq('owner', p.id).eq('published', true).order('created_at', { ascending: false }).limit(60),
    db.from('slots').select('id, starts_at').eq('owner', p.id).eq('status', 'open').gt('starts_at', new Date().toISOString()).order('starts_at').limit(500),
    db.rpc('public_booking_settings', { p_slug: slug }),
  ]);
  const s = Array.isArray(settings.data) ? settings.data[0] : null;
  return {
    business: { name: p.business_name, place: [p.city, p.province].filter(Boolean).join(', ') },
    captcha: CAPTCHA,
    services: svc.data ?? [],
    catalog: (cat.data ?? []).map((c) => ({ id: c.id, service: c.service_name, title: c.title, price: c.price, type: c.media_type, url: `${SUPABASE_URL}/storage/v1/object/public/catalog/${c.media_path}` })),
    slots: (slots.data ?? []).map((s) => ({ id: s.id, at: s.starts_at })),
    policy: s ? {
      slotMinutes: s.slot_minutes,
      depositRequired: s.deposit_required,
      depositAmount: s.deposit_amount,
      depositDetails: s.deposit_details,
      cancellationHours: s.cancellation_hours,
      reminderHours: s.reminder_hours,
    } : null,
  };
}

async function manageData(token: string, ipHash: string, slug: string) {
  if (!(await allowed(`manage:${ipHash}`, 120, 300))) return { error: 'Demasiadas consultas. Probá en unos minutos.', status: 429 };
  if (!UUID.test(token)) return { error: 'Enlace inválido.', status: 404 };
  const { data } = await db.rpc('get_manage_booking', { p_token: token });
  const r = Array.isArray(data) ? data[0] : null;
  if (!r) return { error: 'Enlace inválido o el turno ya no está activo.', status: 404 };
  const { data: slots } = await db.from('slots').select('id, starts_at')
    .eq('owner', r.owner).eq('status', 'open').gt('starts_at', new Date().toISOString()).order('starts_at').limit(200);
  return {
    booking: {
      client: r.client_name, startsAt: r.slot_starts_at, services: r.services,
      status: r.status, business: r.business_name, contactType: r.contact_type,
      depositRequired: r.deposit_required, depositAmount: r.deposit_amount,
      depositDetails: r.deposit_details, cancellationHours: r.cancellation_hours,
    },
    slots: (slots ?? []).map((s) => ({ id: s.id, at: s.starts_at })),
    ownerSlug: slug || '',
  };
}

async function reminders(secret: string) {
  if (!CRON_SECRET || secret !== CRON_SECRET) return { error: 'No autorizado.', status: 401 };
  const { data } = await db.rpc('pending_booking_reminders', { p_limit: 50 });
  return {
    reminders: (data ?? []).map((r) => ({
      id: r.id, business: r.business_name, client: r.client_name,
      contactType: r.contact_type, contactValue: r.contact_value,
      startsAt: r.slot_starts_at, services: r.services,
      whatsappLink: r.contact_type === 'whatsapp'
        ? `https://wa.me/${r.contact_value}?text=${encodeURIComponent(`Recordatorio: tu turno en ${r.business_name} es el ${new Date(r.slot_starts_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}.`)}`
        : null,
      mailLink: r.contact_type === 'email'
        ? `mailto:${r.contact_value}?subject=${encodeURIComponent('Recordatorio de tu turno')}&body=${encodeURIComponent(`Tu turno en ${r.business_name} es el ${new Date(r.slot_starts_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}.`)}`
        : null,
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const ip = (req.headers.get('x-forwarded-for') ?? 'x').split(',')[0].trim();
  const ipHash = await sha(ip);
  const url = new URL(req.url);
  const action = clean(url.searchParams.get('action'), 20);

  try {
    if (req.method === 'GET') {
      if (action === 'reminders') {
        const out = await reminders(req.headers.get('x-cron-secret') ?? '');
        return json(out, out.status ?? 200);
      }
      if (action === 'manage') {
        const out = await manageData(clean(url.searchParams.get('token'), 40), ipHash, clean(url.searchParams.get('e'), 40));
        return json(out, out.status ?? 200);
      }
      const out = await publicData(clean(url.searchParams.get('e'), 40), ipHash);
      return json(out, out.status ?? 200);
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Datos inválidos.' }, 400);
      const b = body as Record<string, unknown>;
      const postAction = clean(b.action, 20);

      if (postAction === 'reminder-done') {
        const out = await reminders(req.headers.get('x-cron-secret') ?? '');
        if (out.status) return json(out, out.status);
        const id = clean(b.id, 40);
        if (!UUID.test(id)) return json({ error: 'Datos inválidos.' }, 400);
        await db.rpc('mark_booking_reminder', { p_id: id });
        return json({ ok: true });
      }

      if (postAction === 'manage') {
        if (!(await allowed(`manage-post:${ipHash}`, 20, 600))) return json({ error: 'Demasiadas solicitudes. Probá más tarde.' }, 429);
        const token = clean(b.token, 40);
        if (!UUID.test(token)) return json({ error: 'Enlace inválido.' }, 400);
        const intent = b.intent === 'cancel' ? 'cancel' : b.intent === 'reschedule' ? 'reschedule' : '';
        if (!intent) return json({ error: 'Acción inválida.' }, 400);
        if (intent === 'cancel') {
          const { data } = await db.rpc('cancel_booking_by_token', { p_token: token, p_reason: clean(b.reason, 120) });
          if (data !== true) return json({ error: 'No se puede cancelar: el turno es muy cercano o ya pasó. Contactá al estudio.' }, 400);
          return json({ ok: true, message: 'Turno cancelado. El horario quedó libre.' });
        }
        const slotId = clean(b.slot_id, 40);
        if (!UUID.test(slotId)) return json({ error: 'Elegí un horario válido.' }, 400);
        const { data } = await db.rpc('reschedule_booking_by_token', { p_token: token, p_slot: slotId });
        const r = Array.isArray(data) ? data[0] : null;
        if (!r?.ok) return json({ error: r?.message || 'No se pudo reprogramar.' }, 400);
        return json({ ok: true, message: r.message, startsAt: r.starts_at });
      }

      if (!(await allowed(`post:${ipHash}`, 6, 600))) return json({ error: 'Demasiadas solicitudes. Probá más tarde.' }, 429);
      if (clean(b.website, 50) !== '') return json({ ok: true });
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

      const { data: settings } = await db.from('booking_settings').select('deposit_required').eq('owner', p.id).maybeSingle();
      if (settings?.deposit_required && b.deposit_paid !== true) return json({ error: 'Para solicitar el turno tenés que confirmar el pago de la seña.' }, 400);

      const { data: pub } = await db.from('public_services').select('name').eq('owner', p.id);
      const valid = new Set((pub ?? []).map((s) => s.name));
      const services = Array.isArray(b.services) ? [...new Set(b.services.map((s: unknown) => clean(s, 80)))].filter((s) => valid.has(s)).slice(0, 6) : [];
      if (!services.length) return json({ error: 'Elegí al menos un servicio.' }, 400);

      let catalogTitle: string | null = null;
      if (UUID.test(catalogId)) {
        const { data: c } = await db.from('catalog_items').select('title').eq('id', catalogId).eq('owner', p.id).eq('published', true).maybeSingle();
        catalogTitle = c ? c.title : null;
      }

      const { data: dup } = await db.from('appointment_requests')
        .select('id, manage_token').eq('owner', p.id).eq('slot_id', slotId).eq('contact_value', contact).eq('status', 'pending')
        .gt('created_at', new Date(Date.now() - 120000).toISOString()).maybeSingle();
      if (dup) {
        const manage = dup.manage_token || (await db.rpc('create_manage_token', { p_req: dup.id, p_owner: p.id })).data;
        return json({ ok: true, manageToken: manage, manageUrl: manage && SITE_ORIGIN ? `${SITE_ORIGIN}/?gestion=${manage}` : '' });
      }

      const { data: held } = await db.from('slots').update({
        status: 'requested',
        request_expires_at: new Date(Date.now() + REQUEST_TTL_MS).toISOString(),
      })
        .eq('id', slotId).eq('owner', p.id).eq('status', 'open').gt('starts_at', new Date().toISOString())
        .select('id, starts_at').maybeSingle();
      if (!held) return json({ error: 'Ese horario ya no está disponible. Elegí otro.' }, 409);

      const { data: created, error } = await db.from('appointment_requests').insert({
        owner: p.id, slot_id: held.id, slot_starts_at: held.starts_at, client_name: name,
        contact_type: contactType, contact_value: contact, services, catalog_title: catalogTitle, notes: notes || null,
      }).select('id').single();
      if (error || !created) {
        await db.from('slots').update({ status: 'open', request_expires_at: null }).eq('id', held.id);
        return json({ error: 'No se pudo enviar la solicitud.' }, 500);
      }
      const manage = (await db.rpc('create_manage_token', { p_req: created.id, p_owner: p.id })).data;
      return json({
        ok: true,
        manageToken: manage,
        manageUrl: manage && SITE_ORIGIN ? `${SITE_ORIGIN}/?gestion=${manage}` : '',
      });
    }
    return json({ error: 'Método no permitido.' }, 405);
  } catch (_e) {
    return json({ error: 'Error del servidor.' }, 500);
  }
});
