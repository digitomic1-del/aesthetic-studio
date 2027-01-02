// Desplegar SIN verificacion JWT (la usan clientas sin cuenta). Toda la seguridad esta aca:
// validacion de entradas, limite de intentos, honeypot, Turnstile opcional y respuesta recortada.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE_ORIGIN = (Deno.env.get('SITE_ORIGIN') ?? '').replace(/\/$/, '');
const TURNSTILE_SECRET = Deno.env.get('TURNSTILE_SECRET') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const MP_CLIENT_ID = Deno.env.get('MP_CLIENT_ID') ?? '';
const MP_CLIENT_SECRET = Deno.env.get('MP_CLIENT_SECRET') ?? '';
const MP_REDIRECT_URI = Deno.env.get('MP_REDIRECT_URI') ?? `${SUPABASE_URL}/functions/v1/public-booking?action=mp-callback`;
const PANEL_URL = (Deno.env.get('PANEL_URL') ?? Deno.env.get('PUBLIC_PANEL_URL') ?? 'https://panel-five-ecru.vercel.app').replace(/\/$/, '');
const PWA_URL = (Deno.env.get('PWA_URL') ?? Deno.env.get('PUBLIC_PWA_URL') ?? 'https://aesthetic-studio-pc.vercel.app').replace(/\/$/, '');
const MP_RETURN_URL = Deno.env.get('MP_RETURN_URL') ?? 'estudiounas://mp-connected';
const CAPTCHA = TURNSTILE_SECRET !== '';
const REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const DEPOSIT_TTL_MS = 30 * 60 * 1000;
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
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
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

async function ownerFromBearer(req: Request) {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const jwt = clean(match[1], 2048);
  const { data, error } = await db.auth.getUser(jwt);
  return error || !data.user ? null : data.user.id;
}

