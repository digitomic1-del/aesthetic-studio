(function () {

  'use strict';

  var CFG = window.APP_CONFIG || {};

  var TZ = 'America/Argentina/Buenos_Aires';

  var app = document.getElementById('app');

  var params = new URLSearchParams(location.search);

  var slug = (params.get('e') || '').toLowerCase();

  var token = (params.get('gestion') || '').toLowerCase();

  var payToken = (params.get('pago') ? (params.get('token') || '') : '').toLowerCase();

  // Enlace p??????blico nuevo: redirigir al portal unificado en Vercel (evita pages.dev/legacy roto)
  if (slug && !token && !payToken) {
    try {
      var target = 'https://panel-five-ecru.vercel.app/reservar/' + encodeURIComponent(slug) + location.hash;
      location.replace(target);
      return;
    } catch (e) { /* fallback local */ }
  }



  // Construye DOM con textContent: el contenido de usuarios nunca se interpreta como HTML

  function h(tag, attrs) {

    var el = document.createElement(tag);

    Object.keys(attrs || {}).forEach(function (k) {

      if (k === 'class') el.className = attrs[k];

      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), attrs[k]);

      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);

    });

    for (var i = 2; i < arguments.length; i++) {

      var c = arguments[i];

      if (c == null || c === false) continue;

      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);

    }

    return el;

  }

  var money = function (n) { return '$ ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };

  var fmt = function (opts) { return new Intl.DateTimeFormat('es-AR', Object.assign({ timeZone: TZ }, opts)); };

  var dayKey = function (iso) { var p = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso)); var o = {}; p.forEach(function (x) { o[x.type] = x.value; }); return o.year + '-' + o.month + '-' + o.day; };

  var timeStr = function (iso) { return fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)); };

  var waUrl = function (phone, text) {
    var n = String(phone || '').replace(/\D/g, '');
    return n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(text) : '';
  };

  var rescheduleText = function (b, iso) {
    var day = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
    return '¡Hola ' + (b.client || '') + '! Confirmamos la reprogramación de tu turno en ' + (b.business || 'el estudio') +
      '.\n\nNuevo día y horario: ' + day + ' - ' + timeStr(iso) + ' hs.\n\nSi necesitás cambiarlo, avisanos. Te esperamos.';
  };



  var S = { data: null, ym: null, day: null, slot: null, services: {}, catalog: null, ctype: 'whatsapp', error: '', busy: false, done: false, token: '', manageUrl: '', view: 'home', depositPaid: false };

  var M = { data: null, newSlot: null, error: '', message: '', busy: false, done: false, waUrl: '' };



  function readJson(r) {
    return r.text().then(function (t) {
      var j = null;
      try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
      if (!r.ok) {
        var msg = (j && (j.error || j.message)) || ('Error HTTP ' + r.status);
        if (!j && t && /<!doctype|<html/i.test(t)) msg = 'El servicio de turnos no respondió correctamente (HTTP ' + r.status + '). Probá de nuevo en unos segundos.';
        throw new Error(msg);
      }
      if (!j) throw new Error('Respuesta inválida del servidor. Probá de nuevo.');
      return j;
    });
  }
  function api(url, options) {
    return fetch(url, options).then(readJson);
  }


  function load() {
    if (token) return loadManage();
    if (payToken) return loadDepositStatus();
    if (!slug) return;
    if (!/^[a-z0-9]{10,32}$/.test(slug)) return fail('Este enlace no es válido.');
    if (!CFG.FUNCTION_URL) return fail('Falta configurar el servicio de turnos.');
    app.replaceChildren(h('p', { class: 'muted center' }, 'Cargando turnos...'));
    fetch(CFG.FUNCTION_URL + '?e=' + encodeURIComponent(slug))
      .then(readJson)
      .then(function (d) {
        S.data = d;
        setMeta(d);
        var first = d.slots[0] ? dayKey(d.slots[0].at) : dayKey(new Date().toISOString());
        S.ym = first.slice(0, 7);
        S.view = params.get('view') === 'catalog' ? 'catalog' : (params.get('view') === 'turno' ? 'booking' : 'home');
        render();
      })
      .catch(function (e) { fail(e.message || 'No se pudo cargar.'); });
  }

  function setMeta(d) {

    var name = (d && d.business && d.business.name) || 'Turnos';

    document.title = name + ' · Turnos';

    var desc = document.querySelector('meta[name="description"]');

    if (desc) desc.setAttribute('content', 'Reservá tu turno en ' + name + (d && d.business && d.business.place ? ' (' + d.business.place + ')' : '') + '. Elegí día, horario y servicio online.');

  }

  function fail(msg) {
    document.title = 'Turnos';
    var lower = String(msg||'').toLowerCase();
    var friendly = msg;
    if (lower.includes('enlace inv') || lower.includes('no encontr')) friendly = 'Este enlace no es v?lido o cambi?. Pedile al estudio su nuevo link de turnos.';
    if (lower.includes('paus')) friendly = 'Este estudio paus? temporalmente las reservas online. Contactalo por WhatsApp o Instagram para agendar.';
    app.replaceChildren(h('section',{class:'card'}, h('h1',{},'Enlace no disponible'), h('p',{class:'muted'}, friendly)));
  }



  function loadManage() {

    if (!/^[0-9a-f-]{36}$/i.test(token)) return fail('Este enlace de gestión no es válido.');

    app.replaceChildren(h('p', { class: 'muted center' }, 'Cargando tu turno...'));

    api(CFG.FUNCTION_URL + '?action=manage&token=' + encodeURIComponent(token))

      .then(function (d) { M.data = d; renderManage(); })

      .catch(function (e) { fail(e.message || 'No se pudo cargar el turno.'); });

  }



  function loadDepositStatus() {

    if (!/^[0-9a-f-]{36}$/i.test(payToken)) return fail('Este enlace de pago no es válido.');

    app.replaceChildren(h('p', { class: 'muted center' }, 'Verificando el pago de la seña...'));

    api(CFG.FUNCTION_URL + '?action=deposit-status&token=' + encodeURIComponent(payToken))

      .then(function (d) { S.depositStatus = d; renderDepositStatus(); })

      .catch(function (e) { fail(e.message || 'No se pudo verificar el pago.'); });

  }



  function renderDepositStatus() {

    var d = S.depositStatus || {};

    var paid = d.status === 'pending' || d.status === 'accepted' || d.depositStatus === 'paid';

    var pending = d.status === 'pending_payment';

    var root = h('div', null,

      h('div', { class: 'brand' }, h('span', { class: 'brand-a' }, 'AESTHETIC'), h('span', { class: 'brand-b' }, 'STUDIO')),

      h('h1', null, paid ? 'Seña confirmada' : (pending ? 'Pago pendiente' : 'Pago no confirmado')),

      h('div', { class: 'card' },

        h('p', { class: 'muted' }, d.business ? ('Estudio: ' + d.business) : ''),

        h('p', { class: paid ? 'ok-msg' : 'muted' }, paid ? 'Tu pago de seña fue verificado automáticamente. La solicitud ya quedó enviada al estudio.' : (pending ? 'Todavía no vemos el pago aprobado. Si ya pagaste, esperá unos segundos y volvé a verificar.' : 'No se pudo confirmar la seña. Si pagaste, volvé a intentar la verificación.')),

        pending && d.checkoutUrl ? h('a', { class: 'btn', href: d.checkoutUrl, style: 'display:block;text-align:center;text-decoration:none;margin-top:10px' }, 'Ir a pagar la seña') : null,

        pending ? h('button', { class: 'btn ghost-btn', onclick: function(){ loadDepositStatus(); } }, 'Ya pagué, verificar ahora') : null

      )

    );

    app.replaceChildren(root);

  }



  function manageBooking(intent) {

    if (intent === 'reschedule' && !M.newSlot) return;

    M.busy = true; M.error = ''; M.waUrl = ''; renderManage();

    api(CFG.FUNCTION_URL, {

      method: 'POST', headers: { 'Content-Type': 'application/json' },

      body: JSON.stringify({ action: 'manage', token: token, intent: intent, slot_id: M.newSlot, reason: '' }),

    }).then(function (j) {

      M.busy = false; M.message = j.message || ''; M.done = intent === 'cancel' || intent === 'reschedule';

      if (intent === 'reschedule' && M.data && M.data.booking) {
        var startsAt = j.startsAt || M.data.booking.startsAt;
        M.data.booking.startsAt = startsAt;
        if (M.data.booking.contactType === 'whatsapp') M.waUrl = waUrl(M.data.booking.contactValue, rescheduleText(M.data.booking, startsAt));
      }

      renderManage();

      if (M.waUrl) window.open(M.waUrl, '_blank', 'noopener');

    }).catch(function (e) { M.busy = false; M.error = e.message || 'No se pudo completar.'; renderManage(); });

  }



  function renderManage() {

    if (!M.data) return;

    document.title = 'Gestionar turno - ' + M.data.booking.business;

    if (M.done) {

      var done = [h('h1', null, 'Listo'), h('p', { class: 'muted' }, M.message || 'Tu turno quedó actualizado.')];

      if (M.waUrl) done.push(h('a', { class: 'btn', href: M.waUrl, target: '_blank', rel: 'noopener' }, 'Confirmar por WhatsApp'));

      app.replaceChildren(h('div', { class: 'ok' }, done));

      return;

    }

    var b = M.data.booking;

    var root = h('div', null,

      h('div', { class: 'brand' }, h('span', { class: 'brand-a' }, 'AESTHETIC'), h('span', { class: 'brand-b' }, 'STUDIO')),

      h('h1', null, 'Gestioná tu turno'),

      h('div', { class: 'muted' }, b.business),

      h('div', { class: 'card' },

        h('h2', null, 'Turno actual'),

        h('p', null, fmt({ dateStyle: 'full', timeStyle: 'short' }).format(new Date(b.startsAt))),

        h('p', { class: 'muted' }, b.services.join(', ')),

        b.depositRequired && b.depositAmount != null ? h('p', { class: 'muted' }, 'Seña: ' + money(b.depositAmount) + (b.depositDetails ? ' - ' + b.depositDetails : '')) : null,

              h('p', { class: 'muted small' }, 'Podés cancelar hasta ' + b.cancellationHours + ' hs antes del turno. Reprogramaciones: ' + (b.rescheduleCount || 0) + '/' + (b.rescheduleLimit == null ? 1 : b.rescheduleLimit) + '.')

      ));

    var slots = h('div', { class: 'chips' });

    M.data.slots.forEach(function (s) {

      slots.appendChild(h('button', { class: 'slot' + (M.newSlot === s.id ? ' on' : ''), 'aria-pressed': M.newSlot === s.id ? 'true' : 'false', onclick: function () { M.newSlot = s.id; renderManage(); } }, timeStr(s.at) + ' hs'));

    });

      root.appendChild(h('div', { class: 'card' },
      h('h2', null, 'Reprogramar turno'),
      h('p', { class: 'muted small' }, 'Elegí un día y después un horario disponible.'),
      h('p', { class: 'muted small' }, 'Reprogramaciones usadas: ' + (b.rescheduleCount || 0) + '/' + (b.rescheduleLimit == null ? 1 : b.rescheduleLimit) + '.'),
      (b.rescheduleLimit != null && (b.rescheduleCount || 0) >= b.rescheduleLimit)
        ? h('div', { class: 'err' }, 'Ya alcanzaste el límite de reprogramaciones para este turno.')
        : (function () {
            var by = {}; M.data.slots.forEach(function (s) { (by[dayKey(s.at)] = by[dayKey(s.at)] || []).push(s); });
            var days = Object.keys(by).sort();
            if (!days.length) return h('p', { class: 'muted' }, 'No hay horarios disponibles por ahora.');
            if (!M.newDay || !by[M.newDay]) M.newDay = days[0];
            var dayChips = h('div', { class: 'chips' });
            days.forEach(function (k) {
              var label = fmt({ weekday: 'short', day: '2-digit', month: '2-digit' }).format(new Date(k + 'T12:00:00Z'));
              dayChips.appendChild(h('button', { class: 'slot' + (M.newDay === k ? ' on' : ''), 'aria-pressed': M.newDay === k ? 'true' : 'false', onclick: function () { M.newDay = k; M.newSlot = null; renderManage(); } }, label));
            });
            var timeChips = h('div', { class: 'chips' });
            (by[M.newDay] || []).forEach(function (s) {
              timeChips.appendChild(h('button', { class: 'slot' + (M.newSlot === s.id ? ' on' : ''), 'aria-pressed': M.newSlot === s.id ? 'true' : 'false', onclick: function () { M.newSlot = s.id; renderManage(); } }, timeStr(s.at) + ' hs'));
            });
            return h('div', null,
              h('p', { class: 'label' }, 'Fecha'),
              dayChips,
              h('p', { class: 'label', style: 'margin-top:12px' }, 'Horario'),
              timeChips
            );
          })(),
      (b.rescheduleLimit != null && (b.rescheduleCount || 0) >= b.rescheduleLimit) ? null : h('button', { class: 'btn', disabled: M.busy || !M.newSlot, onclick: function () { manageBooking('reschedule'); } }, M.busy ? 'Guardando...' : 'Confirmar nuevo horario')
    ));

    root.appendChild(h('button', { class: 'btn danger', disabled: M.busy, onclick: function () { manageBooking('cancel'); } }, 'Cancelar turno'));

    if (M.error) root.appendChild(h('div', { class: 'err', role: 'alert' }, M.error));

    app.replaceChildren(root);

  }



  function slotsByDay() { var m = {}; S.data.slots.forEach(function (s) { (m[dayKey(s.at)] = m[dayKey(s.at)] || []).push(s); }); return m; }



  function calendar() {

    var by = slotsByDay(), y = +S.ym.slice(0, 4), mo = +S.ym.slice(5, 7);

    var first = new Date(Date.UTC(y, mo - 1, 1)), lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, mo, 0)).getUTCDate();

    var title = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);

    var grid = h('div', { class: 'days' });

    ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach(function (d) { grid.appendChild(h('div', { class: 'dow' }, d)); });

    for (var i = 0; i < lead; i++) grid.appendChild(h('div'));

    for (var d = 1; d <= days; d++) {

      var key = S.ym + '-' + String(d).padStart(2, '0'), has = !!by[key];

      grid.appendChild(h('button', {

        class: 'day' + (S.day === key ? ' on' : ''),

        disabled: !has,

        'aria-pressed': S.day === key ? 'true' : 'false',

        'aria-label': d + ' de ' + title + (has ? '' : ' (sin turnos)'),

        onclick: (function (k) { return function () { S.day = k; S.slot = null; render(); }; })(key),

      }, d));

    }

    var shift = function (n) { return function () { var dt = new Date(Date.UTC(y, mo - 1 + n, 1)); S.ym = dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0'); S.day = null; S.slot = null; render(); }; };

    var box = h('div', null,

      h('div', { class: 'row' }, h('button', { class: 'nav', 'aria-label': 'Mes anterior', onclick: shift(-1) }, '<'), h('strong', null, title), h('button', { class: 'nav', 'aria-label': 'Mes siguiente', onclick: shift(1) }, '>')),

      h('div', { class: 'muted small' }, ' '), grid);

    if (S.day && by[S.day]) {

      var chips = h('div', { class: 'chips' });

      by[S.day].forEach(function (s) { chips.appendChild(h('button', { class: 'slot' + (S.slot === s.id ? ' on' : ''), 'aria-pressed': S.slot === s.id ? 'true' : 'false', 'aria-label': timeStr(s.at) + ' horas', onclick: function () { S.slot = s.id; render(); } }, timeStr(s.at) + ' hs')); });

      box.appendChild(chips);

    } else if (!S.data.slots.length) box.appendChild(h('p', { class: 'muted' }, 'No hay turnos disponibles por ahora.'));

    return box;

  }



  function services() {

    var box = h('div', { class: 'chips' });

    S.data.services.forEach(function (s) {

      box.appendChild(h('button', { class: 'chip' + (S.services[s.name] ? ' on' : ''), 'aria-pressed': S.services[s.name] ? 'true' : 'false', onclick: function () {

        // elegir el servicio NO elige ningún diseño del catálogo (puede no tener el color/diseño que quiere)

        if (S.services[s.name]) { delete S.services[s.name]; var it = S.data.catalog.filter(function (c) { return c.id === S.catalog; })[0]; if (it && it.service === s.name) S.catalog = null; }

        else S.services[s.name] = true;

        render();

      } }, s.name + ' · ' + money(s.price)));

    });

    return box;

  }



  function catalog() {

    var items = S.data.catalog.slice().sort(function (a, b) { return (S.services[b.service] ? 1 : 0) - (S.services[a.service] ? 1 : 0); });

    var grid = h('div', { class: 'grid' });

    items.forEach(function (c) {

      var media = c.type === 'video' ? h('video', { src: c.url, muted: '', playsinline: '', preload: 'metadata', controls: '' }) : h('img', { src: c.url, alt: c.title, loading: 'lazy' });

      grid.appendChild(h('div', { class: 'item' + (S.catalog === c.id ? ' on' : ''), role: 'button', tabindex: '0', 'aria-pressed': S.catalog === c.id ? 'true' : 'false', 'aria-label': 'Elegir diseño ' + c.title, onclick: function (e) {

        if (e.target.tagName === 'VIDEO') return;

        if (S.catalog === c.id) { S.catalog = null; }

        else { S.catalog = c.id; if (S.data.services.some(function (s) { return s.name === c.service; })) S.services[c.service] = true; } // elegir un diseño sí selecciona su servicio

        render();

      }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } } }, media, h('div', { class: 'meta' }, h('strong', null, c.title), h('div', { class: 'muted small' }, c.service + (c.price != null ? ' · ' + money(c.price) : '')))));

    });

    return grid;

  }



  function form() {

    var name = h('input', { id: 'f-name', maxlength: '60', autocomplete: 'name', placeholder: 'Tu nombre' });

    var contact = h('input', { id: 'f-contact', maxlength: '120', inputmode: S.ctype === 'email' ? 'email' : 'numeric', placeholder: S.ctype === 'email' ? 'tu@correo.com' : 'Código de área + número, sin 0 ni 15 (ej: 3815551234)' });

    var notes = h('textarea', { id: 'f-notes', maxlength: '300', placeholder: 'Colores, diseño, largo (opcional)' });

    var hp = h('input', { id: 'f-web', class: 'hp', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });

    var tsBox = h('div', { id: 'ts-box' });

    var needsDeposit = !!(S.data.policy && S.data.policy.depositRequired);

    var btn = h('button', { class: 'btn', disabled: S.busy, onclick: function () { submit(name.value, contact.value, notes.value, hp.value); } }, S.busy ? 'Enviando...' : 'Solicitar turno');

    var wrap = h('div', { class: 'card' },

      h('label', { for: 'f-name' }, 'Nombre'), name,

      h('label', null, '¿Dónde querés recibir la confirmación?'),

      h('div', { class: 'chips' },

        h('button', { class: 'chip' + (S.ctype === 'whatsapp' ? ' on' : ''), 'aria-pressed': S.ctype === 'whatsapp' ? 'true' : 'false', onclick: function () { S.ctype = 'whatsapp'; render(); } }, 'WhatsApp'),

        h('button', { class: 'chip' + (S.ctype === 'email' ? ' on' : ''), 'aria-pressed': S.ctype === 'email' ? 'true' : 'false', onclick: function () { S.ctype = 'email'; render(); } }, 'Mail')),

      h('label', { for: 'f-contact' }, S.ctype === 'email' ? 'Mail' : 'Celular de WhatsApp'), contact,

      h('label', { for: 'f-notes' }, 'Comentarios'), notes);

    if (needsDeposit) {

      var provider = S.data.policy.depositProvider || 'manual';

      var auto = provider === 'mercadopago';


      if (auto) {

        wrap.appendChild(h('div', { class: 'deposit-box' },

          h('p', { class: 'muted' }, 'Seña: ' + (S.data.policy.depositAmount != null ? money(S.data.policy.depositAmount) : '') + ' (pago seguro con Mercado Pago).'),

          h('p', { class: 'muted small' }, 'Al solicitar el turno te vamos a llevar a pagar la seña. El turno solo queda solicitado cuando el pago se confirma automáticamente.'),

          S.data.policy.depositDetails ? h('p', { class: 'muted small' }, S.data.policy.depositDetails) : null

        ));

      } else {

        wrap.appendChild(h('div', { class: 'deposit-box' },

          h('p', { class: 'muted small' }, 'Este estudio cobra la seña de forma manual. Confirmá solo si ya pagaste.'),

          h('label', { class: 'check' },

            h('input', { type: 'checkbox', id: 'f-deposit', checked: S.depositPaid ? '' : null, onchange: function (e) { S.depositPaid = !!e.target.checked; S.error = ''; } }),

            h('span', null, 'Ya realice el pago de la seña' + (S.data.policy.depositAmount != null ? ' (' + money(S.data.policy.depositAmount) + ')' : '') + '.')),

          S.data.policy.depositDetails ? h('p', { class: 'muted small' }, S.data.policy.depositDetails) : null

        ));

      }

    }

    wrap.appendChild(hp);

    wrap.appendChild(tsBox);

    wrap.appendChild(btn);

    if (S.error) wrap.appendChild(h('div', { class: 'err', role: 'alert' }, S.error));

    return wrap;

  }



  function submit(name, contact, notes, hp) {

    var names = Object.keys(S.services);

    if (!S.slot) return err('Elegí un dia y horario.');

    if (!names.length) return err('Elegí al menos un servicio.');

    if (name.trim().length < 2) return err('Escribí tu nombre.');

    var pol = S.data.policy || {};

    var auto = !!(pol.depositRequired && pol.depositProvider === 'mercadopago');

    if (pol.depositRequired && !auto && !S.depositPaid) return err('Confirmá que ya realizaste el pago de la seña para solicitar el turno.');

    if (CFG.TURNSTILE_SITEKEY && S.data.captcha && !S.token) return err('Completá la verificación.');

    S.busy = true; S.error = ''; render();

    fetch(CFG.FUNCTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      e: slug, slot_id: S.slot, name: name, contact_type: S.ctype, contact: contact, services: names, catalog_id: S.catalog, notes: notes, website: hp, token: S.token, deposit_paid: !!S.depositPaid }) })
      .then(readJson)
      .then(function (j) {
        S.busy = false;

        if (j.pendingPayment && j.checkoutUrl) {

          S.pendingPayment = true; S.checkoutUrl = j.checkoutUrl; S.depositToken = j.depositToken || ''; S.manageUrl = j.manageUrl || '';

          render();

          window.location.href = j.checkoutUrl;

          return;

        }

        S.done = true; S.manageUrl = j.manageUrl || ''; render();

      })

      .catch(function (e) { S.busy = false; S.error = e.message || 'No se pudo enviar.'; S.token = ''; render(); });

  }

  function err(m) { S.error = m; render(); }



  function mountTurnstile() {

    if (!S.data || !S.data.captcha || !CFG.TURNSTILE_SITEKEY) return;

    var box = document.getElementById('ts-box');

    if (!box) return;

    var go = function () { window.turnstile.render(box, { sitekey: CFG.TURNSTILE_SITEKEY, callback: function (t) { S.token = t; } }); };

    if (window.turnstile) return go();

    if (!document.getElementById('ts-script')) {

      var s = document.createElement('script'); s.id = 'ts-script'; s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = go; document.head.appendChild(s);

    }

  }



  function render() {

    if (!S.data) return;

    if (S.pendingPayment) {

      var pay = h('div', { class: 'ok' },

        h('h1', null, 'Falta confirmar la seña'),

        h('p', { class: 'muted' }, 'Para que el turno quede solicitado tenés que pagar la seña. La confirmación es automática.'),

        h('div', { class: 'card' },

          h('a', { class: 'btn', href: S.checkoutUrl, style: 'display:block;text-align:center;text-decoration:none' }, 'Pagar seña ahora'),

          S.depositToken ? h('a', { class: 'manage-link', href: (location.origin + location.pathname + '?pago=1&token=' + encodeURIComponent(S.depositToken)), style: 'display:block;margin-top:12px' }, 'Ya pagué, verificar estado') : null

        )

      );

      app.replaceChildren(pay);

      return;

    }

    if (S.done) {

      var ok = h('div', { class: 'ok' },

        h('h1', null, 'Solicitud enviada'),

        h('p', { class: 'muted' }, S.data.business.name + ' va a revisar tu pedido y te confirma por ' + (S.ctype === 'email' ? 'mail' : 'WhatsApp') + '.'),

        S.manageUrl ? h('div', { class: 'card' }, h('h2', null, 'Gestioná tu turno'), h('p', { class: 'muted' }, 'Guardá este enlace: desde ahí podés reprogramar o cancelar sin llamar.'), h('a', { class: 'manage-link', href: S.manageUrl }, 'Abrir enlace de gestión')) : null);

      app.replaceChildren(ok);

      return;

    }

    var keep = { n: val('f-name'), c: val('f-contact'), t: val('f-notes') };

    var root = h('div', null,

      h('div', { class: 'brand' }, h('span', { class: 'brand-a' }, 'AESTHETIC'), h('span', { class: 'brand-b' }, 'STUDIO')),

      h('h1', null, S.data.business.name), h('div', { class: 'muted' }, S.data.business.place || ''));



    if (S.view === 'home') {

      root.appendChild(h('div', { class: 'card' },

        h('h2', null, '¿Qué querés hacer?'),

        h('p', { class: 'muted small' }, 'Elegí una opción para continuar.'),

        h('button', { class: 'btn', onclick: function () { S.view = 'booking'; render(); } }, 'Solicitar turno'),

        h('button', { class: 'btn ghost-btn', onclick: function () { S.view = 'catalog'; render(); } }, 'Ver catálogo')

      ));

      app.replaceChildren(root);

      return;

    }



    root.appendChild(h('div', { class: 'chips', style: 'margin:10px 0 6px' },

      h('button', { class: 'chip' + (S.view === 'booking' ? ' on' : ''), onclick: function () { S.view = 'booking'; render(); } }, 'Solicitar turno'),

      h('button', { class: 'chip' + (S.view === 'catalog' ? ' on' : ''), onclick: function () { S.view = 'catalog'; render(); } }, 'Ver catálogo')

    ));



    if (S.view === 'catalog') {

      root.appendChild(h('h2', null, 'Catálogo'));

      if (S.data.catalog.length) { root.appendChild(h('p', { class: 'muted small' }, 'Tocá un diseño si te gusta; también podés usarlo para pedir turno.')); root.appendChild(catalog()); }

      else root.appendChild(h('p', { class: 'muted' }, 'Todavía no hay trabajos publicados en el catálogo.'));

      root.appendChild(h('button', { class: 'btn', onclick: function () { S.view = 'booking'; render(); } }, 'Solicitar turno'));

      app.replaceChildren(root);

      return;

    }



    if (S.data.policy) root.appendChild(h('div', { class: 'card policy' },

      h('div', { class: 'row' }, h('span', null, 'Duración'), h('strong', null, S.data.policy.slotMinutes + ' min')),

      S.data.policy.depositRequired && S.data.policy.depositAmount != null ? h('div', { class: 'row' }, h('span', null, 'Seña'), h('strong', null, money(S.data.policy.depositAmount))) : null,

      S.data.policy.depositDetails ? h('p', { class: 'muted small' }, S.data.policy.depositDetails) : null,

              h('p', { class: 'muted small' }, 'Cancelación hasta ' + S.data.policy.cancellationHours + ' hs antes · recordatorio ' + S.data.policy.reminderHours + ' hs antes · reprogramaciones permitidas: ' + (S.data.policy.rescheduleLimit == null ? 1 : S.data.policy.rescheduleLimit) + '.')));

    root.appendChild(h('h2', null, '1. Elegí tu turno')); root.appendChild(calendar());

    if (S.slot) {

      root.appendChild(h('h2', null, '2. ¿Qué servicio querés?')); root.appendChild(services());

      if (S.data.catalog.length) { root.appendChild(h('h2', null, 'Trabajos realizados (opcional)')); root.appendChild(h('p', { class: 'muted small' }, 'Tocá un diseño si te gusta. Podés elegir el servicio sin elegir diseño.')); root.appendChild(catalog()); }

      root.appendChild(h('h2', null, '3. Tus datos')); root.appendChild(form());

    }

    app.replaceChildren(root);

    var n = document.getElementById('f-name'); if (n) { n.value = keep.n; document.getElementById('f-contact').value = keep.c; document.getElementById('f-notes').value = keep.t; }

    mountTurnstile();

  }



  function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }



  load();

})();



