# Aesthetic Studio — guía completa (versión 1.3.0)

Todo lo de esta guía usa planes **gratuitos** (Supabase, Cloudflare Pages, Expo/EAS).
Las finanzas, el stock y las clientas siguen **solo en el celular**; en la nube únicamente hay cuentas, turnos publicados, catálogo público y solicitudes.

## Paso 1 — Proyecto en Supabase (gratis)
1. Entrá a https://supabase.com, creá cuenta y un **New project** (anotá la contraseña de la base).
2. En **Project Settings → API** copiá: **Project URL** y la clave **anon public**.
   Nunca uses ni compartas la clave `service_role` (es secreta; la usa solo el servidor).
3. En **SQL Editor → New query** pegá todo `supabase/schema.sql` y tocá **Run**. Crea tablas, RLS, límites y el almacenamiento del catálogo.

## Paso 2 — Login (Authentication)
- **Providers → Email**: dejá activada la confirmación de mail y subí el largo mínimo de contraseña a 8.
- **URL Configuration → Redirect URLs**: agregá `aestheticstudio://auth-callback`.
- **Google** (gratis): en https://console.cloud.google.com → APIs y servicios → Credenciales → *ID de cliente de OAuth* tipo **Aplicación web**.
  En "URI de redireccionamiento autorizados" pegá `https://TU-PROYECTO.supabase.co/auth/v1/callback`.
  Copiá el *Client ID* y *Client secret* en **Supabase → Authentication → Providers → Google** y activalo.
- Opcional (antibot del login): **Authentication → Attack Protection → CAPTCHA** con Cloudflare Turnstile.

## Paso 3 — Función pública de turnos
1. **Edge Functions → Deploy a new function → Via Editor**. Nombre: `public-booking`. Pegá `supabase/functions/public-booking/index.ts`.
2. En los ajustes de esa función **desactivá "Verify JWT"** (la usan clientas sin cuenta) y desplegá.
3. **Edge Functions → Secrets**: agregá `SITE_ORIGIN` = la dirección de tu página de turnos (paso 4). Opcional: `TURNSTILE_SECRET` (clave secreta de Cloudflare Turnstile).

## Paso 4 — Página de turnos para clientas (Cloudflare Pages, gratis)
1. https://dash.cloudflare.com → **Workers & Pages → Create → Pages → Upload assets**.
2. Elegí un nombre de proyecto (ej. `mis-turnos`): tu dirección será `https://mis-turnos.pages.dev`.
3. Antes de subir, ejecutá el paso 5 (así `web/config.js` ya queda completo) y subí la carpeta `web/` (incluye `_headers` con los headers de seguridad).

## Paso 5 — Configurar datos públicos (PowerShell, en la carpeta del proyecto)
```powershell
node scripts/configurar.js https://TU-PROYECTO.supabase.co TU_CLAVE_ANON_PUBLICA https://mis-turnos.pages.dev
```
(Opcional, al final, la clave pública de Turnstile.) El script rechaza la clave `service_role`.

## Paso 6 — Instalar dependencias nuevas
```powershell
npx expo install @react-native-async-storage/async-storage expo-secure-store expo-web-browser expo-linking expo-location expo-clipboard react-native-get-random-values
npm install @supabase/supabase-js react-native-url-polyfill aes-js react-native-qrcode-svg
npm install -D @types/aes-js
```

## Paso 7 — Copiar los archivos, actualizar configuración y generar la app
```powershell
Expand-Archive "$HOME\Downloads\aesthetic-studio.zip" -DestinationPath "$HOME\Downloads\aesthetic-studio-tmp" -Force
Copy-Item "$HOME\Downloads\aesthetic-studio-tmp\aesthetic-studio\*" . -Recurse -Force
node scripts/actualizar-app-json.js
npx tsc --noEmit
git add .
git commit -m "Version 1.3.0"
eas build -p android --profile preview
```
(Repetí el Paso 5 después de copiar, porque copiar pisa `src/config.ts` con la plantilla.)
Esta versión cambia el identificador de la app y agrega código nativo nuevo, por eso se instala como app separada; exportá los datos desde la app anterior y importalos en Aesthetic Studio si querés conservarlos.

## Actualizaciones futuras (solo código)
```powershell
npx tsc --noEmit
eas update --environment preview --message "Qué cambió"
```

