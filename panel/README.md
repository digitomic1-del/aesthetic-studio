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
