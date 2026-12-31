# TODO (misión integral)
- [x] Inspección inicial + reglas previas leídas
- [x] T1: Actualizar AGENTS.md con estándar de calidad visual/multimedia
- [x] T2: Auditar registro actividad membresías (tabla/UI/acciones/webhook/access)
- [x] T2: Implementar/completar app_membership_events + wiring + UI + SQL idempotente
- [x] T2: typecheck/lint/build panel OK
- [x] T3: Crear video-studio/ (playwright + ffmpeg pipeline + catalogo 100)
- [x] T3: Renderizar 3 pilotos y verificar ffprobe
- [x] Cierre: actualizar ARCHITECTURE_LOG.md + resumen/entregables

# FASE 2: Motor de Crecimiento, Sponsors Segmentados y Retención Automática
- [x] F2-A: Auditar estado actual (app, panel, SQL, SSOT) y mapear puntos de integración
- [x] F2-B: Implementar `supabase/v2_2_fase2_crecimiento_retencion.sql` idempotente
- [x] F2-C: Cablear backend panel (access/límites, checkout/referidos, webhook/recompensa, config, endpoints retención)
- [x] F2-D: Cablear app (gating + modal upgrade, sponsors/proveedores, referidos, alertas vencimiento, clientas 18-21d, onboarding 3 pasos)
- [x] F2-E: Cablear UI AppCommand Center (Planes, sponsors segmentados, días referido, métricas)
- [x] F2-F: Verificar typecheck/lint/build App + Panel, actualizar ARCHITECTURE_LOG.md y ejecutar `scripts/sync-tuc.ps1`

# FIX 2026-12-28: Reinicio de días + ortografía/UTF-8
- [x] Auditar handlers reset y datos/SQL/RLS/triggers remotos
- [x] Crear y aplicar `supabase/v2_4_fix_reset_membership_days.sql` (RPC atómica + CHECK panel_profiles)
- [x] Centralizar `resetMembershipDaysAction` y eliminar duplicado en `v14-actions.ts`
- [x] Reparar mojibake UTF-8 y eliminar BOM en panel/src y src
- [x] Corregir tildes, ñ, signos y copy visible en Fases 1-3/app
- [x] Verificar typecheck/lint/build panel + app y prueba SQL transaccional
- [x] Deploy producción panel y respaldo TUC

# HOTFIX 2026-12-29: "Database error saving new user" (Google OAuth y Email)
- [x] Diagnosticar recursión infinita por `trg_handle_new_app_membership` en `app_memberships` y bloqueo de guardias
- [x] Aplicar `supabase/v2_9_fix_new_user_trigger.sql` y `v2_10_fix_trigger_recursion.sql` preservando Zero-Trust y service_role (v2_5)
- [x] Probar altas Google/Email transaccionales (profiles + panel_profiles + app_memberships pending_payment) y guardia anti-mutación
- [x] Correr `verify:all`, commit, push y respaldo TUC

# AUDITORÍA CRÍTICA 2026-12-28 (post v2_4)
- [x] Diagnosticar `not_authorized` real en producción y corregir `is_service_role_context()` (claims JWT nuevos)
- [x] Aplicar migración `v2_5` idempotente: helper service_role, resolución SSOT de plan, límites DB reales, booking online plan-aware, grants
- [x] Verificar por REST RPC service_role/anon y prueba de límites sin modificar datos reales
- [x] Corregir panel: guardar límites de planes, mapeo legacy `monthly`, recompensa referidos, checkout sin sobrescribir membresía activa
- [x] Corregir webhook MP: firma fail-closed, plan activo, monto/moneda/intento, consistencia external_reference/metadata
- [x] Corregir app: `fase2.ts` a PANEL_URL, fail-closed, onboarding con auth; copy de límites y auditoría paywall/ban
- [x] Verificar typecheck/lint/build panel + app, deploy producción, documentar ARCHITECTURE_LOG.md y sync TUC

