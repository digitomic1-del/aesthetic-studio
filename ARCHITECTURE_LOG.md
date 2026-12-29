# ARCHITECTURE_LOG.md (Mapa Vivo)

Bitácora viva de arquitectura/decisiones. Leer al inicio de cada sesión y actualizar al cierre de tareas relevantes.

## [2026-12-29] - Hotfix Branding Aesthetic Studio + OAuth Web / Magic Links y Despliegues Multiplataforma
- **Causas raíz detectadas:**
  - Supabase Auth (`kptynmsmelbvonxavmau`) tenía `site_url = https://estudio-unas.pages.dev` y `uri_allow_list` sin `https://aesthetic-studio-pc.vercel.app` (solo `https://estudio-unas.pages.dev`, `estudiounas://auth-callback` y `https://vercel.app**`, patrón que no matchea subdominios). Al volver de Google, GoTrue caía al `site_url` (`estudio-unas.pages.dev`), cuyo proyecto Cloudflare Pages directo aún servía `web/` antiguo con `<h1>Estudio de Uñas</h1>` y `"administrar un estudio de uñas"`.
  - La PWA usaba `Linking.createURL('auth-callback')` (`estudiounas://...`) también en web y `WebBrowser.openAuthSessionAsync`, con `detectSessionInUrl: false` y `storage: EncryptedStorage` basado en `expo-secure-store` (cuyo módulo web es `export default {}`). Además `Alert.alert` en `react-native-web` es `static alert() {}` (no-op), ocultando todos los errores de login/paywall en web.
- **Config externa (Supabase Management API, aplicada y verificada):**
  - `auth.site_url = https://aesthetic-studio-pc.vercel.app`.
  - `auth.uri_allow_list` con `https://aesthetic-studio-pc.vercel.app`, `https://aesthetic-studio-pc.vercel.app/**`, `https://panel-five-ecru.vercel.app`, `https://panel-five-ecru.vercel.app/**`, `https://estudio-unas.pages.dev`, `https://estudio-unas.pages.dev/**`, `https://aestheticstudio.pages.dev`, `https://aestheticstudio.pages.dev/**`, `http://localhost:8081/**`, `http://localhost:3000/**`, `estudiounas://auth-callback`, `estudiounas://**`.
  - Verificación real: `GET /auth/v1/authorize?provider=google&redirect_to=...` devuelve 302 hacia `accounts.google.com` para web (`https://aesthetic-studio-pc.vercel.app`), nativo (`estudiounas://auth-callback`) y panel (`https://panel-five-ecru.vercel.app/auth/callback?next=/dashboard`).
- **Código y datos:**
  - `src/cloud.ts`: en web (`Platform.OS === 'web'`) usa `window.localStorage` directo, `detectSessionInUrl: true` y `flowType: 'implicit'` (procesa `#access_token=...` nativamente de auth-js); nativo conserva `EncryptedStorage` (AES-256 + Keystore/Keychain).
  - `src/auth.tsx`: `authRedirectUrl()` (`window.location.origin` en web, `Linking.createURL('auth-callback')` en nativo); `google()` en web navega en la misma pestaña (`window.location.assign(data.url)`), en nativo mantiene `WebBrowser.openAuthSessionAsync`; limpieza de URL (`cleanWebAuthCallbackUrl` con `history.replaceState` eliminando `#` y `code`/`error*` conservando otros query params) tras `getSession()` y en `SIGNED_IN`; aviso real de errores OAuth en URL; listener de deep links nativo (`RNLinking`) para Magic Links (`estudiounas://auth-callback#access_token=...`) con `setSession`/`exchangeCodeForSession`; `emailRedirectTo` en `signUp`; `notifyAuth` (`window.alert` en web) + banner inline `authError` en login para que ningún error quede invisible; subtítulo con descripción real completa de Aesthetic Studio.
  - Branding: `web/index.html` (meta description, OG y cuerpo con la descripción integral + link a la PWA), `scripts/pwa-postbuild.mjs` (manifest description + meta description en `dist/index.html`), `video-studio/src/render.mjs` y `video-studio/scripts/catalog.json` (CTA/menciones a `Aesthetic Studio`), `panel/src/app/login/page.tsx` (`emailRedirectTo` y lectura de `auth_error`) y `panel/src/app/auth/callback/route.ts` (propagación de errores y guarda anti open-redirect `//`).
  - `supabase/v2_11_branding_and_urls.sql` (idempotente, aplicado en remoto): `apps.sponsor_rubro` de `'Estudio de uñas'` a `'Estética y bienestar'` y corrección de mojibake en `apps.referral_share_text` y `apps.service_message_template`.
