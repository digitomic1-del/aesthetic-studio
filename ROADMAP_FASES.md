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

## FASE 4: Aesthetic Studio Web / PC Mostrador (COMPLETADA)
- Soporte PWA responsive de escritorio (`app.base.json`, vista centrada en web).
- Compatibilidad multiplataforma y build web (`npm run build:web`).

## FASE 5: Portal Público de Turnos + WhatsApp $0 (COMPLETADA)
- Portal de reservas por estudio (`/reservar/[slug]`) validado contra `app_plans.online_booking_enabled`.
- Concurrencia atómica anti-doble reserva y huso horario estricto (`America/Argentina/Tucuman`).
- Botones de recordatorio y confirmación por WhatsApp a costo $0 (`wa.me`).

## FASE 6: Consentimientos Digitales + IA Estética Gratuita (COMPLETADA)
- Compresión automática de imágenes en cliente (<150 KB) para proteger Supabase Storage.
- Consentimientos informados con firma digital táctil (`client_consents`).
- Asistente de IA con rotación automática de proveedores gratuitos (`GEMINI`, `GROQ`, `MISTRAL`, `OPENROUTER`) y fallback local.

## FASE 7: Rentabilidad Real, Ciclo Completo de Suscripciones y OTA (COMPLETADA)
- Cálculo de ganancia neta por turno/servicio con congelamiento de precios históricos y liquidación de comisiones (`advanced_reports`).
- Ciclo completo de suscripciones (actualización de precios en preapprovals de MP, prevención de doble cobro en upgrades/downgrades, gracia y autogestión).
- Suite de verificación integral automática (`npm run verify:all`).

## FASE 8: Zero-Trust, Reloj Monótono Offline, Storage Privado y Legal (COMPLETADA)
- Endurecimiento de seguridad zero-trust, reloj monótono offline, contenedores privados y actualización legal inicial (ver `ARCHITECTURE_LOG.md` y commits `461a356`, `a56fce4`).

## FASE 9: Switches Modulares por Plan, PIN de Recepción y Archivado Seguro (COMPLETADA)
- Matriz de capacidades en `app_plans` (SSOT), modo recepción con PIN bcrypt, protección anti-borrado y archivado (`is_active=false`), gate `ai_assistant_enabled` sin costo (commit `aee3494`).

## FASE 10: Blindaje Maestro de PII y Datos Financieros + Descargo Legal Integral + Login Limpio (COMPLETADA)
- **Zero-Card-Data PCI-DSS:** auditoría integral de `src/`, `panel/src/` y esquema Supabase; la plataforma jamás solicita, procesa, transmite ni almacena números de tarjeta, CVV/CVC ni vencimientos (100% Mercado Pago). Assert de esquema + trigger `trg_enforce_zero_card_data` + check de `verify:all`.
- **PII, alias, CBU/CVU y cuentas:** RLS estricto con `USING` + `WITH CHECK` (`auth.uid() = owner/user_id`), corrección crítica de tautologías `s.owner = s.owner` en `client_tech_profiles`, `studio_waitlist`, `audit_logs`, `gift_cards`, `client_surveys`, `client_consents`, `supplies`; `anon` sin grants directos; funciones `mask_email/mask_phone/mask_document/mask_bank_account`, vistas operativas enmascaradas (`security_invoker=true`, `security_barrier=true`) y `v_public_studio_booking` estricta sin `deposit_details`, alias/CBU/DNI ni PII.
- **Logs y webhooks:** `panel/src/lib/pii-sanitizer.ts` + triggers DB sanitizan Bearers, claves, correos, teléfonos, documentos, alias/CBU/CVU y payloads de Mercado Pago en `app_membership_events`, `panel_security_audit_logs`, `audit_logs`, `admin_audit_logs`, `panel_payment_logs`, `mp_webhook_events` y `mp_webhook_failures`. Portal `/reservar/[slug]` limitado a **nombre + WhatsApp**.
- **Legal y login:** login limpio (`Aesthetic Studio` + `Acceso para administradores`), leyenda vinculante de aceptación en App/PWA y Panel con enlaces directos a Términos, Privacidad y Descargo; descargo integral bajo Código Civil y Comercial, Ley 25.326 y Ley 24.240 (exclusividad SaaS, IA orientativa con revisión humana, custodia de datos/imágenes/Zero-Card-Data, tope al último mes abonado, indemnidad y jurisdicción San Miguel de Tucumán).
- **Despliegue unificado $0:** `npm run verify:all` (incluye `/disclaimer` HTTP 200 y check Zero-Card-Data), commit, push, Panel + PWA Vercel, OTA Android `production`, `web/` espejo legal y sync TUC.

## FASE 11: Corrección Sistémica de Extensión Manual `+X días` + Rediseño SaaS 2026 de AppCommand Center (COMPLETADA)
- **Causa raíz única:** `extendMembershipDaysAction` preservaba estados no activos (`pending_payment`, `expired`, `disabled`) y dejaba `expires_at` futuro sin permiso en `/api/app/access` / `src/access.ts`; además registraba notas sin días (`"Extensión manual:  días"`) y múltiples rutas de activación duplicaban lógica con columnas de plan inconsistentes (`plan_type` legacy vs `plan_id`/`plan_code` canónicos).
- **Núcleo sistémico `panel/src/lib/membership-grant.ts`:** `grantMembershipDays` + `resolveAppPlan` centralizan toda concesión manual (`+1/+7/+15/+30/+X`, fecha límite personalizada, cobro manual, activación de plan, cambio de plan, reactivación): fija `status='active'` cuando `expires_at > now()`, resuelve plan canónico desde `app_plans` (SSOT), alinea `plan_id`/`plan_code`/`plan_name`/`max_devices`, sincroniza `panel_profiles.access_status='active_paid'` y `subscription_end`, y registra `app_membership_events` con `manual_days_extended` + metadata completa.
- **Refactor de acciones:** `v14-actions.ts`, `app-membership-admin.ts` y `membership-actions.ts` delegaron toda extensión/activación a `grantMembershipDays`; se agregaron `changeMembershipPlanAction` y `reactivateMembershipAction`; se eliminó la tabla redundante de `panel_profiles` y el formulario contradictorio `Activar (0 días)` con `days` en `/dashboard/memberships`.
- **UI 2026 / limpieza:** diseño dark/light con tokens, sidebar fija + drawer móvil (`SidebarNav`), login split-screen, KPIs compactos `tabular-nums`, buscador instantáneo, pills de filtro, tabla clara y drawer de gestión por usuario (extensión, fecha custom, cambio de plan, cobro manual, cortesía, reinicio, suspensión, dispositivos); modal de cobro con planes/duración/precio leídos desde `app_plans` (SSOT).
- **Verificación real:** `typecheck` + `lint` + `next build` en verde; prueba transaccional `BEGIN; ... ROLLBACK;` sobre `pending_payment` → `active` + `access_allowed=true`; E2E en producción con usuario efímero confirmando `/api/app/access` `403 pending_payment` → `200 OK allowed:true` tras `+7 días`, con limpieza completa del usuario de prueba.

## PRÓXIMAS FASES (FASE 12+ — PROTOCOLO DE EXPANSIÓN)
- Toda nueva mejora debe registrarse aquí, mantener `app_plans` como SSOT, asegurar gasto $0, reutilizar código existente y correr obligatoriamente `npm run verify:all` antes de cerrar.