# HOTFIX 2026-12-29: Branding Aesthetic Studio + OAuth Web y Magic Links (redirect a dominio viejo)
- [x] Diagnosticar causa raiz: `auth.site_url = https://estudio-unas.pages.dev` y `uri_allow_list` sin `aesthetic-studio-pc.vercel.app`, `web/` viejo en Pages `estudio-unas`, `detectSessionInUrl: false` y SecureStore no soportado en web, `Alert.alert` no-op en RN-web
- [x] Configurar `site_url` y `uri_allow_list` en Supabase Auth via Management API y verificar `/auth/v1/authorize` (302 a Google para web, panel y `estudiounas://auth-callback`)
- [x] Corregir `src/cloud.ts` (localStorage en web, `detectSessionInUrl` web, `flowType: implicit`) y `src/auth.tsx` (`window.location.origin` misma pestaña en web, limpieza de hash/URL con `history.replaceState`, `emailRedirectTo`, listener deep link nativo, avisos visibles en web y copy Aesthetic Studio)
- [x] Actualizar branding completo en login app, `web/index.html`, manifest PWA, `video-studio` y `apps` en DB (`v2_11` idempotente aplicado en remoto, mojibake corregido)
- [x] Actualizar `panel/src/app/login/page.tsx` y `panel/src/app/auth/callback/route.ts` (`emailRedirectTo`, manejo de errores y open-redirect guard)
- [x] Ejecutar `npm run verify:all` (exitoso), commit exacto `dcfb760`, push a Git `origin/master`
- [x] Deploy PWA `aesthetic-studio-pc` y `panel` en Vercel, y `web/` en Cloudflare Pages (`estudio-unas` y `aestheticstudio`)
- [x] Publicar OTA en rama `production` (`fix: branding Aesthetic Studio y redireccion OAuth`, update `01a2c1e3-d30d-76bf-8021-13c09b4df110`) y sincronizar TUC

# FASE 7: Rentabilidad Real, Ciclo Completo de Suscripciones y OTA (V3.0)
- [x] F7-1: Rentabilidad neta por turno/servicio, congelamiento de precios históricos y liquidación de comisiones (`advanced_reports`)
- [x] F7-2: Ciclo completo de suscripciones Mercado Pago (actualización de precios en preapprovals, prevención doble cobro, gracia, autogestión)
- [x] F7-3: Protocolo de extensibilidad (`ROADMAP_FASES.md` + `AGENTS.md`)
- [x] F7-4: Publicación OTA / Web / APK (`npm run verify:all` exitoso, commit, push, sync TUC)

# FASE 9: Switches por Plan, Protección Anti-Borrado y Modo Recepción con PIN
- [x] F9-1: Migración `v2_12` (flags módulos, defaults planes, FKs RESTRICT + trigger, `resolve_app_membership_plan` seguro, `get_my_plan_entitlements`, `owner_pins` bcrypt + RPCs, `check_app_plan_limit`) aplicada y probada en remoto (ROLLBACK)
- [x] F9-2: Panel `/dashboard/planes` matriz de switches, límites (`max_staff`, `advanced_reports`, `ad_free`), borrado bloqueado con conteos + Archivar (`is_active=false`), `saveAppPlanAction`, `fase2.ts` SSOT y gate `ai_assistant_enabled` en `/api/app/ai-assistant`
- [x] F9-3: App `src/entitlements.tsx` (realtime `app_plans`/`app_memberships`, `AsyncStorage`, sin OTA) + switch Modo Dueño/Recepción con PIN bcrypt RPC + recuperación por re-login del Dueño; gating por switches en `App.tsx`, `Settings`, `Supplies`, `Jobs`, `Clients` (consentimientos, gift cards, fichas, paquetes, IA), `Balance` (`advanced_reports`), `Booking` (`online_booking_enabled`), `PlanLimitModal`
- [x] F9-4: `npx tsc --noEmit`, `npx expo lint`, build panel, deploy panel producción, `npm run verify:all` en verde, `ARCHITECTURE_LOG.md` actualizado
- [x] F9-5: Commit exacto `feat(v3-fase9): modular plan feature toggles, owner PIN reception mode and safe plan archiving`, push Git, deploy PWA `aesthetic-studio-pc` producción, OTA production con mensaje exacto, sync TUC y reporte en español

# FIX 2026-12-29: OAuth SPA fallback (`/auth-callback`) + nombre limpio APK
- [x] D1: `vercel.json` raíz + `scripts/pwa-postbuild.mjs` (`config.json` Build Output API con filesystem + SPA fallback) y `src/auth.tsx` (`redirectTo` origin y limpieza a `/` con `replaceState`)
- [x] D2: Endpoint `panel/src/app/api/download/apk/route.ts` (stream Expo byte-exacto, `Content-Disposition` `Aesthetic-Studio-vX.Y.Z.apk` desde `app_releases`) + excepción pública en `panel/src/lib/supabase/middleware.ts`
- [x] D3: Botón de `download/page.tsx` a ruta limpia y `scripts/sync-release.mjs` manteniendo nombre limpio (y `tsconfig.json` excluyendo `dist` de `tsc`)
- [x] D4: `npm run verify:all` exit 0, verificación en vivo (`/auth-callback` 200, filename y SHA-256 idéntico `D1E99328...88B3F` sobre 87.657.270 bytes), deploy PWA y panel, commit `fix(web-download): SPA fallback for Google OAuth and clean APK filename`, push y sync TUC