- **Pendiente externo conocido:** si se usa Google Cloud OAuth Client de tipo Web para el dominio nuevo, los Authorized JavaScript origins / redirect URIs de Google ya apuntan a `https://kptynmsmelbvonxavmau.supabase.co/auth/v1/callback` (Supabase maneja el callback de Google), por lo que no requiere cambio en Google Console mientras no cambie el proyecto Supabase. El proyecto Cloudflare Pages legado `estudio-unas` queda redesplegado con el mismo `web/` actualizado.

## [2026-12-29] - Hotfix Auth: "Database error saving new user" (Google OAuth y Email)
- **Causa raíz:** el trigger `trg_handle_new_app_membership` estaba colocado por error sobre `public.app_memberships` llamando a `handle_new_app_membership()`, que hace `INSERT ... ON CONFLICT (user_id) DO UPDATE` sobre la misma tabla. Al crear un usuario en `auth.users`, se producía recursión infinita (`54001 stack depth limit exceeded`) abortando el alta con `"Database error saving new user"`. Además, las guardias Zero-Trust (`guard_app_memberships_write`) bloqueaban el `INSERT` del trigger por `app.bypass_guards` inexistente.
- **Migraciones aplicadas en remoto (`kptynmsmelbvonxavmau`):**
  - `supabase/v2_9_fix_new_user_trigger.sql`: default en `profiles.slug`, `handle_new_user` con slug único (`base_slug || '-' || substr(id,1,6)`) y `on conflict (id) do update`, `handle_new_app_membership` (`pending_payment`, `source='auth_trigger'`, `on conflict (user_id) do nothing`) y `handle_new_panel_user` con `set_config('app.bypass_guards','true',true)`; `is_service_role_context()` conserva el chequeo de `request.jwt.claims` JSON (v2_5) + `app.bypass_guards` válido solo dentro de triggers (`pg_trigger_depth() > 0`); guardias `guard_app_memberships_write` / `guard_panel_profiles_access_fields` / `guard_app_devices_write` restauradas a su lógica Zero-Trust canónica (sin bypass por profundidad); eliminado `trg_handle_new_app_membership` y recreados únicamente los 3 triggers `AFTER INSERT` sobre `auth.users`.
  - `supabase/v2_10_fix_trigger_recursion.sql`: limpieza explícita idempotente del trigger erróneo y aseguramiento de los triggers en `auth.users`.
- **Verificación E2E transaccional (ROLLBACK, sin datos residuales):** probado alta de usuario Google (solo `full_name`) y Email (`business_name`) en `auth.users`: crean correctamente `profiles` (con `slug` único y `business_name`), `panel_profiles` y `app_memberships` en `pending_payment` (`plan_code='monthly'`, `source='auth_trigger'`), sin violar guardias ni recursión. `node scripts/verify-all.mjs` en verde. No requiere OTA ni deploy de panel (cambio solo en DB).

## [2026-12-28] - FASE 3: Operación Avanzada del Estudio, Portal de Reservas y Optimización
- **Migración SQL (`supabase/v2_3_fase3_operacion_estudio.sql`):**
  - Creadas tablas base idempotentes con `CREATE TABLE IF NOT EXISTS`: `studio_waitlist`, `client_tech_profiles`, `audit_logs`, `gift_cards`, `client_surveys`.
  - Ampliación segura mediante `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`: seña anticipada en `apps` y `appointment_requests`, roles de personal y PIN en `studio_staff`, vencimientos y stock mínimo en `supplies`, sesiones totales y usadas en `client_packages`, costos y duración estimada en `public_services`, borrado lógico `deleted_at` en turnos.
  - Restricción y trigger transaccional `check_appointment_overlap` para impedir superposición de turnos por profesional.
  - RPCs de negocio: `log_audit_action` (auditoría inmutable), `redeem_gift_card` (canje de tarjetas de regalo).
  - Políticas RLS robustas y publicación en `supabase_realtime`.
