This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed - do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt - an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add - resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npm run verify:all          # VERIFICACIÓN INTEGRAL OBLIGATORIA (App + Panel + Prod Health + Supabase)
```

**Regla obligatoria:** Corre siempre `npm run verify:all` antes de dar por terminada cualquier modificación en el panel, la app o Supabase.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` - every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) - no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand - configure native behavior in `app.json` and config plugins.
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


---

﻿# AGENTS.md (Reglas Inquebrantables de Ingeniería)

Estas reglas aplican a **toda sesión futura** en este repositorio (App Expo/RN, Web/Landing, AppCommand Center Next.js, APIs/Edge Functions/Webhooks, SQL Supabase).

## 1) Contexto obligatorio entre sesiones
- Antes de planificar o editar código en una sesión nueva, leer siempre `ARCHITECTURE_LOG.md` y revisar los últimos commits/migraciones para conectar la tarea con lo ya construido.
- Prohibido tratar problemas como casos aislados. Toda decisión debe considerar el impacto en el ecosistema completo.

## 2) Fuente única de verdad (Single Source of Truth)
- Jamás crear ni mantener campos sueltos, precios globales, textos hardcodeados o flags duplicados que compitan con las tablas maestras.
- **Planes (`app_plans`)** son la única fuente de verdad para: nombre comercial, precio, moneda, duración (`duration_days`), límites/capacidades del plan y beneficios.
- **Configuración global de AppCommand Center** (`apps` / `panel_membership_config` según corresponda al flujo) es la única fuente de verdad para: días de prueba gratis, branding y parámetros operativos.
- La app/panel/web deben leer estos valores dinámicamente; no hardcodear “7 días gratis”, precios fijos ni duraciones.

## 3) Evaluación de falencias, valencias e impacto cruzado
- Antes de modificar un archivo, identificar qué ya funciona bien (**valencias**) y protegerlo con cero regresiones.
- Auditar impacto cruzado en: **App + Web + AppCommand Center + Backend/Webhooks + SQL/RLS/triggers**.
- No romper flujos existentes (auth email/pass, booking, agenda, sync, RLS, webhooks de depósitos).

## 4) Cero cabos sueltos (End-to-End real)
- Prohibido dejar botones sin lógica conectada, `try/catch` silenciosos que oculten errores reales, placeholders o flujos a mitad de camino.
- Los errores visibles al usuario/admin deben ser claros y reales (especialmente pagos/configuración MP).
- Todo cambio debe compilar/lint/typecheck limpio según el proyecto.

## 5) Verificación y actualización de bitácora
- No dar una tarea por terminada sin verificación real (typecheck/lint/build/tests según corresponda).
- Al cerrar cada tarea relevante, actualizar `ARCHITECTURE_LOG.md` con: decisiones, tablas/columnas afectadas, endpoints/flujos conectados, riesgos/config externa pendiente.

## 6) Reglas operativas del repo
- Respetar también las instrucciones de `TODO.md`/flujo de trabajo del proyecto cuando existan.
- No ejecutar comandos destructivos ni exponer secretos. No commitear secrets.
- Para Supabase: migraciones idempotentes (`ADD COLUMN IF NOT EXISTS`, constraints/índices seguros), sin borrar datos ni romper RLS/triggers existentes.

## ESTÁNDAR DE CALIDAD VISUAL, UI Y MULTIMEDIA (CERO RESULTADOS AMATEUR)
- Queda terminantemente prohibido entregar videos compuestos por imágenes congeladas, baja resolución o texto borroso/pixelado.
- Todo material audiovisual generado por código debe producirse mediante grabación real de la interfaz en vivo a 1080p con alta densidad de píxeles (**Playwright**) y/o composición vectorial HD (**Remotion / FFmpeg** con CRF <= 18 y 60fps), con auto-auditoría técnica (`ffprobe`) antes de entregar.
- Cuando se pidan múltiples piezas (ej. 100 videos), cada pieza debe tener un guion, escenario de datos y recorrido de pantallas genuinamente distintos.
- Antes de entregar videos: verificar resolución/fps/duración/flujo continuo (sin congelamientos) y corregir automáticamente si falla.

## CRITERIO GLOBAL DE PRODUCTO (OBLIGATORIO EN TODAS LAS SESIONES)
- Toda nueva función/ajuste debe quedar funcional de punta a punta en: **celular + PC + web admin + backend/Supabase + webhooks + permisos/RLS + sync/realtime + estados vacíos/errores + typecheck/lint/build**. No se considera "listo" si solo funciona en una capa.
- **SSOT (fuente única de verdad):** `app_plans` define precios/moneda/duración/beneficios/capacidades. `apps` + `panel_membership_config` definen trial global/flags comerciales. Prohibido hardcodear precios, días de prueba o duplicar campos en UI/backend.
- **Membresías/planes:** toda activación manual admin = 0 días + `pending_payment` (sin acceso hasta pago confirmado), salvo override explícito. Trial global configurable (0 = sin trial). Paywall/upgrade siempre muestra planes reales desde DB.
- **Mercado Pago:** checkout y webhook deben ser plan-aware (`plan_code/plan_id`), validar monto/moneda/credenciales, manejar one-time y débito automático, registrar errores reales (nunca silenciosos), acreditar acceso por `duration_days` del plan y extender vigencia en upgrades/renovaciones. Sin webhooks/credenciales/URLs reales configuradas no se declara cobro E2E cerrado.
- **Historial/auditoría:** toda alta, inicio de trial, activación/reset admin, pago aprobado/rechazado/pendiente, cambio/upgrade de plan y expiración relevante debe quedar registrada con fecha/hora, origen y detalle.
- **Release gate:** antes de cerrar una tarea ejecutar verificación técnica (typecheck/lint/build) y smoke E2E del flujo tocado; actualizar `ARCHITECTURE_LOG.md` con decisiones, SQL/acciones/config externa pendiente.

- **Historial de Fases (ROADMAP_FASES.md):** Consultar siempre ROADMAP_FASES.md junto con ARCHITECTURE_LOG.md al iniciar nuevas mejoras (Fase 4+) para construir sobre las capacidades ya creadas.