# CHORE 2026-12-29: Pool unificado big-pickle + reglas de despliegue unificado y modelos $0
- [x] R1: `~/.config/opencode/opencode.json` (`model`/`small_model`/agentes en `opencode/big-pickle`, `plugins` + `plugin` para OpenCode 1.19.1) y `opencode-fallback.jsonc` (7 modelos en orden exacto, timeouts/cooldown/intentos/patrones, `HOME` User en Windows), validados sin BOM con `JSON.parse`/`jsonc-parser` y simulación real del plugin
- [x] R2: Reglas permanentes en `AGENTS.md` (`Despliegue Unificado Multiplataforma` y `Concentración y Rotación de Modelos Gratuitos (Costo $0)`) y cascada gratuita multi-proveedor real en `/api/app/ai-assistant`
- [x] R3: `npm run verify:all`, deploy panel (cambio server-only que alcanza app y web sin tocar bundles cliente) verificado en vivo, commit exacto `chore(rules-ai): unify free model token pool under big-pickle and enforce multiplatform deploy rule`, push `origin/master` y sync TUC

# FASE 10: Blindaje Maestro de PII y Datos Financieros + Descargo Legal Integral + Login Limpio
- [x] F10-1: Auditoría integral Zero-Card-Data en `src/`, `panel/src/`, tablas y RLS remoto (`estudio-unas`, PostgreSQL 17.12); detección y corrección de tautologías `s.owner = s.owner` en `client_tech_profiles`, `studio_waitlist`, `audit_logs`, `gift_cards`, `client_surveys`, `client_consents`, `supplies`
- [x] F10-2: Migración idempotente `supabase/v2_13_pii_and_financial_shield.sql` aplicada en remoto: `assert_zero_card_data_schema()`, `mask_email/phone/document/bank_account`, `sanitize_sensitive_text/json`, `has_prohibited_card_data`, triggers `trg_enforce_zero_card_data` y `trg_sanitize_pii_logs`, RLS `USING`+`WITH CHECK`, vistas operativas enmascaradas y `v_public_studio_booking` estricta
- [x] F10-3: `panel/src/lib/pii-sanitizer.ts` y blindaje de `membership-events.ts`, `security.ts`, `mp-webhook.ts`, `api/app/checkout/route.ts`, `api/mp/webhook/route.ts`, `api/app/ai-assistant/route.ts`; portal `/reservar/[slug]` y `api/booking/request` limitados a nombre + WhatsApp (sin email ni notas)
- [x] F10-4: Login limpio en `src/auth.tsx` y leyenda legal vinculante en App/PWA + `panel/src/app/login/page.tsx` con enlaces directos `/terms`, `/privacy`, `/disclaimer` (vía `PANEL_URL` en móvil)
- [x] F10-5: Descargo legal integral (`panel/src/app/disclaimer/page.tsx`, `web/descargo.html`), actualización de `terms`/`privacy` (Panel + `web/` + `PRIVACY_MANIFEST.json`) y `src/screens/Settings.tsx` bajo Código Civil y Comercial, Ley 25.326 y Ley 24.240
- [x] F10-6: `scripts/verify-all.mjs` con check Zero-Card-Data en código + `assert_zero_card_data_schema()` remoto + `/disclaimer` HTTP 200; `ROADMAP_FASES.md` y `ARCHITECTURE_LOG.md` actualizados
- [x] F10-7: `npm run verify:all`, commit exacto `feat(v3-fase10): end-to-end PII/financial data shield, legal disclaimer and clean login`, push `origin/master`, deploy Panel/PWA Vercel, OTA Android `production`, espejo `web/` y sync TUC

# FASE 11: Corrección Sistémica de Extensión Manual `+X días` + Rediseño Visual Moderno de AppCommand Center + Limpieza Funcional
- [x] F11-1: Auditar todas las acciones de extensión/activación manual y el esquema/RLS remoto (`app_memberships`, `app_plans`, triggers)
- [x] F11-2: Corregir sistémicamente extensión manual (`+1/+7/+15/+30/+X`, fecha personalizada, cobro manual, activar plan) para fijar `status='active'` + `plan_id`/`plan_code` válido + evento `manual_days_extended` cuando `expires_at > now()`
- [x] F11-3: Verificar revalidación/desbloqueo inmediato en app (`src/access.ts`, `src/entitlements.tsx`) y prueba transaccional real (`BEGIN; ... ROLLBACK;`) con `/api/app/access` `200 OK`
- [x] F11-4: Rediseño visual SaaS 2026 (sidebar fija + menú móvil, tipografía `tabular-nums`, pills semánticas, modales/drawers, transiciones) en `/`, `/login`, `/dashboard/**` y páginas legales
- [x] F11-5: Limpieza funcional de `/dashboard/memberships` y CommandCenter (KPIs compactos, buscador instantáneo, tabla clara, menú de acciones limpio, sin bloques redundantes)
- [x] F11-6: Registrar Fase 11 en `ROADMAP_FASES.md` y `ARCHITECTURE_LOG.md`
- [x] F11-7: `npm run verify:all` en verde, commit `feat(v3-fase11): modernize AppCommand Center UI, streamline memberships and activate status on +X days`, push `origin/master`
- [x] F11-8: Despliegue unificado multiplataforma (Panel Vercel, PWA build+postbuild+Vercel, OTA Android `production`, sync TUC)

