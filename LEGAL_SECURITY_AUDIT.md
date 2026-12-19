# LEGAL_SECURITY_AUDIT

## Alcance auditado
- Web legal: `web/privacidad.html`, `web/terminos.html`, `web/legal.js`, `PRIVACY_MANIFEST.json`
- App permisos/config: `app.json`
- Supabase seguridad/datos: `supabase/legal_security_hardening.sql`, `supabase/delete-account/index.ts`, politicas existentes en `supabase/*.sql`
- Panel seguridad/release: `panel/src/lib/app-data.ts`, `panel/src/app/api/webhooks/release-sync/route.ts`, `panel/src/app/api/app-releases/upload/route.ts`
- Automatizacion: `scripts/audit-privacy-security.js`, `.github/workflows/compliance-check.yml`

## Hallazgos y estado
- **Resuelto**: textos legales web sincronizados desde `PRIVACY_MANIFEST.json` (version/fecha dinamica por JS).
- **Resuelto**: se eliminaron caracteres corruptos/mojibake en legales y se agrego referencia ARCO/Ley 25.326 + contacto + AAIP.
- **Resuelto**: `panel/src/lib/app-data.ts` ya no usa fallback con `SUPABASE_SERVICE_ROLE_KEY` por defecto (solo opt-in `ALLOW_SERVICE_ROLE_APPS_FALLBACK=true`).
- **Resuelto**: webhook release-sync con secreto obligatorio + idempotencia (`release_sync_events`).
- **Resuelto**: validacion de APK en upload (magic bytes ZIP/APK, tamano, nombre saneado) y metadatos de release.
- **Mitigado (SQL listo, aplicar en Supabase)**: `supabase/legal_security_hardening.sql` revoca acceso anon/authenticated a `mercadopago_connections` y agrega funcion `delete_studio_account_data`.
- **Mitigado (Edge listo, desplegar)**: `supabase/functions/delete-account` permite borrado de cuenta autenticada con confirmacion.
- **Resuelto**: domicilio legal completado en `PRIVACY_MANIFEST.json` (`controller.address`).
- **Resuelto**: RLS recursiva de `apps` corregida con politicas directas `owner_id = auth.uid()` y helpers `SECURITY DEFINER` (`is_app_owner`, `is_app_member`); detalle y SQL en `panel/README.md` y `panel/supabase/fix-apps-rls.sql`.
- **Riesgo residual**: permisos Android (camara/microfono/ubicacion/alarma exacta) son sensibles; justificados en manifiesto y politicas; revisar antes de publicar en stores.

## Cumplimiento Ley 25.326 (AR)
- Responsable + contacto + finalidad + base legal + derechos ARCO + autoridad AAIP: incluidos en web legal.
- Conservacion y supresion: politica declarada + SQL/funcion de borrado de datos preparada.
- Medidas de seguridad: TLS/HTTPS, auth, RLS, validaciones, rate-limit/antiabuso existentes en funciones SQL/edge.

## Como verificar
- `node scripts/audit-privacy-security.js --check`
- `npm run compliance:check`
- Panel: `npm run typecheck` / `npm run build`
- App: `npx tsc --noEmit` / `npm run lint`