- **Verificación Técnica:**
  - `npx tsc --noEmit` y `npm run build` en app y panel completados exitosamente con **0 errores**.
  - Respaldo TUC sincronizado mediante `scripts/sync-tuc.ps1`.


## Estado actual (2026-04-06) - auditoría/coherencia monetización

### 1) Autenticación y Google OAuth (app)
- **Cliente Supabase:** `src/cloud.ts` (`flowType: 'implicit'`; en web `window.localStorage` + `detectSessionInUrl: true`, en nativo `EncryptedStorage` AES-256 sobre AsyncStorage + SecureStore).
- **Email/password:** `src/auth.tsx` (`signIn`, `signUp` con `emailRedirectTo` = origin web / `estudiounas://auth-callback` nativo) crea usuario en Supabase Auth y completa perfil en `profiles`.
- **Google OAuth:** `src/auth.tsx` `google()` usa `redirectTo = window.location.origin` en web (navegación misma pestaña, retorno `#access_token` procesado por `detectSessionInUrl` + limpieza con `history.replaceState`) y `Linking.createURL('auth-callback')` + `WebBrowser.openAuthSessionAsync` en nativo. Parseo robusto de callback (`code` y/o tokens en query/hash), `exchangeCodeForSession` o `setSession`.
- **Deep link scheme:** `app.base.json` (`scheme: estudiounas`), redirect esperado `estudiounas://auth-callback`.
- **Bootstrap perfil Google:** `ensureProfile()` crea `profiles` si falta (slug único, defaults).

### 2) Membresías, Paywall y Planes (fuente de verdad)
- **Planes (SSOT de precio/duración/capacidades):** tabla `app_plans` (campos usados: `code,name,price,currency,max_devices,online_booking_enabled,features,is_active,sort_order,duration_days`).
- **Configuración global trial (SSOT):** `apps.free_trial_enabled` + `apps.free_trial_days` (fallback compat: `panel_membership_config.trial_days` en backend donde aplique). UI AppCommand: `panel/src/app/dashboard/planes/page.tsx` + acción `saveTrialConfigAction`.
- **Paywall app:** `src/auth.tsx` (`BlockedAccess`) carga planes activos (`src/membership.ts#fetchActivePlans`), obliga a seleccionar plan y llama checkout one-time/recurring por `plan_code`.
- **Acceso app:** `panel/src/app/api/app/access/route.ts` valida `app_memberships` (expiración/estado) y crea fila faltante aplicando trial global solo si corresponde; devuelve campos de membresía/plan.
- **Regla admin “Activar (0 días)”:** `panel/src/lib/app-membership-admin.ts` mapea activación manual a `pending_payment` con expiraciones/trial en `null` y `auto_renews=false` (sin acceso hasta pago confirmado). Reset días y extensión manual también sincronizan `panel_profiles`.

### 3) Cobros Mercado Pago (one-time + recurring) + webhook
- **Checkout app:** `panel/src/app/api/app/checkout/route.ts` (autenticado). Resuelve plan por `plan_code` en `app_plans`, valida monto>0/moneda/flags MP habilitados/`MP_ACCESS_TOKEN`, crea:
  - one-time: `POST /checkout/preferences` (`auto_return approved`, `notification_url` webhook, metadata+`external_reference`).
  - recurring: `POST /preapproval` (auto_recurring monthly, `external_reference`, `status pending`).
  Registra/upserta intención en `app_memberships` (compat con schema viejo por fallback) y **no degrada** una membresía activa al iniciar upgrade.
