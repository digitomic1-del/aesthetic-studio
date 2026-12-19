# TODO

## RLS apps / despliegues
- [x] Corregir RLS recursiva de apps (politicas directas + helper SECURITY DEFINER)
- [x] Incluir SQL y Edge Functions en sync-platforms
- [x] Verificar tsc/lint/build y git status/diff
- [x] Commit y push a rama remota real
- [x] Disparar workflows de Supabase y Cloudflare
- [x] Verificar workflows y estado final

## Reprogramacion y WhatsApp
- [x] Localizar flujo web/edge/SQL/app de reprogramacion y causa del aviso repetido
- [x] Persistir request_id en createJob/updateJob y actualizar turno local sin falso conflicto
- [x] Marcar reprogramacion como procesada en Supabase y evitar avisos repetidos
- [x] Abrir WhatsApp con confirmacion de nuevo dia/fecha/horario (app y web)
- [x] Verificar tsc/lint, node --check web y scan de caracteres corruptos
- [x] Publicar OTA Android preview/production (runtime 1.3.0)
- [x] Aplicar supabase/fix-reschedule-notification.sql y desplegar public-booking (workflow Supabase 50429183030)
- [x] Desplegar web (workflow Cloudflare 50429916275)

## Cumplimiento legal/privacidad/seguridad
- [x] Inspeccionar esquema, SQL, app.json, web legal y flujos existentes
- [x] Crear PRIVACY_MANIFEST.json (fuente de verdad) y copia web sincronizada
- [x] Actualizar web/privacidad.html y web/terminos.html (Ley 25.326, datos reales, version/fecha dinamica)
- [x] Crear scripts/audit-privacy-security.js + scripts npm compliance:sync/check
- [x] Crear .github/workflows/compliance-check.yml
- [x] Crear supabase/legal_security_hardening.sql (revocar tokens MP a clientes + RLS/funcion borrado)
- [x] Crear supabase/functions/delete-account/index.ts
- [x] Crear LEGAL_SECURITY_AUDIT.md + LEGAL_SECURITY_AUDIT.json
- [x] Ejecutar auditoria y corregir violaciones

## Release / panel / performance
- [x] Corregir typecheck/lint/build panel (release-sync, releases realtime, pc-live, BOM/mojibake)
- [x] Endurecer panel/src/lib/app-data.ts (sin service-role fallback)
- [x] Crear PERFORMANCE_OPTIMIZATION.md
- [x] Crear workflow .github/workflows/auto-release.yml

## Verificacion
- [x] Root: npx tsc --noEmit
- [x] Root: npm run lint
- [x] Panel: npm run typecheck
- [x] Panel: npm run build
- [x] Compliance: node scripts/audit-privacy-security.js --check

## Pendiente externo (no inventar/no ejecutar sin credenciales nuevas)
- [x] Completar controller.address real en PRIVACY_MANIFEST.json y regenerar compliance
- [x] Aplicar SQL en Supabase: panel/supabase/app_releases_sync.sql y supabase/legal_security_hardening.sql
- [x] Deploy edge function delete-account y configurar secretos requeridos
- [x] Configurar RELEASE_SYNC_SECRET / EXPO_TOKEN / secretos CI segun entorno
- [x] Commit/push/PR solo si el usuario lo pide
