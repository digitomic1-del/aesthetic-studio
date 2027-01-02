# TODO - FASE 12 Correcci?n OAuth MP + Portal Turnos + Auditor?a URLs

## [x] 12.1 Causa ra?z y correcci?n OAuth Mercado Pago estudio
- [x] Enlace p?blico de turnos migrado de pages.dev a `https://panel-five-ecru.vercel.app/reservar/[slug]` (`src/config.ts`, `src/screens/Booking.tsx`).
- [x] Edge `public-booking` (mp-connect/mp-callback/mp-disconnect): state incluye owner+nonce+platform+origin; callback valida state, intercambia token, guarda con `upsert` (evita fila ausente), y redirige 302 a panel/PWA (sin HTML en `*.supabase.co`).
- [x] Retorno p?blico `panel/src/app/mp-retorno` (UI Aesthetic Studio) con deep link `estudiounas://mp-connected` y botones App/Web.
- [x] App refresca estado MP al volver (deep link, query `?mp_connect`, focus/AppState).

## [x] 12.2 Portal p?blico de turnos
- [x] QR/link siempre usa panel Vercel `/reservar/[slug]`.
- [x] `/api/booking/profile` devuelve `reservas_pausadas` cuando booking desactivado; portal muestra mensajes claros (inv?lido/cambiado/pausado).
- [x] Compatibilidad legado `?e=` v?a redirect en `panel/src/app/reservar/page.tsx` y redirecci?n en `web/app.js`.

## [x] 12.3 Auditor?a global URLs/callbacks
- [x] Sin `pages.dev` en runtime app/panel/supabase; limpiadas refs residuales (`web/version.json`, assets brag-video).
- [x] Middleware permite rutas p?blicas necesarias (`/mp-retorno`, `/reservar`, booking APIs).

## [x] 12.4 Verificaci?n y despliegue unificado
- [x] `npm run verify:all` en verde.
- [x] Commit/push + deploy edge/public-booking + panel Vercel + PWA + OTA Android + sync TUC.

﻿# TODO Fase 12

- [x] Diagnóstico MP OAuth + booking links
- [ ] Fix MP OAuth: edge function 302 a panel/web + persistencia robusta + platform en state
- [ ] Panel: /api/mp/oauth/callback + /mp-retorno (publicPath) + UI Aesthetic Studio
- [ ] App: Booking.tsx conecta MP con platform/origin; refresh estado MP al volver (web+native)
- [ ] Booking links: SITE_URL -> panel /reservar/[slug], QR/link unificados, sin pages.dev
- [ ] Portal /reservar: soporte legacy ?e= + mensajes claros (pausado/link cambiado)
- [ ] Auditoría global URLs/redirecciones (pages.dev/supabase html/localhost/http)
- [ ] verify:all verde + deploy unificado (edge/panel/pwa/ota/tuc)