- **Webhook MP:** `panel/src/app/api/mp/webhook/route.ts` consulta pago/preapproval en MP, resuelve `plan_code/user_id` desde `external_reference`/metadata, valida aprobados/autorizados, upserta `app_memberships` a `active` con `expires_at = base_vigente + duration_days` (extiende upgrades/renovaciones), sincroniza `panel_profiles`/`panel_payment_logs`. También mantiene flujo de depósitos (`deposit:*`).
- **App abre checkout:** `src/membership.ts#createMembershipCheckout()` llama `${PANEL_URL}/api/app/checkout`, muestra errores reales de API/red y abre `init_point` con `Linking.openURL`.

### 4) Esquema real / compatibilidad SQL
- **Base membresías:** `supabase/app_memberships.sql` (crea `app_memberships` + trigger auth->pending_payment + RLS básica). No incluye todas las columnas plan-aware nuevas.
- **Expansión:** `supabase/v1_4_expansion.sql` agrega config global en `apps` (incluye `free_trial_*`, sponsor/referral/device caps) y `app_plans`/RPCs auxiliares.
- **Compat plan-aware (pendiente aplicar en entorno real si faltan columnas):** `supabase/v1_8_plan_checkout_compat.sql` (idempotente) agrega `app_plans.duration_days` y columnas plan-aware en `app_memberships` (`plan_code/plan_id/plan_name/billing_type/trial_ends_at/auto_renews/next_billing_at/discount_percent/max_devices`), backfill e índices; mantiene trigger auth sin regalar trial por defecto.

### 5) Módulos eliminados / limpieza aplicada
- Eliminado módulo **Integraciones** del panel (nav, página, APIs, allowlist middleware).
- Eliminado campo global suelto de “precio mensual” en membresías del panel (`panel/src/app/dashboard/memberships/page.tsx`, `panel/src/lib/membership-actions.ts`, `panel/src/lib/membership-types.ts`).
- Textos hardcodeados de “7 días gratis” removidos/corregidos en panel (paywall/layout/terms/assistant placeholder/billing trial display).

### 6) Config/URLs externas (verificar en entorno real)
- `PANEL_URL` app: `src/config.ts` = `https://panel-five-ecru.vercel.app`
- `SITE_URL` panel fallback: `https://aestheticstudio.pages.dev` (ideal configurar `NEXT_PUBLIC_APP_URL` al dominio real público del panel para back_urls/webhook consistentes).
- MP: `MP_ACCESS_TOKEN` (obligatorio), `MP_WEBHOOK_SECRET` (recomendado). Webhook MP debe apuntar a `/api/mp/webhook`.
- Supabase Auth Redirect URLs deben incluir `estudiounas://auth-callback` (y variantes necesarias de Google OAuth/deep link).

### 7) Riesgos / pendientes conocidos
- Ejecutar `supabase/v1_8_plan_checkout_compat.sql` en Supabase real antes de depender de columnas plan-aware en producción.
- Validar E2E real con credenciales MP y OAuth Google configuradas (no verificable desde código solamente).
- Existen warnings/lints históricos no bloqueantes en panel/app (BOM/unused vars/hooks deps en archivos no tocados por esta misión).

## 2026-04-06 - Cierre técnico: defaults trial + coherencia copy
- Se agregó `supabase/v1_9_trial_default_zero.sql` para forzar defaults `0` en `apps.free_trial_days` y `panel_membership_config.trial_days` (sin tocar valores ya configurados), normalizar null/negativos y hacer `handle_new_panel_user()` seguro con `coalesce(...,0)` y trial solo si `> 0`.
- Se removieron defaults ocultos de `7` días en `panel/src/lib/auth-profile.ts` y `panel/src/app/dashboard/planes/page.tsx` (fallback visual/config pasa a `0`; bootstrap panel solo crea trial cuando `trial_days>0`).
- `web/app.js` ya no muestra “Probá 14 días gratis”: el hero usa `Prueba gratis configurable` y solo muestra “X días gratis” cuando `trialDays>0`.
- No se modificó lógica de cobro MP ni acceso; cambios de bajo riesgo (SQL idempotente + defaults/copy).

