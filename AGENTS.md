This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Lecciones aprendidas (Estudio de Uñas y futuras apps)

- Editar archivos con acentos usando las herramientas `read`/`edit`, nunca `Get-Content -Raw` + `Set-Content` en PowerShell: produjo mojibake y reemplazos `NOTFOUND`.
- Antes de reemplazar una función en `src/db.ts`, leer su bloque completo y verificar que no se pise otra firma. Pasó con `createJob`/`updateJob`; validar con `npx tsc --noEmit`.
- El ejecutable del panel debe generarse en `panel/dist/PanelApps.exe`; `panel/build/` y `panel/*.spec` están ignorados por git.
- `opencode` en Windows: resolver `opencode.cmd`/`opencode.ps1` al `node_modules/opencode-ai/bin/opencode.exe` real; usar `--dir`, `--continue` y `--auto` solo si el CLI los acepta.
- El topic de diagnóstico debe ser idéntico en `panel/app.py` y `src/telemetry.tsx`; los mensajes son anónimos y visibles en ntfy, nunca incluir datos personales.
- No cambiar `version`/`versionCode` ni `runtimeVersion` para enviar OTA a una APK ya instalada. Usar `eas update --environment preview` y verificar con `eas update:list`.
- La clave `anon` es pública por diseño; la `service_role` solo vive en la Edge Function de Supabase. No incluir secretos en `src/config.ts`.
- Tras cada tanda de cambios: `npx tsc --noEmit`, `npx expo lint`, probar los flujos tocados y recién después publicar OTA.
- Toda app con cuentas o datos personales debe tener Política de Privacidad y Términos en `web/`, enlazados en el registro y en Ajustes; incluir diagnóstico anónimo, seguridad/RLS y un canal de baja de datos.
- El dictado por voz usa `expo-speech-recognition`, que es nativo: requiere build nuevo. La OTA del runtime 1.3.0 solo actualiza el JS sobre esa APK; mantener el fallback de escritura si falla el permiso o el servicio.
- Al finalizar cualquier modificación de código o configuración en el proyecto, ejecuta `powershell -ExecutionPolicy Bypass -File scripts/sync-tuc.ps1` para mantener actualizado el respaldo en el pendrive TUC.
- Si una subtarea falla 2 veces o requiere un enfoque distinto, anótala como `[!]` en `TAREAS_PENDIENTES_PARA_IA.md`, termina el resto de tareas posibles y finaliza la ronda actual (máximo 2 intentos por subtarea).
