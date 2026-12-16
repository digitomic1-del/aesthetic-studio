# TODO - Aesthetic Studio + AppCommand Center
- [x] App registrada en AppCommand Center (Aesthetic Studio, android) + API key configurada en app
- [x] Panel: visibilidad apps arreglada (fallback service role + auto-membership) en dashboard/layout/pc/releases/assistant
- [x] App: integración AppCommand (heartbeat/sesión/pantalla/crash) + track por tab (`src/appCommand.ts`, `App.tsx`, `src/telemetry.tsx`)
- [x] App: `sendVoiceCommandToPC` usa config/RPC directo (`src/pcCommands.ts`, `src/config.ts`)
- [x] Dispositivo creador pre-registrado como developer en DB (6984eb5d4ec7b6d3 / S22)
- [x] Verificación: `npx tsc --noEmit` (app) OK; panel build/typecheck OK
- [x] OTA publicada (preview/android, runtime 1.3.0): "AppCommand heartbeat + PC commands" (update a50043d6-d2ea-48b6-9f56-8e78015614cd)
- [ ] Confirmar en dispositivo: abrir app (canal preview) para recibir OTA y enviar heartbeat (quedará online en AppCommand Center)
