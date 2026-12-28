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
