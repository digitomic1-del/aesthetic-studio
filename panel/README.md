# AppCommand Center (PanelApps)

Panel web (Next.js + Supabase) para monitoreo, telemetría y control remoto multi-app Android, más SDKs cliente.

## Qué reemplaza
Reemplaza el antiguo `panel/app.py` (Tkinter/ntfy) por un sistema centralizado con base de datos, roles y control en tiempo real. La app **Aesthetic Studio** no se modifica.

## Fase 1 — Base de datos (Supabase)
1. Creá un proyecto en Supabase.
2. En SQL Editor ejecutá `supabase/schema.sql`.
3. En Authentication > Providers habilitá Email. Creá tu usuario admin (o usá el formulario de registro del login).
4. (Opcional) En Storage creá bucket público `apk-releases` para subir APKs.

Tablas: `apps`, `app_members`, `devices`, `sessions`, `usage_events`, `crash_logs`, `remote_configs`, `app_releases`, `device_commands`.
RLS: el panel (usuarios autenticados miembros de la app) lee/gestiona; los dispositivos escriben solo vía RPCs `SECURITY DEFINER` validadas por `api_key` (no pueden leer datos de otros ni auto-promoverse a developer).

### Solución: `infinite recursion detected in policy for relation "apps"`

El error aparece en PostgreSQL/Supabase cuando una política RLS de `apps` consulta la propia tabla `apps` (o una tabla vinculada cuyas políticas vuelven a consultar `apps`). En `panel/src/lib/actions.ts:36`, `supabase.from("apps").insert({ ... }).select("id").single()` evalúa la política `INSERT` (`WITH CHECK`) y la política `SELECT` (`USING`); si alguna hace una subconsulta recursiva, PostgreSQL corta la operación.

La corrección aplicada en `panel/supabase/fix-apps-rls.sql` usa políticas directas en `apps` y funciones `SECURITY DEFINER` para las tablas hijas:

```sql
alter table public.apps enable row level security;
alter table public.app_members enable row level security;

create or replace function public.is_app_owner(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.apps a
    where a.id = p_app_id and a.owner_id = auth.uid()
  );
$$;

create or replace function public.is_app_member(p_app_id uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_app_owner(p_app_id) or exists (
    select 1 from public.app_members m
    where m.app_id = p_app_id and m.user_id = auth.uid()
  );
$$;

drop policy if exists apps_select on public.apps;
create policy apps_select on public.apps for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists apps_insert on public.apps;
create policy apps_insert on public.apps for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists apps_update on public.apps;
create policy apps_update on public.apps for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists apps_delete on public.apps;
create policy apps_delete on public.apps for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists app_members_select on public.app_members;
create policy app_members_select on public.app_members for select to authenticated
  using (user_id = auth.uid() or public.is_app_owner(app_id));

drop policy if exists app_members_write on public.app_members;
create policy app_members_write on public.app_members for all to authenticated
  using (public.is_app_owner(app_id)) with check (public.is_app_owner(app_id));
```

Las políticas de `apps` no incluyen subconsultas; las validaciones de roles viven en `is_app_owner` / `is_app_member` y se reutilizan desde `app_members`, `remote_configs` y demás tablas hijas. Si usaste otros nombres de políticas, ajustá los `DROP POLICY IF EXISTS` antes de crear las nuevas.

## Fase 2 — Panel web (Next.js)
```bash
cd panel
cp .env.example .env.local   # completar valores
npm install
npm run dev
```
Abrí http://localhost:3000, iniciá sesión y registrá una app. El panel muestra `APP_ID` y `API_KEY`.

Vistas: Login, Dashboard (métricas + dispositivos separados Usuario/Desarrollador + Remote Config + mensajes), Detalle de dispositivo (Kill Switch, rol/etiqueta, crashes, sesiones), Gestor de versiones APK, Asistente IA.

## Fase 3 — SDK cliente
- React Native / Expo: `sdk/react-native/appCommand.ts` (copiar a la app e instalar `@react-native-async-storage/async-storage`, `expo-constants`, `expo-device`, `expo-application`).
- Android nativo (Kotlin): `sdk/kotlin/AppCommandClient.kt` (copiar y agregar OkHttp).

Ambos: heartbeat cada 60s + al abrir/cambiar pantalla, registro de crashes, kill switch, verificación de actualización, remote config y comandos/mensajes.

### Uso rápido (Expo)
```ts
import { AppCommandClient } from "./appCommand";
const ac = new AppCommandClient({
  baseUrl: "https://TU-PROYECTO.supabase.co/rest/v1", // o tu panel /api/telemetry
  apiKey: "API_KEY_DE_LA_APP",
  appVersion: "1.3.0",
});
await ac.init();
ac.trackScreen("home");
// en error boundary: ac.logCrash(String(err), err?.stack);
```

## Fase 4 — Despliegue
### Variables (.env.local / Vercel)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (solo servidor)
- `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` (opcional)

### Vercel
```bash
npm run build
# o importar el repo en Vercel, root directory = panel
```

### Notas de seguridad
- `service_role` NUNCA va al cliente/SDK.
- El SDK usa `api_key` y solo puede llamar RPCs de telemetría; no tiene acceso directo a tablas.
- Para promover un dispositivo a `developer`, hacerlo desde el panel (la RPC ignora auto-promoción).
- El bloqueo remoto se aplica en el cliente al recibir `is_blocked=true` en heartbeat (mostrar pantalla ineludible).