## 2026-04-09 - Cierre técnico + criterio global de producto (release gate)
- Se consolidó criterio global permanente para futuras sesiones (regla obligatoria): toda feature nueva debe funcionar de punta a punta en **celular + PC + web admin + backend/Supabase + webhooks + permisos/RLS + sync/realtime + estados vacíos/errores + typecheck/lint/build** antes de considerarse terminada.
- **SSOT reforzado**: `app_plans` es única fuente de verdad de precio/moneda/duración/beneficios/capacidades; `apps` + `panel_membership_config` son única fuente de verdad de trial global/flags comerciales. Prohibido hardcodear precios/días o crear campos paralelos.
- **Cobro MP (sin cambios de lógica de negocio en este cierre)**: checkout app (`panel/src/app/api/app/checkout/route.ts`) toma plan por `plan_code`, valida monto>0/flags/credencial, crea preference/preapproval real y no degrada membresía activa al iniciar upgrade. Webhook (`panel/src/app/api/mp/webhook/route.ts`) valida estado aprobado/autorizado, resuelve `user_id/plan_code` por metadata/external_reference, acredita acceso por `duration_days` del plan (extiende desde vencimiento vigente) y sincroniza `app_memberships` + `panel_profiles` + `panel_payment_logs`; mantiene depósitos.
- **Compat SQL**: `supabase/v1_8_plan_checkout_compat.sql` (plan-aware/billing/trial compat) y `supabase/v1_9_trial_default_zero.sql` (defaults trial en 0, sin regalar días) deben estar aplicadas en entorno real antes de dar por cerrado cobro plan-aware en producción.
- **Release gate operativo**: no declarar “listo” sin smoke test E2E de alta/login, trial/paywall, pago aprobado->desbloqueo por webhook, refresh/realtime y regresión de funciones existentes.

## 2026-04-09 (sesión actual) - Historial de actividad de membresías + video-studio HD
- **Nuevo (DB/panel):** `supabase/v2_0_membership_activity_log.sql` crea `public.app_membership_events` (idempotente, RLS select para roles admin/developer/owner, índices por fecha/user/email/tipo/source). Registrar eventos: altas/signup, trial iniciado, activaciones/reset/extensión/suspensión/override admin, checkout creado, pagos MP aprobado/rechazado/pendiente, cambios de plan y expiración detectada en access.
- **Wiring:** `panel/src/lib/membership-events.ts` (insert best-effort + dedupe por `metadata.dedupe_key` para retries webhook). Integrado en `panel/src/app/api/mp/webhook/route.ts` (approved/rejected/pending/plan_changed), `panel/src/app/api/app/access/route.ts` (signup/trial_started/access_expired), `panel/src/app/api/app/checkout/route.ts` (checkout_created), `panel/src/lib/v14-actions.ts`, `panel/src/lib/app-membership-admin.ts`, `panel/src/lib/membership-actions.ts` (acciones admin).
- **UI AppCommand Center:** `panel/src/app/dashboard/memberships/page.tsx` agrega bloque "Historial de Actividad de Membresías" (filtros por texto/tipo/fuente, últimos 200) sobre la tabla de pagos; tolera tabla faltante sin romper pantalla.
- **Calidad:** `npm run typecheck` y `npm run lint` panel OK tras cambios (warnings históricos). Build panel: ejecutar `npm run build` en `panel/` para cierre final (build previo quedó en timeout de herramienta en sesiones anteriores; validar BUILD_ID).
- **Video studio (aislado):** `video-studio/` con Playwright (captura viva 1080x1920, deviceScaleFactor 2, cursor animado) + FFmpeg (CRF 18, 60fps, textos/CTA) + `scripts/catalog.json` (100 flujos distintos) + render por lotes `--from/--to/--all`. Pilotos: `video-studio/output/video_001.mp4`, `video_002.mp4`, `video_003.mp4` (verificar ffprobe).
- **Pendientes reales:** aplicar `supabase/v2_0_membership_activity_log.sql` en Supabase productivo; configurar credenciales/URLs MP y OAuth; smoke E2E real.

