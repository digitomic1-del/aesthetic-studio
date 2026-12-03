# Estudio de Uñas — app Android (Expo + TypeScript)

## 1. Crear el proyecto e instalar dependencias (una sola vez)

Requisitos: Node 20+ y una cuenta gratuita en https://expo.dev

```bash
# 1) Proyecto base
npx create-expo-app@latest estudio-unas --template blank-typescript
cd estudio-unas

# 2) Copiá encima los archivos de este paquete (App.tsx, app.json, eas.json y la carpeta src/)

# 3) Dependencias (expo install elige las versiones compatibles con tu SDK)
npx expo install expo-sqlite expo-file-system expo-image-picker expo-updates @react-native-community/datetimepicker react-native-svg react-native-safe-area-context
npm install lucide-react-native

# 4) Verificar TypeScript
npx tsc --noEmit
```

Para probar en el celular antes de generar el APK: `npx expo start` (usar un development build; las
actualizaciones OTA solo se activan en la app instalada).

Nota PowerShell: si dice que la ejecución de scripts está deshabilitada, correr una vez:
`Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

## 2. Generar el APK inicial

```bash
npm install -g eas-cli
eas login
eas init                       # vincula el proyecto a tu cuenta
eas update:configure           # agrega updates.url y runtimeVersion a app.json
eas build -p android --profile preview
```
Al terminar, EAS te da un link para descargar el `.apk` e instalarlo en el celular.
(El perfil `preview` usa el canal `preview`; `production` usa el canal `production`.)

## 3. Publicar actualizaciones desde tu PC

```bash
eas update --channel preview --message "Descripción del cambio"
```
Al abrir la app con internet aparece el aviso "Hay una nueva actualización disponible" con el botón
"Actualizar ahora" (también en Balance → engranaje → Ajustes → Buscar actualizaciones).

Importante: `eas update` solo cambia código JavaScript/TypeScript. Si agregás una librería nativa o cambiás
permisos en `app.json`, hay que generar un APK nuevo.
