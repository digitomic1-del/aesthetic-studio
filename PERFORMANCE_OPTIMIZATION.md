# PERFORMANCE_OPTIMIZATION

## Cambios aplicados
- `panel/src/app/dashboard/pc/pc-live.tsx`: eliminado re-sync por `setState` en efecto (causaba renders en cascada / warning lint). Se usa sincronización render-time controlada por key + realtime por canal.
- `panel/src/app/dashboard/releases/ReleaseRealtimeCards.tsx`: estado derivado desde props + overlay realtime (`liveRows`) para evitar `setState` en efecto y mantener actualización en vivo.
- `panel/src/app/api/webhooks/release-sync/route.ts`: correccion de tipo PromiseLike (`then` con 2 args) y manejo seguro de insercion de evento idempotente.
- `panel/src/lib/app-data.ts`: removido fallback que instanciaba cliente service-role y auto-upsert de membresias en lectura (N+1 / riesgo seguridad). Fallback solo opt-in por env.
- `panel/src/lib/supabase/middleware.ts`: evita consulta de perfil para rutas publicas; mantiene guard owner-only en rutas privadas.
- `panel/next.config.ts`: agrega headers de seguridad y `productionBrowserSourceMaps: false`.

## Impacto esperado
- Menos renders/revalidaciones innecesarias en dashboard PC/releases.
- Menos consultas Supabase en carga de apps.
- Menor exposicion de claves/service-role en cliente server de panel.
- Build de panel mas limpio y estable.

## Pendientes recomendados
- Aplicar `panel/supabase/app_releases_sync.sql` y `supabase/legal_security_hardening.sql` en Supabase.
- Configurar `RELEASE_SYNC_SECRET` en entorno panel/CI para webhook.
- Completar domicilio legal real en `PRIVACY_MANIFEST.json` antes de publicacion final.
