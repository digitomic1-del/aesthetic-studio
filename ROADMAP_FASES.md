# ROADMAP Y BITÁCORA DE FASES — ESTUDIO DE UÑAS / AESTHETIC STUDIO

Este documento conserva la estructura completa de las fases implementadas y sirve como base obligatoria para planificar e implementar futuras evoluciones (Fase 4+) sin duplicar lógica ni generar regresiones.

---

## FASE 1: Blindaje de Seguridad Zero-Trust, Resiliencia Financiera y Motor SaaS (COMPLETADA — `v2_1_fase1_blindaje_saas.sql`)
- **Seguridad Zero-Trust y RLS Estrecho:** Protección contra mutación desde el cliente de columnas críticas en `app_memberships` (`status`, `expires_at`, `trial_ends_at`, `plan_code`, `plan_id`, `billing_type`, `max_devices`, `auto_renews`) y aislamiento multi-tenant. Rate limiting en endpoints públicos y críticos.
- **Webhooks de Mercado Pago Blindados:** Idempotencia estricta por `mp_payment_id` / evento, sincronización de suscripciones (`authorized`, `paused`, `cancelled`, `rejected`) y cola de recupero `webhook_failures` con reproceso manual en AppCommand Center.
- **Tiempo Real y Modo Offline Acotado:** Desbloqueo instantáneo del Paywall mediante Supabase Realtime + caché offline fail-closed protegida con `expires_at` y límite máximo de 72 horas sin sincronizar.
- **Control de Dispositivos, OTA y Salud:** Enforcement de `max_devices` con cierre remoto de sesiones, flag `is_mandatory` en actualizaciones OTA y monitor de salud de Supabase/Mercado Pago en el panel.
- **Inteligencia Comercial SaaS:** Dashboard financiero (MRR, conversión, churn, exportación CSV), filtro de carritos abandonados (>24 hs), motor de cupones (`app_coupons`) calculados en servidor y planes multi-período (30, 180 y 365 días).

---

## FASE 2: Motor de Crecimiento, Sponsors Segmentados y Retención Automática (COMPLETADA — `v2_2_fase2_crecimiento_retencion.sql`)
- **Feature Gating por Plan (`app_plans`):** Límites operativos reales en la app (`max_staff`, `max_branches`, `max_services`, `max_monthly_jobs`, `advanced_reports`, `ad_free`) con modal de upgrade directo.
- **Sponsors Segmentados y Proveedores Oficiales (`official_providers`):** Banners y catálogo mayorista (WhatsApp/Web) visibles en cuentas `trial` o plan base, liberando de anuncios a planes superiores (`ad_free`).
- **Programa de Referidos Verificado (`app_referral_codes`, `app_referrals`):** Código único por estudio con acreditación automática de días extra al referente únicamente tras el primer pago aprobado en Mercado Pago del referido.
- **Automatizaciones de Retención y Onboarding (`app_onboarding`):** Alertas de vencimiento (<= 3 días), detector de clientas para service/mantenimiento (18–21 días sin turno futuro) con WhatsApp prearmado y guía interactiva de 3 pasos.

---

## FASE 3: Operación Avanzada del Estudio, Portal de Reservas y Optimización (COMPLETADA — `v2_3_fase3_operacion_estudio.sql`)
- **Portal Público de Reservas Blindado:** Prevención atómica de dobles reservas (`check_appointment_overlap`), sincronización automática de francos/bloqueos, botón "Reservar este diseño" desde el catálogo, lista de espera (`studio_waitlist`) y seña anticipada opcional por estudio.
- **Suite Operativa, Clínica y Financiera:** Ficha técnica y fotográfica por clienta (`client_tech_profiles`), presupuestador en sala con extras, calculadora de margen neto real, control de stock y vencimientos (`supplies`), roles restringidos para empleadas (`studio_staff`) con cálculo de comisiones y auditoría inmutable anti-fraude (`audit_logs`).
- **Fidelización, POS y Personalización:** Gift Cards digitales (`gift_cards` + `redeem_gift_card`), cuponeras de sesiones prepagas, modo Kiosco/Tablet en recepción, encuesta post-turno NPS (`client_surveys`), generador de historias y temas visuales por estudio.
- **Infraestructura:** Compresión automática de fotos a WebP, limpieza de Storage, Soft Delete (`deleted_at`), exportación de respaldos y rate limiting en reservas públicas.

---

## PRÓXIMAS FASES (FASE 4+ — EN PLANIFICACIÓN)
- Toda nueva mejora debe registrarse aquí, mantener `app_plans` y la configuración del panel como Fuente Única de Verdad (SSOT), y consolidarse en migraciones SQL idempotentes (`v2_4_...`) siguiendo el orden estricto (`CREATE TABLE` -> `ALTER TABLE` -> `Constraints/Triggers` -> `RLS/RPCs`).
