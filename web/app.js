(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var TZ = 'America/Argentina/Buenos_Aires';
  var app = document.getElementById('app');
  var slug = (new URLSearchParams(location.search).get('e') || '').toLowerCase();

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

  var S = { data: null, ym: null, day: null, slot: null, services: {}, catalog: null, ctype: 'whatsapp', error: '', busy: false, done: false, token: '' };

  function load() {
    if (!/^[a-z0-9]{10,32}$/.test(slug)) return fail('Este enlace no es válido.');
    fetch(CFG.FUNCTION_URL + '?e=' + encodeURIComponent(slug))
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Error'); return j; }); })
      .then(function (d) {
        S.data = d;
        var first = d.slots[0] ? dayKey(d.slots[0].at) : dayKey(new Date().toISOString());
        S.ym = first.slice(0, 7);
        render();
      })
      .catch(function (e) { fail(e.message || 'No se pudo cargar.'); });
  }
  function fail(msg) { app.replaceChildren(h('p', { class: 'muted center' }, msg)); }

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
      grid.appendChild(h('button', { class: 'day' + (S.day === key ? ' on' : ''), disabled: !has, onclick: (function (k) { return function () { S.day = k; S.slot = null; render(); }; })(key) }, d));
    }
    var shift = function (n) { return function () { var dt = new Date(Date.UTC(y, mo - 1 + n, 1)); S.ym = dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0'); S.day = null; S.slot = null; render(); }; };
    var box = h('div', null,
      h('div', { class: 'row', }, h('button', { class: 'nav', 'aria-label': 'Mes anterior', onclick: shift(-1) }, '‹'), h('strong', null, title), h('button', { class: 'nav', 'aria-label': 'Mes siguiente', onclick: shift(1) }, '›')),
      h('div', { class: 'muted small' }, ' '), grid);
    if (S.day && by[S.day]) {
      var chips = h('div', { class: 'chips' });
      by[S.day].forEach(function (s) { chips.appendChild(h('button', { class: 'slot' + (S.slot === s.id ? ' on' : ''), onclick: function () { S.slot = s.id; render(); } }, timeStr(s.at) + ' hs')); });
      box.appendChild(chips);
    } else if (!S.data.slots.length) box.appendChild(h('p', { class: 'muted' }, 'No hay turnos disponibles por ahora.'));
    return box;
  }

  function services() {
    var box = h('div', { class: 'chips' });
    S.data.services.forEach(function (s) {
      box.appendChild(h('button', { class: 'chip' + (S.services[s.name] ? ' on' : ''), onclick: function () {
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
      grid.appendChild(h('div', { class: 'item' + (S.catalog === c.id ? ' on' : ''), role: 'button', tabindex: '0', onclick: function (e) {
        if (e.target.tagName === 'VIDEO') return;
        if (S.catalog === c.id) { S.catalog = null; }
        else { S.catalog = c.id; if (S.data.services.some(function (s) { return s.name === c.service; })) S.services[c.service] = true; } // elegir un diseño sí selecciona su servicio
        render();
      } }, media, h('div', { class: 'meta' }, h('strong', null, c.title), h('div', { class: 'muted small' }, c.service + (c.price != null ? ' · ' + money(c.price) : '')))));
    });
    return grid;
  }

  function form() {
    var name = h('input', { id: 'f-name', maxlength: '60', autocomplete: 'name', placeholder: 'Tu nombre' });
    var contact = h('input', { id: 'f-contact', maxlength: '120', inputmode: S.ctype === 'email' ? 'email' : 'numeric', placeholder: S.ctype === 'email' ? 'tu@correo.com' : 'Código de área + número, sin 0 ni 15 (ej: 3815551234)' });
    var notes = h('textarea', { id: 'f-notes', maxlength: '300', placeholder: 'Colores, diseño, largo… (opcional)' });
    var hp = h('input', { id: 'f-web', class: 'hp', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    var tsBox = h('div', { id: 'ts-box' });
    var btn = h('button', { class: 'btn', disabled: S.busy, onclick: function () { submit(name.value, contact.value, notes.value, hp.value); } }, S.busy ? 'Enviando…' : 'Solicitar turno');
    var wrap = h('div', { class: 'card' },
      h('label', { for: 'f-name' }, 'Nombre'), name,
      h('label', null, '¿Dónde querés recibir la confirmación?'),
      h('div', { class: 'chips' },
        h('button', { class: 'chip' + (S.ctype === 'whatsapp' ? ' on' : ''), onclick: function () { S.ctype = 'whatsapp'; render(); } }, 'WhatsApp'),
        h('button', { class: 'chip' + (S.ctype === 'email' ? ' on' : ''), onclick: function () { S.ctype = 'email'; render(); } }, 'Mail')),
      h('label', { for: 'f-contact' }, S.ctype === 'email' ? 'Mail' : 'Celular de WhatsApp'), contact,
      h('label', { for: 'f-notes' }, 'Comentarios'), notes, hp, tsBox, btn,
      S.error ? h('div', { class: 'err', role: 'alert' }, S.error) : null);
    return wrap;
  }

  function submit(name, contact, notes, hp) {
    var names = Object.keys(S.services);
    if (!S.slot) return err('Elegí un día y horario.');
    if (!names.length) return err('Elegí al menos un servicio.');
    if (name.trim().length < 2) return err('Escribí tu nombre.');
    if (CFG.TURNSTILE_SITEKEY && !S.token) return err('Completá la verificación.');
    S.busy = true; S.error = ''; render();
    fetch(CFG.FUNCTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      e: slug, slot_id: S.slot, name: name, contact_type: S.ctype, contact: contact, services: names, catalog_id: S.catalog, notes: notes, website: hp, token: S.token }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Error'); return j; }); })
      .then(function () { S.done = true; S.busy = false; render(); })
      .catch(function (e) { S.busy = false; S.error = e.message || 'No se pudo enviar.'; S.token = ''; render(); });
  }
  function err(m) { S.error = m; render(); }

  function mountTurnstile() {
    if (!CFG.TURNSTILE_SITEKEY) return;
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
    if (S.done) { app.replaceChildren(h('div', { class: 'ok' }, h('h1', null, '¡Solicitud enviada! 💅'), h('p', { class: 'muted' }, S.data.business.name + ' va a revisar tu pedido y te confirma por ' + (S.ctype === 'email' ? 'mail' : 'WhatsApp') + '.'))); return; }
    var keep = { n: val('f-name'), c: val('f-contact'), t: val('f-notes') };
    var root = h('div', null,
      h('h1', null, S.data.business.name), h('div', { class: 'muted' }, S.data.business.place || ''),
      h('h2', null, '1. Elegí tu turno'), calendar());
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