function htmlPage(title: string, message: string, ok: boolean, redirect: string | null) {
  const safeRedirect = redirect ? JSON.stringify(redirect) : 'null';
  const body = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${redirect ? `<meta http-equiv="refresh" content="0;url=${esc(redirect)}">` : ''}<title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;background:#181416;color:#F4EFF2;margin:0;padding:40px;text-align:center}.card{max-width:520px;margin:auto;background:#241F23;border:1px solid #3A3238;border-radius:16px;padding:28px}h1{color:#EBC9D6;font-size:22px}p{line-height:1.5}a{color:#EBC9D6;display:inline-block;margin-top:14px;font-weight:600}</style></head><body><div class="card"><h1>${esc(title)}</h1><p>${esc(message)}</p>${redirect ? `<p><a id="back" href="${esc(redirect)}">Volver a la app</a></p><p style="opacity:.8;font-size:13px">Intentando volver a Aesthetic Studio...</p><script>(function(){var u=${safeRedirect};if(!u)return;try{window.location.replace(u);}catch(e){}try{window.location.href=u;}catch(e){}setTimeout(function(){try{window.open(u,'_self');}catch(e){}},250);setTimeout(function(){try{var a=document.getElementById('back');if(a)a.click();}catch(e){}},900);})();</script>` : ''}</div></body></html>`;
  return new Response(body, { status: ok ? 200 : 400, headers: { ...cors, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function publicData(slug: string, ipHash: string) {
  if (!(await allowed(`get:${ipHash}`, 90, 60))) return { error: 'Demasiadas consultas. Proba en un minuto.', status: 429 };
  if (!SLUG.test(slug)) return { error: 'Enlace inválido.', status: 404 };
  const { data: p } = await db.from('profiles').select('id, business_name, city, province').eq('slug', slug).maybeSingle();
  if (!p) return { error: 'Enlace inválido.', status: 404 };
  await db.rpc('expire_pending_deposits');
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
    catalog: (cat.data ?? []).map((c: Record<string, unknown>) => ({ id: c.id, service: c.service_name, title: c.title, price: c.price, type: c.media_type, url: `${SUPABASE_URL}/storage/v1/object/public/catalog/${c.media_path}` })),
    slots: (slots.data ?? []).map((s: Record<string, unknown>) => ({ id: s.id, at: s.starts_at })),
    policy: s ? {
      slotMinutes: s.slot_minutes,
      depositRequired: s.deposit_required,
      depositAmount: s.deposit_amount,
      depositDetails: s.deposit_details,
      cancellationHours: s.cancellation_hours,
      reminderHours: s.reminder_hours,
      depositProvider: s.deposit_provider === 'mercadopago' ? 'mercadopago' : 'manual',
      rescheduleLimit: Number.isFinite(Number(s.reschedule_limit)) ? Number(s.reschedule_limit) : 1,
    } : null,
  };
}

async function manageData(token: string, ipHash: string) {
  if (!(await allowed(`manage:${ipHash}`, 120, 300))) return { error: 'Demasiadas consultas. Proba en unos minutos.', status: 429 };
  if (!UUID.test(token)) return { error: 'Enlace inválido.', status: 404 };
  const { data } = await db.rpc('get_manage_booking', { p_token: token });
  const r = Array.isArray(data) ? data[0] : null;
  if (!r) return { error: 'Enlace inválido o el turno ya no está activo.', status: 404 };
  const { data: slots } = await db.from('slots').select('id, starts_at')
    .eq('owner', r.owner).eq('status', 'open').gt('starts_at', new Date().toISOString()).order('starts_at').limit(200);
  return {
    booking: {
      client: r.client_name, startsAt: r.slot_starts_at, services: r.services,
      status: r.status, business: r.business_name, contactType: r.contact_type, contactValue: r.contact_value,
      depositRequired: r.deposit_required, depositAmount: r.deposit_amount,
      depositDetails: r.deposit_details, cancellationHours: r.cancellation_hours,
      rescheduleCount: Number(r.reschedule_count ?? 0),
      rescheduleLimit: Number.isFinite(Number(r.reschedule_limit)) ? Number(r.reschedule_limit) : 1,
    },
    slots: (slots ?? []).map((s: Record<string, unknown>) => ({ id: s.id, at: s.starts_at })),
  };
}

async function mpCreatePreference(accessToken: string, reqId: string, amount: number, title: string, backUrl: string, notifyUrl: string) {
  const r = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: [{ id: reqId, title: title.slice(0, 120), quantity: 1, currency_id: 'ARS', unit_price: Number(amount) }],
      external_reference: reqId,
      back_urls: { success: backUrl, failure: backUrl, pending: backUrl },
      auto_return: 'approved',
      notification_url: notifyUrl,
      statement_descriptor: 'AESTHETIC STUDIO',
      metadata: { request_id: reqId },
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as Record<string, unknown>)?.message as string || (j as Record<string, unknown>)?.error as string || 'Mercado Pago rechazo la preferencia.');
  return { checkoutUrl: (j as Record<string, unknown>).init_point || (j as Record<string, unknown>).sandbox_init_point, externalId: String((j as Record<string, unknown>).id || reqId) };
}

async function mpVerifyPaid(accessToken: string, reqId: string) {
  const u = `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(reqId)}&sort=date_created&criteria=desc&limit=10`;
  const r = await fetch(u, { headers: { 'Authorization': `Bearer ${accessToken}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return null;
  const results = Array.isArray((j as Record<string, unknown>)?.results) ? (j as Record<string, unknown>).results as Record<string, unknown>[] : [];
  const approved = results.find((p) => p?.status === 'approved');
  return approved ? String(approved.id) : null;
}

async function mpTokenForOwner(owner: string) {
  const { data: s } = await db.from('booking_settings')
    .select('mp_access_token, mp_refresh_token, mp_token_expires_at, mp_user_id')
    .eq('owner', owner).maybeSingle();
  if (!s) return null;
  let token = (s as Record<string, unknown>).mp_access_token ? String((s as Record<string, unknown>).mp_access_token) : null;
  const refresh = (s as Record<string, unknown>).mp_refresh_token ? String((s as Record<string, unknown>).mp_refresh_token) : null;
  const exp = (s as Record<string, unknown>).mp_token_expires_at ? new Date(String((s as Record<string, unknown>).mp_token_expires_at)).getTime() : 0;
  if (token && (!exp || Date.now() < exp - 5 * 60 * 1000)) return token;
  if (!refresh || !MP_CLIENT_ID || !MP_CLIENT_SECRET) return token;
  const r = await fetch('https://api.mercadopago.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: MP_CLIENT_ID, client_secret: MP_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: refresh }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !(j as Record<string, unknown>).access_token) return token;
  token = String((j as Record<string, unknown>).access_token);
  const update: Record<string, unknown> = {
    mp_access_token: token,
    mp_refresh_token: (j as Record<string, unknown>).refresh_token ? String((j as Record<string, unknown>).refresh_token) : refresh,
    mp_token_expires_at: new Date(Date.now() + Number((j as Record<string, unknown>).expires_in || 15552000) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  if ((j as Record<string, unknown>).user_id) update.mp_user_id = String((j as Record<string, unknown>).user_id);
  await db.from('booking_settings').update(update).eq('owner', owner);
  return token;
}

async function confirmMpPayment(reqId: string) {
  const { data: reqRow } = await db.from('appointment_requests')
    .select('id, owner, status, deposit_provider').eq('id', reqId).maybeSingle();
  if (!reqRow || (reqRow as Record<string, unknown>).status !== 'pending_payment') return;
  if ((reqRow as Record<string, unknown>).deposit_provider && (reqRow as Record<string, unknown>).deposit_provider !== 'mercadopago') return;
  const tok = await mpTokenForOwner(String((reqRow as Record<string, unknown>).owner));
  if (!tok) return;
  const paidId = await mpVerifyPaid(tok, reqId);
  if (paidId) await db.rpc('confirm_deposit_payment', { p_req: reqId, p_payment_id: paidId, p_provider: 'mercadopago' });
}

async function depositStatus(token: string, ipHash: string) {
  if (!(await allowed(`depst:${ipHash}`, 120, 300))) return { error: 'Demasiadas consultas.', status: 429 };
  if (!UUID.test(token)) return { error: 'Enlace inválido.', status: 404 };
  const { data } = await db.rpc('get_deposit_status', { p_token: token });
  const row = Array.isArray(data) ? data[0] as Record<string, unknown> : null;
  if (!row) return { error: 'Pago no encontrado.', status: 404 };
  if (row.status === 'pending_payment') {
    const { data: req } = await db.from('appointment_requests').select('id, owner, deposit_provider').eq('deposit_check_token', token).maybeSingle();
    if (req && (req as Record<string, unknown>).deposit_provider === 'mercadopago') {
      try { await confirmMpPayment(String((req as Record<string, unknown>).id)); } catch (_e) { void _e; }
    }
    const { data: again } = await db.rpc('get_deposit_status', { p_token: token });
    const r2 = Array.isArray(again) ? again[0] as Record<string, unknown> : row;
    return { status: r2.status, depositStatus: r2.deposit_status, checkoutUrl: r2.checkout_url, startsAt: r2.starts_at, business: r2.business_name };
  }
  return { status: row.status, depositStatus: row.deposit_status, checkoutUrl: row.checkout_url, startsAt: row.starts_at, business: row.business_name };
}

async function reminders(secret: string) {
  if (!CRON_SECRET || secret !== CRON_SECRET) return { error: 'No autorizado.', status: 401 };
  await db.rpc('expire_pending_deposits');
  const { data } = await db.rpc('pending_booking_reminders', { p_limit: 50 });
  return {
    reminders: (data ?? []).map((r: Record<string, unknown>) => ({
      id: r.id, business: r.business_name, client: r.client_name,
      contactType: r.contact_type, contactValue: r.contact_value,
      startsAt: r.slot_starts_at, services: r.services,
      whatsappLink: r.contact_type === 'whatsapp'
        ? `https://wa.me/${r.contact_value}?text=${encodeURIComponent(`Recordatorio: tu turno en ${r.business_name} es el ${new Date(String(r.slot_starts_at)).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}.`)}`
        : null,
      mailLink: r.contact_type === 'email'
        ? `mailto:${r.contact_value}?subject=${encodeURIComponent('Recordatorio de tu turno')}&body=${encodeURIComponent(`Tu turno en ${r.business_name} es el ${new Date(String(r.slot_starts_at)).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}.`)}`
        : null,
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const ip = (req.headers.get('x-forwarded-for') ?? 'x').split(',')[0].trim();
  const ipHash = await sha(ip);
  const url = new URL(req.url);
  const action = clean(url.searchParams.get('action'), 30);

  try {
    if (req.method === 'GET') {
      if (action === 'payment-webhook') {
        const reqId = clean(url.searchParams.get('req'), 40);
        const provider = clean(url.searchParams.get('provider'), 20);
        if (UUID.test(reqId) && provider === 'mercadopago') {
          try { await confirmMpPayment(reqId); } catch (_e) { /* ignore */ }
        }
        return json({ ok: true });
      }
      if (action === 'mp-callback') {
        const rawState = clean(url.searchParams.get('state'), 400);
        const parts = rawState.split(':');
        const owner = parts[0] || '';
        const nonce = parts[1] || '';
        const platform = (parts[2] === 'web' ? 'web' : 'native');
        let pwaOrigin = PWA_URL;
        try {
          const dec = decodeURIComponent(parts[3] || '');
          if (/^https?:\/\//.test(dec)) pwaOrigin = dec.replace(/\/$/, '');
        } catch { /* keep default */ }
        const mpReturn = (status: 'connected' | 'error', reason = '') => {
          if (platform === 'web') {
            const u = new URL(pwaOrigin || PWA_URL);
            u.searchParams.set('mp_connect', status);
            if (reason) u.searchParams.set('mp_reason', reason.slice(0, 80));
            return Response.redirect(u.toString(), 302);
          }
          const panel = new URL(`${PANEL_URL}/mp-retorno`);
          panel.searchParams.set('status', status);
          if (reason) panel.searchParams.set('reason', reason.slice(0, 80));
          return Response.redirect(panel.toString(), 302);
        };
        const mpError = clean(url.searchParams.get('error'), 120);
        if (mpError) return mpReturn('error', mpError);
        const code = clean(url.searchParams.get('code'), 200);
        if (!code || !UUID.test(owner || '') || !UUID.test(nonce || '')) return mpReturn('error', 'invalid_state');
        const { data: st } = await db.from('booking_settings').select('mp_oauth_state, updated_at').eq('owner', owner).maybeSingle();
        const age = st && (st as Record<string, unknown>).updated_at ? Date.now() - new Date(String((st as Record<string, unknown>).updated_at)).getTime() : Number.MAX_SAFE_INTEGER;
        if (!st || (st as Record<string, unknown>).mp_oauth_state !== nonce || age > 10 * 60 * 1000) return mpReturn('error', 'expired_state');
        if (!MP_CLIENT_ID || !MP_CLIENT_SECRET) return mpReturn('error', 'mp_not_configured');
        const r = await fetch('https://api.mercadopago.com/oauth/token', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_id: MP_CLIENT_ID, client_secret: MP_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: MP_REDIRECT_URI, test_token: 'false' }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !(j as Record<string, unknown>).access_token) return mpReturn('error', 'token_exchange_failed');
        const update: Record<string, unknown> = {
          mp_access_token: String((j as Record<string, unknown>).access_token),
          mp_refresh_token: (j as Record<string, unknown>).refresh_token ? String((j as Record<string, unknown>).refresh_token) : null,
          mp_token_expires_at: new Date(Date.now() + Number((j as Record<string, unknown>).expires_in || 15552000) * 1000).toISOString(),
          mp_user_id: (j as Record<string, unknown>).user_id ? String((j as Record<string, unknown>).user_id) : 'connected',
          mp_oauth_state: null,
          updated_at: new Date().toISOString(),
        };
        const { error: upError } = await db.from('booking_settings').upsert({ owner, ...update }, { onConflict: 'owner' });
        if (upError) return mpReturn('error', 'save_failed');
        return mpReturn('connected');
      }
      if (action === 'reminders') {
        const out = await reminders(req.headers.get('x-cron-secret') ?? '');
        return json(out, (out as Record<string, unknown>).status as number ?? 200);
      }
      if (action === 'manage') {
        const out = await manageData(clean(url.searchParams.get('token'), 40), ipHash);
        return json(out, (out as Record<string, unknown>).status as number ?? 200);
      }
      if (action === 'deposit-status') {
        const out = await depositStatus(clean(url.searchParams.get('token'), 40), ipHash);
        return json(out, typeof (out as Record<string, unknown>).status === 'number' ? (out as Record<string, unknown>).status as number : 200);
      }
      const out = await publicData(clean(url.searchParams.get('e'), 40), ipHash);
      return json(out, (out as Record<string, unknown>).status as number ?? 200);
    }

    if (req.method === 'POST') {
      if (action === 'payment-webhook') {
        const reqId = clean(url.searchParams.get('req'), 40);
        const provider = clean(url.searchParams.get('provider'), 20);
        if (UUID.test(reqId) && provider === 'mercadopago') {
          try { await confirmMpPayment(reqId); } catch (_e) { /* ignore */ }
        }
        return json({ ok: true });
      }
      if (action === 'mp-connect' || action === 'mp-disconnect') {
        if (!(await allowed(`mp-auth:${ipHash}`, 20, 600))) return json({ error: 'Demasiadas solicitudes. Prob? mas tarde.' }, 429);
        const owner = await ownerFromBearer(req);
        if (!owner) return json({ error: 'Inici? sesi??n en la app para conectar Mercado Pago.' }, 401);
        if (action === 'mp-disconnect') {
          await db.from('booking_settings').upsert({
            owner,
            mp_access_token: null,
            mp_refresh_token: null,
            mp_token_expires_at: null,
            mp_user_id: null,
            mp_oauth_state: null,
            deposit_provider: 'manual',
            updated_at: new Date().toISOString(),
          }, { onConflict: 'owner' });
          return json({ ok: true });
        }
        if (!MP_CLIENT_ID || !MP_CLIENT_SECRET) return json({ error: 'Mercado Pago no est? configurado en el servidor (faltan MP_CLIENT_ID/MP_CLIENT_SECRET).' }, 400);
        const reqBody = await req.json().catch(() => ({} as Record<string, unknown>));
        const platform = reqBody && (reqBody as Record<string, unknown>).platform === 'web' ? 'web' : 'native';
        const originRaw = reqBody && typeof (reqBody as Record<string, unknown>).origin === 'string' ? String((reqBody as Record<string, unknown>).origin) : '';
        const origin = /^https?:\/\//.test(originRaw) ? originRaw.replace(/\/$/, '') : PWA_URL;
        const nonce = crypto.randomUUID();
        const state = `${owner}:${nonce}:${platform === "web" ? "web" : "native"}:${encodeURIComponent(origin)}`;
        const { error: upError } = await db.from('booking_settings').upsert({
          owner,
          mp_oauth_state: nonce,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'owner' });
        if (upError) return json({ error: 'No se pudo iniciar la conexi??n.' }, 500);
        const auth = new URL('https://auth.mercadopago.com/authorization');
        auth.searchParams.set('response_type', 'code');
        auth.searchParams.set('client_id', MP_CLIENT_ID);
        auth.searchParams.set('platform_id', 'mp');
        auth.searchParams.set('state', state);
        auth.searchParams.set('redirect_uri', MP_REDIRECT_URI);
        return json({ url: auth.toString() });
      }
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Datos inválidos.' }, 400);
      const b = body as Record<string, unknown>;
      const postAction = clean(b.action, 30);

      if (postAction === 'reminder-done') {
        const out = await reminders(req.headers.get('x-cron-secret') ?? '');
        if ((out as Record<string, unknown>).status) return json(out, (out as Record<string, unknown>).status as number);
        const id = clean(b.id, 40);
        if (!UUID.test(id)) return json({ error: 'Datos inválidos.' }, 400);
        await db.rpc('mark_booking_reminder', { p_id: id });
        return json({ ok: true });
      }

      if (postAction === 'reschedule-notified') {
        if (!(await allowed(`manage-post:${ipHash}`, 20, 600))) return json({ error: 'Demasiadas solicitudes. Proba mas tarde.' }, 429);
        const token = clean(b.token, 40);
        if (!UUID.test(token)) return json({ error: 'Enlace inválido.' }, 400);
        const { data: req } = await db.from('appointment_requests')
          .select('id').eq('manage_token', token).eq('status', 'accepted').maybeSingle();
        if (!req) return json({ error: 'No se encontro el turno.' }, 404);
        const { error: upError } = await db.from('appointment_requests')
          .update({ reschedule_notified_at: new Date().toISOString() })
          .eq('id', (req as Record<string, unknown>).id)
          .is('reschedule_notified_at', null);
        if (upError) return json({ error: 'No se pudo marcar el aviso.' }, 500);
        return json({ ok: true });
      }

      if (postAction === 'manage') {
        if (!(await allowed(`manage-post:${ipHash}`, 20, 600))) return json({ error: 'Demasiadas solicitudes. Proba mas tarde.' }, 429);
        const token = clean(b.token, 40);
        if (!UUID.test(token)) return json({ error: 'Enlace inválido.' }, 400);
        const intent = b.intent === 'cancel' ? 'cancel' : b.intent === 'reschedule' ? 'reschedule' : '';
        if (!intent) return json({ error: 'Accion invalida.' }, 400);
        if (intent === 'cancel') {
          const { data } = await db.rpc('cancel_booking_by_token', { p_token: token, p_reason: clean(b.reason, 120) });
          if (data !== true) return json({ error: 'No se puede cancelar: el turno es muy cercano o ya paso. Contacta al estudio.' }, 400);
          return json({ ok: true, message: 'Turno cancelado. El horario quedo libre.' });
        }
        const slotId = clean(b.slot_id, 40);
        if (!UUID.test(slotId)) return json({ error: 'Elegí un horario válido.' }, 400);
        const { data } = await db.rpc('reschedule_booking_by_token', { p_token: token, p_slot: slotId });
        const r = Array.isArray(data) ? data[0] : null;
        if (!(r as Record<string, unknown>)?.ok) return json({ error: (r as Record<string, unknown>)?.message || 'No se pudo reprogramar.' }, 400);
        return json({ ok: true, message: (r as Record<string, unknown>).message, startsAt: (r as Record<string, unknown>).starts_at });
      }

      if (!(await allowed(`post:${ipHash}`, 6, 600))) return json({ error: 'Demasiadas solicitudes. Proba mas tarde.' }, 429);
      if (clean(b.website, 50) !== '') return json({ ok: true });
      if (!(await turnstileOk(clean(b.token, 2048), ip))) return json({ error: 'No pudimos verificar que sos una persona. Reintenta.' }, 400);

      const slug = clean(b.e, 40);
      const slotId = clean(b.slot_id, 40);
      const name = clean(b.name, 60);
      const contactType = b.contact_type === 'email' ? 'email' : b.contact_type === 'whatsapp' ? 'whatsapp' : '';
      let contact = clean(b.contact, 120);
      const notes = clean(b.notes, 300);
      const catalogId = clean(b.catalog_id, 40);
      if (!SLUG.test(slug) || !UUID.test(slotId)) return json({ error: 'Datos inválidos.' }, 400);
      if (name.length < 2) return json({ error: 'Escribi tu nombre.' }, 400);
      if (contactType === 'whatsapp') {
        let d = contact.replace(/\D/g, '');
        d = d.replace(/^549?/, '').replace(/^0/, '');
        if (!/^\d{10}$/.test(d)) return json({ error: 'WhatsApp inválido: código de área + número (10 dígitos).' }, 400);
        contact = '549' + d;
      } else if (contactType === 'email') {
        contact = contact.toLowerCase();
        if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(contact)) return json({ error: 'Mail inválido.' }, 400);
      } else return json({ error: 'Elegi como recibir la confirmacion.' }, 400);

      const { data: p } = await db.from('profiles').select('id, business_name').eq('slug', slug).maybeSingle();
      if (!p) return json({ error: 'Enlace inválido.' }, 404);
      if (!(await allowed(`slug:${slug}`, 40, 3600))) return json({ error: 'Este estudio recibio muchas solicitudes. Proba mas tarde.' }, 429);

      const { data: settings } = await db.from('booking_settings')
        .select('deposit_required, deposit_amount, deposit_provider, mp_user_id')
        .eq('owner', p.id).maybeSingle();
      const depositRequired = !!settings?.deposit_required;
      const provider = settings?.deposit_provider === 'mercadopago' ? 'mercadopago' : 'manual';
      const auto = depositRequired && provider === 'mercadopago';
      if (depositRequired && !auto && b.deposit_paid !== true) return json({ error: 'Este estudio requiere confirmacion manual de la sena.' }, 400);
      if (auto && (!settings?.deposit_amount || Number(settings.deposit_amount) <= 0)) return json({ error: 'El estudio no tiene configurado el monto de la sena.' }, 400);
      if (auto && !settings?.mp_user_id) return json({ error: 'El estudio todavia no conecto Mercado Pago. Contactalo.' }, 400);

      const { data: pub } = await db.from('public_services').select('name').eq('owner', p.id);
      const valid = new Set((pub ?? []).map((s: Record<string, unknown>) => s.name));
      const services = Array.isArray(b.services) ? [...new Set(b.services.map((s: unknown) => clean(s, 80)))].filter((s) => valid.has(s)).slice(0, 6) : [];
      if (!services.length) return json({ error: 'Elegi al menos un servicio.' }, 400);

      let catalogTitle: string | null = null;
      if (UUID.test(catalogId)) {
        const { data: c } = await db.from('catalog_items').select('title').eq('id', catalogId).eq('owner', p.id).eq('published', true).maybeSingle();
        catalogTitle = c ? (c as Record<string, unknown>).title as string : null;
      }

      const { data: dup } = await db.from('appointment_requests')
        .select('id, manage_token, status, deposit_checkout_url, deposit_check_token').eq('owner', p.id).eq('slot_id', slotId).eq('contact_value', contact).in('status', ['pending', 'pending_payment'])
        .gt('created_at', new Date(Date.now() - 120000).toISOString()).maybeSingle();
      if (dup) {
        const manage = (dup as Record<string, unknown>).manage_token || (await db.rpc('create_manage_token', { p_req: (dup as Record<string, unknown>).id, p_owner: p.id })).data;
        return json({ ok: true, manageToken: manage, manageUrl: manage && SITE_ORIGIN ? `${SITE_ORIGIN}/?gestion=${manage}` : '', pendingPayment: (dup as Record<string, unknown>).status === 'pending_payment', checkoutUrl: (dup as Record<string, unknown>).deposit_checkout_url || '', depositToken: (dup as Record<string, unknown>).deposit_check_token || '' });
      }

      const holdMs = auto ? DEPOSIT_TTL_MS : REQUEST_TTL_MS;
      const { data: held } = await db.from('slots').update({
        status: 'requested',
        request_expires_at: new Date(Date.now() + holdMs).toISOString(),
      })
        .eq('id', slotId).eq('owner', p.id).eq('status', 'open').gt('starts_at', new Date().toISOString())
        .select('id, starts_at').maybeSingle();
      if (!held) return json({ error: 'Ese horario ya no esta disponible. Elegi otro.' }, 409);

      const reqId = crypto.randomUUID();
      const depositCheckToken = auto ? crypto.randomUUID() : null;
      const row: Record<string, unknown> = {
        id: reqId,
        owner: p.id, slot_id: (held as Record<string, unknown>).id, slot_starts_at: (held as Record<string, unknown>).starts_at, client_name: name,
        contact_type: contactType, contact_value: contact, services, catalog_title: catalogTitle, notes: notes || null,
        status: auto ? 'pending_payment' : 'pending',
        deposit_status: depositRequired ? (auto ? 'pending' : 'manual') : 'not_required',
        deposit_provider: depositRequired ? provider : null,
        deposit_expires_at: auto ? new Date(Date.now() + holdMs).toISOString() : null,
        deposit_check_token: depositCheckToken,
      };

      if (auto) {
        try {
          const backUrl = `${SITE_ORIGIN}/?pago=1&token=${depositCheckToken}`;
          const notifyUrl = `${SUPABASE_URL}/functions/v1/public-booking?action=payment-webhook&provider=mercadopago&req=${reqId}`;
          const title = `Sena turno - ${p.business_name}`;
          const amount = Number(settings?.deposit_amount || 0);
          const tok = await mpTokenForOwner(p.id);
          if (!tok) throw new Error('El estudio todavia no conecto Mercado Pago.');
          const pay = await mpCreatePreference(tok, reqId, amount, title, backUrl, notifyUrl);
          row.deposit_checkout_url = pay.checkoutUrl;
          row.deposit_external_id = pay.externalId;
        } catch (e) {
          await db.from('slots').update({ status: 'open', request_expires_at: null }).eq('id', (held as Record<string, unknown>).id);
          return json({ error: e instanceof Error ? e.message : 'No se pudo iniciar el pago de la sena.' }, 400);
        }
      }

      const { error } = await db.from('appointment_requests').insert(row);
      if (error) {
        await db.from('slots').update({ status: 'open', request_expires_at: null }).eq('id', (held as Record<string, unknown>).id);
        return json({ error: 'No se pudo enviar la solicitud.' }, 500);
      }
      const manage = (await db.rpc('create_manage_token', { p_req: reqId, p_owner: p.id })).data;
      return json({
        ok: true,
        pendingPayment: auto,
        checkoutUrl: row.deposit_checkout_url || '',
        depositToken: depositCheckToken || '',
        manageToken: manage,
        manageUrl: manage && SITE_ORIGIN ? `${SITE_ORIGIN}/?gestion=${manage}` : '',
      });
    }
    return json({ error: 'Metodo no permitido.' }, 405);
  } catch (_e) {
    return json({ error: 'Error del servidor.' }, 500);
  }
});