## 2026-12-27 - FASE 1: blindaje SaaS (zero-trust, idempotencia MP, cupones, dispositivos/OTA, salud)
- **Migración idempotente:** `supabase/v2_1_fase1_blindaje_saas.sql` (pendiente ejecutar en Supabase productivo; `begin`/`commit`, `notify pgrst, 'reload schema'`). No borra datos ni rompe RLS previa.
  - **Anti-mutación / zero-trust:** revoke `insert,update,delete` sobre `app_memberships` y `app_devices` a `authenticated`; triggers `guard_app_memberships_write`, `guard_panel_profiles_access_fields`, `guard_app_devices_write` (solo `service_role`/admin); `app_releases_write` restringido a `public.is_panel_developer()`.
  - **Columnas/funciones nuevas:** `app_memberships.last_verified_at/last_verified_device_id/verified_app_version/coupon_code/coupon_discount`; `app_security_config.mandatory_min_version/mandatory_update_url/mandatory_update_message/offline_grace_hours(72)/rate_limit_access_per_min(60)/rate_limit_checkout_per_min(10)/webhook_retry_max(5)`; `app_plans.billing_period/is_featured/badge` (backfill por `duration_days`); `app_releases.is_mandatory/min_supported_version/force_update`; `app_devices.session_token_hash/blocked_reason/first_seen_at/disabled`.
  - **Tablas nuevas:** `app_rate_limits`, `mp_webhook_events`, `mp_webhook_failures`, `app_coupons`, `app_checkout_attempts`, `app_system_health`.
  - **RPCs:** `consume_app_rate_limit`, `claim_mp_webhook_event`, `complete_mp_webhook_event`, `record_mp_webhook_failure`, `resolve_mp_webhook_failure`, `validate_app_coupon`, `redeem_app_coupon`, `expire_abandoned_checkouts`, `get_fase1_health`, `get_fase1_commercial_stats`, `register_app_device` (firma 6 args con `p_user_id` opcional solo para `service_role`; control real de `max_devices` y `status/expiry`). Realtime publication best-effort ampliada.
- **Backend panel:**
  - `panel/src/lib/security.ts`: `rateLimitDistributed` vía RPC con fallback in-memory; `getAppSecurityConfig` lee OTA/offline/límites.
  - `panel/src/lib/mp-webhook.ts`: procesador compartido con idempotencia (`mp:${payment|preapproval}:${mpId}:${rawStatus}`), HMAC timing-safe, lifecycle `paused/cancelled/rejected`, encolado de fallos `record_mp_webhook_failure`, cupones + `bonus_days`, eventos dedupe, compat con esquema legacy. `panel/src/app/api/mp/webhook/route.ts` es wrapper delgado; `panel/src/app/api/mp/webhook/reprocess/route.ts` reprocesa fallos (developer).
  - `panel/src/app/api/app/access/route.ts`: rate-limit distribuido por usuario (`429` + `rate_limited`), gate OTA `update_required` HTTP `426`, `register_app_device` con `p_user_id`, `device_limit_reached`, `last_verified_at`, retorna `offline_grace_hours`/`max_devices`/`device_count`/`update_url`.
  - `panel/src/app/api/app/checkout/route.ts`: rate-limit distribuido, valida `coupon_code`, calcula `finalAmount`, metadata plan-aware/cupón/período, `app_checkout_attempts`, `notification_url` en recurring.
  - `panel/src/app/api/app-releases/upload/route.ts`: `is_mandatory` sincroniza `app_security_config.mandatory_min_version` y `mandatory_update_url`; `panel/src/lib/security-actions.ts` administra OTA/offline/límites; `panel/src/lib/coupon-actions.ts` y `panel/src/lib/v14-actions.ts` persisten cupones y `billing_period/badge/is_featured`.
- **App:**
  - `src/accessCache.ts`: snapshot AsyncStorage fail-closed (`@estudio_access_snapshot:${userId}`), `evaluateOfflineAccess` exige `last_verified_at` + `offline_grace_hours` + `subscription_end > now` y ausencia de bloqueo duro; `clearAccessSnapshot` en logout/bloqueo.
  - `src/device.ts`: `resolveDeviceId()` (Android ID o UUID persistido `@estudio_device_id`).
  - `src/access.ts`: `checkAppAccess(userId?)`, `device_kind`/`platform`, refresh 401, fallback offline solo en red/429/5xx, nunca fail-open.
  - `src/auth.tsx`: `loadAccess(uid)` en bootstrap, cambio realtime de `app_memberships` y `AppState` active; `BlockedAccess` con `update_required` + link `update_url`, límite de dispositivos, cupón y etiqueta de período; `src/membership.ts` con `duration_days/billing_period/planPeriodLabel/coupon_code`; `src/updates.tsx` overlay OTA obligatoria (`mandatory`).