## Usuarias existentes
Las instalaciones que ya existían antes de la versión 1.1.0 quedan marcadas como acceso libre (no hace falta registrarse) — no se usa el modelo de celular. Quien instale la app desde cero debe registrarse. Las usuarias libres pueden crear cuenta cuando quieran usar los turnos online.

## Seguridad: qué se hizo con cada punto
| # | Punto | Dónde / cómo |
|---|---|---|
| 1 | Ocultar API key | La clave secreta (`service_role`) solo vive en Supabase (Edge Function). En la app solo va la clave `anon`, pública por diseño. `configurar.js` rechaza la secreta. |
| 2 | Limitar acceso al login | Bloqueo creciente tras 5 intentos fallidos en la app + límites propios de Supabase Auth + mensaje de error genérico. |
| 3 | Purgar secrets de Git | `.gitignore` (claves, .env, keystores). Revisar historial: ver abajo. |
| 4 | Antibot | Honeypot + límite por IP + Cloudflare Turnstile opcional (gratis). |
| 5 | Clave pública de BD | Solo `anon` en la app/web; el acceso real lo decide RLS. |
| 6 | Parametrización | Todas las consultas usan parámetros (SQLite `?`, cliente de Supabase). Sin SQL armado con texto del usuario. |
| 7 | RLS | Activada en todas las tablas; cada administradora solo ve lo suyo. |
| 8 | Validar inputs | En la app, en la función del servidor y en la base (CHECK). |
| 9 | Encriptación | Sesión cifrada con AES-256 (clave en Keystore/Keychain); HTTPS en tránsito; Supabase cifra en reposo. La base local SQLite del celular no está cifrada (queda en el espacio privado de la app). |
| 10 | Escapar contenido | La página arma el DOM con `textContent`; la CSP bloquea scripts inline. |
| 11 | Forzar autenticación | RLS exige sesión; nuevas usuarias no entran sin registrarse. |
| 12 | Restringir subida | Bucket con tope de 25 MB, solo JPG/PNG/WEBP/MP4, y solo en la carpeta propia. |
| 13 | Restringir acceso a registros | RLS por dueña; sin política INSERT pública; el público (anon) no toca tablas. |
| 14 | Recortar respuesta de API | La función pública devuelve solo nombre del negocio, servicios, catálogo y horarios (nunca ids de usuaria, teléfono ni mail). |
| 15 | Manipulación de campos | Permisos por columna: solo se pueden editar nombre, celular, provincia y localidad; las solicitudes solo cambian `status`. |
| 16 | Headers de seguridad | `web/_headers`: CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy. |
| 17 | Cookies de sesión | No hay cookies: la app usa tokens cifrados; la página pública no tiene sesión ni cookies. |
| 18 | HTTPS | Supabase y Cloudflare Pages son solo HTTPS; HSTS activado. |
| 19 | Hasheo de contraseñas | Lo hace Supabase Auth (bcrypt). Nunca se guardan ni ven contraseñas. |
| 20 | Escaneo de dependencias | `npm audit --omit=dev` antes de cada build. |

**Revisar secrets en el historial de Git (PowerShell):**
```powershell
git rev-list --all | ForEach-Object { git grep -n -I -E "service_role|PRIVATE KEY|sk_live" $_ }
```
Si aparece algo, cambiá esa clave en su servicio (rotarla) antes de seguir.

## Velocidad y carga
Base de datos con índices, consultas con límite, respuesta pública pequeña y sin caché sensible, límites por IP y por negocio contra saturación, y la infraestructura de Supabase/Cloudflare escala sola. En el plan gratuito hay topes (por ejemplo 500 MB de base y 1 GB de archivos): para muchos clientes conviene el plan pago más adelante.

## Límites conocidos (por ser todo gratis)
- El celular **no se verifica por SMS** (los SMS son pagos): se valida el formato argentino, pero no que sea tuyo.
- La confirmación por WhatsApp se envía con un toque desde tu WhatsApp (mensaje ya redactado); WhatsApp automático requiere la API paga.
- Los avisos de nuevas solicitudes aparecen al abrir la app y se refrescan cada 30 s; no hay notificación push con la app cerrada.
- No incluye "olvidé mi contraseña" ni la versión para iPhone (requiere cuenta de Apple Developer, paga).