# FASE 11 EXT: Prueba Gratis Global (`trial_days > 0`) en altas Google OAuth y Email/Contraseña
- [x] T11E-1: Auditar `handle_new_user`, `handle_new_app_membership`, `handle_new_panel_user`, `apps`/`panel_membership_config` y `/api/app/access` en remoto
- [x] T11E-2: Migración `supabase/v2_14_fase11_global_trial_signup.sql` aplicada: trial global SSOT + plan `app_plans` + `status='trial'` / `pending_payment` + evento de auditoría
- [x] T11E-3: Sincronización SSOT en Panel (`syncGlobalTrialConfig`) y `/api/app/access` (plan canónico + reparación legacy `pending_payment` con `expires_at > now()`)
- [x] T11E-4: Prueba transaccional real `BEGIN; ... ROLLBACK;` en Supabase remoto (Google/Email × `trial_days=7`/`0`, expiración, `resolve_app_membership_plan`, config restaurada, 0 filas residuales)
- [x] T11E-5: `npm run verify:all` en verde, commit/push `origin/master`, despliegue unificado (Panel/PWA/OTA si corresponde), E2E HTTP `/api/app/access` y sync TUC

# HOTFIX 2026-12-30: Crash al presionar Balance + Blindaje General + ErrorBoundary legible
- [x] B1: Diagnosticar causa raíz en telemetría real (`settings-app` / `settings-staff` duplicado por doble montaje de `Settings` en `App.tsx` y `Balance.tsx`)
- [x] B2: Helper Realtime seguro global (topics únicos por instancia, try/catch, cleanup async seguro) en todos los `supabase.channel` de `src/`
- [x] B3: Corregir `Balance.tsx`, `Settings.tsx`, `utils.ts`, `db.ts` (valores por defecto seguros, 0 movimientos, cualquier plan, fechas/números NaN-safe)
- [x] B4: Blindar render en `Jobs`, `Clients`, `Supplies`, `Booking`, `Settings`, `Paywall`/`BlockedAccess`
- [x] B5: Mejorar `ErrorBoundary` global (alto contraste, botón Reintentar / Volver a Agenda, código compacto, reporte real también en stub prod)
- [x] B6: `npm run verify:all` en verde, commit exacto `ebb95d9` y push `origin/master`
- [x] B7: Despliegue Unificado Multiplataforma (PWA Vercel, OTA Android production) + sync TUC verificado

# PERF + COPY 2026-12-31: Checkout Mercado Pago rápido + Ortografía/UTF-8 global
- [x] C1: `/api/app/checkout` paralelizar queries independientes con `Promise.all`, `logMembershipEvent` no bloqueante y `preferredRegion = 'gru1'` (preservando 401/rate-limit/seguridad)
- [x] C2: `/api/app/access` agregar `export const preferredRegion = 'gru1';`
- [x] C3: `BlockedAccess` (`src/auth.tsx`) warm-up silencioso `OPTIONS`/`HEAD` al montar + estado instantáneo `'Conectando con Mercado Pago...'` con spinner + bloqueo doble toque
- [x] C4: Auditoría y reparación global de mojibake, tildes (`sesión`, `suscripción`, `configuración`, `técnico`, `código`, `teléfono`, `estética`, `diagnóstico`, `actualización`, `días`, `información`, `recepción`, `comisión`), `¿`/`¡` y UTF-8 sin BOM en `src/**` y `panel/src/**`
- [x] C5: `npm run verify:all` en verde, actualizar `ARCHITECTURE_LOG.md` y `TODO.md`, commit exacto `perf-fix(checkout-copy): speed up Mercado Pago redirect and fix global Spanish spelling/encoding` (sin `.tuc-sync.log`) y push `origin/master`
- [x] C6: Despliegue Unificado: Panel Vercel prod (`panel-five-ecru.vercel.app`), PWA prod (`aesthetic-studio-pc.vercel.app`), OTA Android `production` con mensaje `perf-fix: checkout rapido y ortografia corregida en toda la app` y sync TUC verificado
