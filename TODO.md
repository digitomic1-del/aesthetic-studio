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

# FASE 7: Rentabilidad Real, Ciclo Completo de Suscripciones y OTA (V3.0)
- [x] F7-1: Rentabilidad neta por turno/servicio, congelamiento de precios históricos y liquidación de comisiones (`advanced_reports`)
- [x] F7-2: Ciclo completo de suscripciones Mercado Pago (actualización de precios en preapprovals, prevención doble cobro, gracia, autogestión)
- [x] F7-3: Protocolo de extensibilidad (`ROADMAP_FASES.md` + `AGENTS.md`)
- [x] F7-4: Publicación OTA / Web / APK (`npm run verify:all` exitoso, commit, push, sync TUC)