- **UI AppCommand Center:** `dashboard/security` (OTA mandatory, offline, rate-limits, salud), `dashboard/planes` (multi-período, badge, destacado), `dashboard/monetization` (salud/funnel, cupones CRUD, expirar carritos, cola `mp_webhook_failures` + reproceso), `dashboard/releases` (badge "Obligatoria").
- **Verificación:** `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform android` OK; panel `npm run -s typecheck`, `npm run -s lint`, `npm run build` OK (warnings históricos no bloqueantes). Instalado `expo-speech-recognition` para resolver plugin de `app.base.json`.
- **Config/riesgos pendientes:** aplicar `supabase/v2_1_fase1_blindaje_saas.sql` en Supabase real (y verificar grants/`is_service_role_context`); configurar credenciales/URLs MP y OAuth; smoke E2E real de pago->webhook->desbloqueo->realtime/offline.
- **Respaldo:** `scripts/sync-tuc.ps1` ejecutado OK (`D:\RESPALDO_DEV_MIGRACION`, `.tuc-sync.log` 2026-12-27 22:51:31).

## 2026-12-28 - Fix reset de días + ortografía/UTF-8 Fases 1-3
- **Bug reset “Reiniciar días”:** `panel_profiles_access_status_check` solo permitía `trial/active_paid/free_override/disabled`; el reset intentaba escribir `pending_payment` y la actualización fallaba en silencio (error no verificado). Además existían dos copias divergentes de `resetMembershipDaysAction`. El reset se centralizó y se hizo atómico por usuario.
- **Migración aplicada en Supabase productivo (`kptynmsmelbvonxavmau`):** `supabase/v2_4_fix_reset_membership_days.sql` amplía el CHECK de `panel_profiles.access_status` para incluir `pending_payment/expired` y crea `public.admin_reset_membership_days(p_user_id uuid)` `SECURITY DEFINER`, con `WHERE user_id = p_user_id`, verificación de `row_count = 1`, actualización conjunta de `app_memberships` + `panel_profiles` y ejecución restringida a `service_role`/developer. Devuelve `{ ok, membership_id, profile_updated }`.
- **Panel:** `panel/src/lib/app-membership-admin.ts` conserva la única `resetMembershipDaysAction` (eliminada de `v14-actions.ts`); valida UUID, ownership del developer, llama a la RPC, registra `admin_audit_logs` y `app_membership_events` (`admin_reset_days`). `CommandCenter.tsx` y `ResetMembershipDaysButton.tsx` usan la misma acción. `auth-profile.ts` contempla `pending_payment/expired` como sin acceso.
- **Ortografía/encoding:** reparado mojibake cp1252/UTF-8 en `CommandCenter.tsx` y `src/auth.tsx`; eliminado BOM en 19 archivos; corregidas tildes/ñ/`¿¡`/`&amp;` y copy en memberships, SponsorEditor, feedback, requests, Booking, Settings, Clients, pcCommands, `fase2.ts`, assistant, errores de booking y `booking-notify`.
- **Verificación:** panel `typecheck`, `lint` y `build` OK (warnings históricos); app `npx tsc --noEmit` y `npx expo lint` OK. Prueba SQL transaccional contra productivo: reset de `digitomic1@gmail.com` deja solo esa membresía/perfil en `pending_payment` y `cristianvillagra643@gmail.com` sigue `active`; `rollback` confirmado, datos reales intactos. Deploy production panel `dpl_9sVF241GjPzSoCMFcarpmjxdo2JZ` → `https://panel-five-ecru.vercel.app`.
- **Nota:** no se encontró ningún `UPDATE` masivo en código/SQL/triggers; los `updated_at` reales de ambos usuarios no cambiaron el 28/12. El blindaje por RPC garantiza que una sola membresía pueda modificarse por llamada.
