# TODO

## Membresía y acceso
- [x] Crear SQL idempotente para `app_memberships`/RLS/realtime y ajustar acceso.
- [x] Implementar gate 4 pasos (registro/login/paywall MP/verificación realtime) bloqueando módulos operativos.
- [x] Integrar verificación MP/webhook y estado de membresía en app/panel.

## APK final usuario
- [x] Quitar herramientas dev/voz/diagnóstico y permiso `RECORD_AUDIO` en build production.
- [x] Auditar hardening final: sin bypass dev en prod, sin módulo de voz compilado, Expo config prod limpio.
- [x] Compilar APK producción y descargarlo en Escritorio.

## AppCommand Center
- [x] Corregir/confirmar RLS apps y agregar admin de membresías (precio, pagos, free_override, disabled).

## Servicios
- [x] Finalizar CRUD global de servicios en panel (crear/editar/eliminar) y enlace en navegación.
- [x] Implementar Realtime cloud→local en app con actualización SQLite y refresh global.

## Cierre
- [x] Consolidar SQL final idempotente y actualizar `platform.config.json`.
- [x] Ejecutar `npx tsc --noEmit`, `npx expo lint`, `npm run compliance:check`.
- [x] Ejecutar panel `npm run typecheck`, `npm run lint`, `npm run build`.
- [x] Verificar `APP_ENV=production npx expo config --type public` sin `RECORD_AUDIO`/speech.
- [x] Ejecutar `powershell -ExecutionPolicy Bypass -File scripts/sync-tuc.ps1`.
- [x] Ejecutar `eas build -p android --profile production --non-interactive --wait` y descargar APK.

## Build final
- Comando: `eas build -p android --profile production --non-interactive --wait`
- Build ID: `cfd0517e-a58c-4d7c-8f2d-041e654e3c4f`
- APK: `C:\Users\W10 GPT\Desktop\Aesthetic Studio v1.3.0 (produccion).apk`
- SHA256: `77EC0E1D6C5149D7788493308967C223C38F390D96C03A337D6A1269B4BCB746`

## Despliegue remoto
- [x] Aplicar `supabase/consolidated_prod.sql` en producción con `npx supabase db query --remote=kptynmsmelbvonxavmau --file ... --yes`.
- [x] Verificar RLS y Realtime activos en `app_memberships` y `public_services`.
- [x] Verificar secret `MP_ACCESS_TOKEN` por hash y `SUPABASE_SERVICE_ROLE_KEY` presente; clave local coincide con service_role legacy real.
- [x] Desplegar Edge Functions `delete-account` y `public-booking`.
- [x] Webhook MP desplegado como ruta `panel/src/app/api/mp/webhook/route.ts` en Vercel.
- [x] Commit y push del monorepo.
- [x] Corregir trigger `handle_new_panel_user` para no otorgar `developer/free_override` a usuarios nuevos.
- [x] Verificar gate por API: usuario nuevo `pending_payment` bloqueado y `free_override` desbloquea por Realtime/RLS.
- [ ] Prueba E2E física en dispositivo (sin dispositivo/emulador adb disponible).

## Aislamiento por cuenta y anti-regresiones
- [x] Auditar flujo completo de cuentas y detectar fugas de owner/sesión/SQLite/Realtime.
- [x] Implementar SQLite por cuenta, purga por cuenta y guards de owner en app.
- [x] Crear `supabase/isolate_user_data_rls.sql` con RLS por owner y revoke de RPC.
- [x] Corregir erratas/Mojibake en app, panel, web y documentación.
- [x] Terminar reglas anti-regresión en `scripts/audit-privacy-security.mjs` y dejar `compliance:check` en verde.
- [x] Dejar `npx tsc --noEmit` y `npx expo lint` sin errores.
- [x] Aplicar `supabase/isolate_user_data_rls.sql` en producción y verificar RLS/RLS publication.
- [x] Ejecutar panel `npm run typecheck`, `npm run lint`, `npm run build`.
- [x] Revisar diff final, decidir `.tuc-sync.log`/rama y ejecutar `scripts/sync-tuc.ps1`.
- [x] Crear landing pública de descarga del APK con URL configurable, SHA256 y verificador Web Crypto.
- [x] Publicar OTA `preview` con el aislamiento por cuenta y correcciones de ortografía.
- [x] Desplegar panel en producción con la landing `/download`.

## Cierre de esta ronda
- [x] Colapsar la verificación SHA-256 en `panel/src/app/download/page.tsx` y redesplegar el panel.
- OTA group ID: `4d908f68-2e37-40d0-9f44-b6be34eb9068` (runtime `1.3.0`, android+ios).
- Panel deploy: `dpl_HpDR3txcJiKucso1m9U9eSKLF29L` → `https://panel-five-ecru.vercel.app`.
- RLS verificado: 8 tablas con RLS y Realtime; RPC `mark_reschedule_notified` solo `service_role`.

## Tanda v1.4 (auditoría y cierre total)
- [ ] Auditar punto por punto el estado real de membresías automáticas, dispositivos, PWA, portal `/reservar/[slug]` y rediseño del panel.
- [ ] Crear video demo vertical de 45 segundos en el Escritorio según el guion comercial.
- [ ] Crear `supabase/v1_4_features.sql` idempotente con trial, plan_type, dispositivos, booking_profiles/RPC y columnas de seña.
- [ ] Implementar checkout memberships (único/débito), avisos, baja y limpieza de datos de prueba en `src/`.
- [ ] Implementar registro/validación/desvinculación de dispositivos y bloqueo por cupo en app y panel.
- [ ] Implementar PWA web instalable (`vercel.json`, export web, tarjeta PC en `/download`).
- [ ] Implementar portal público `/reservar/[slug]` con turnos, autogestión, seña OAuth MP y reembolso.
- [ ] Rediseñar panel con KPIs, filtros, switch de prueba gratis y activación por días.
- [ ] Ejecutar `npx tsc --noEmit`, `expo lint`, `compliance:check`, checks/build de `panel/` y `npm run build:web`.
- [ ] Entregar reporte final con ✅ implementado y ⚠️ acciones externas pendientes.

## Tanda v1.6 (Pack 2 + Reiniciar días)
- [x] Crear `supabase/v1_6_pack2.sql` idempotente: `client_technical_records` + RLS/Realtime, bucket privado `client-session-photos`, columnas web en `booking_settings` y RPC `get_public_booking_profile`.
- [x] Ampliar `panel/src/app/reservar/[slug]/BookingPortal.tsx` con perfil web (bio, horarios, dirección, Cómo llegar, Instagram, WhatsApp directo) manteniendo solicitud/gestión y sponsor.
- [x] Implementar Ficha técnica permanente y Evolución antes/después en `src/db.ts` y `src/screens/Clients.tsx` con fotos comprimidas y sync por owner.
- [x] Implementar sección Perfil web en `src/screens/Settings.tsx` para dirección, Maps, Instagram, WhatsApp, horarios y descripción.
- [x] Corregir `resetMembershipDaysAction` en `panel/src/lib/app-membership-admin.ts` y `panel/src/lib/v14-actions.ts`: admin client, validación owner, bloqueo `pending_payment` y revalidate.
- [x] Habilitar botón "Reiniciar días" con estado de carga, confirmación visual y `router.refresh()` en `CommandCenter.tsx` y `/dashboard/memberships`.
- [x] Verificar `tsc` root/panel y `npm run compliance:check`.
- [ ] Aplicar `supabase/v1_6_pack2.sql` en producción y desplegar panel/OTA.
