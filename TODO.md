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
