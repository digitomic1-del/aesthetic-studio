# Plan Brag — Aesthetic Studio

Metodología aplicada según `/brag` (latent-spaces/brag) y HyperFrames.
Video final: `C:\Users\W10 GPT\Desktop\Aesthetic_Studio_Brag.mp4` (1080x1920, 20.0 s, H.264 + AAC).
Proyecto editable: `scripts/brag-video/composition/index.html`.

## 1. Qué es la app
Aesthetic Studio es una aplicación para administrar tu estudio de belleza y uñas: agenda de turnos, servicios, catálogo y solicitudes de reserva online.

## 2. Claim más impactante
«Con Mercado Pago la seña se confirma sola y el turno se reserva al instante. Alias/efectivo no se verifica automáticamente.»
Complemento de cierre: «Guardá este enlace: desde ahí podés reprogramar o cancelar sin llamar.»

## 3. Gancho visual
- Wordmark: `AESTHETIC` en `#F3EBE3` + `STUDIO` en `#D89AAC`, `letter-spacing: 3` (`src/App.tsx`).
- Paleta exacta (`src/theme.ts`, `web/style.css`): fondo `#181416`, tarjeta `#221D20`, borde `#3D363A`, texto `#F3EBE3`, secundario `#CFC1B6`, acento `#D89AAC`, acento oscuro `#C48396`, azul `#8AAFCB`, ok `#86BFA8`, gradiente radial `#3A2A30 → #181416`.
- Tipografía: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- Visual más fuerte: bloque QR blanco de alto contraste sobre ciruela oscuro (`src/screens/Booking.tsx`), más las tarjetas de agenda y el portal público.

## 4. UI real a mostrar
1. Entrada: wordmark `AESTHETIC STUDIO` + `Agenda` (`src/App.tsx`, `src/screens/Jobs.tsx`).
2. Acción clave: `Turnos online` → QR/enlace + `Conectar Mercado Pago` (`src/screens/Booking.tsx`).
3. Resultado: portal público `Elegí el día y horario` → `Confirmar reserva` → `Listo` + enlace de autogestión (`web/app.js`, `panel/src/app/reservar/[slug]/BookingPortal.tsx`), y ficha técnica (`src/screens/Clients.tsx`).

## 5. Duración mínima satisfactoria
20 s: 5 escenas de 4 s permiten mostrar entrada → agenda → QR/seña → portal → ficha/CTA sin apretar la lectura. Un corte de 15 s se logra eliminando la escena de ficha técnica.

## 6. Tono y dirección creativa
Preset: `polished`. Dirección: «cápsula editorial cálida y premium, con voseo rioplatense, ciruela oscuro y rosa empolvado». Sin datos reales de clientas: los nombres en pantalla son ficcionales (`Sofía M.`, `Valentina R.`, `Camila G.`).

## 7. Audio
Cama lo-fi cálida determinista generada por `scripts/brag-video/make_audio.py` (`composition/audio/bed.wav`): acordes Am9 → Fmaj7 → Cmaj7/G → Fmaj7 → Am9, pulsos suaves y chimes en cortes de escena; fade-in 0.6 s, fade-out 1.0 s. Sin voz ni permisos de micrófono.

## 8. Copy para compartir
Ver `scripts/brag-video/share-copy.txt`.

## 9. Recorrido de uso (2–3 beats)
1. `AESTHETIC STUDIO` → `Agenda` con turnos, precios y `Completar y cobrar`.
2. `Turnos online` → QR/link + `Con Mercado Pago la seña se confirma sola`.
3. Portal público → `Elegí el día y horario`, `Confirmar reserva`, `Listo`, y autogestión «sin llamar»; ficha técnica sincronizada.

## Storyboard (20 s)
| Tiempo | Escena | Texto clave |
| --- | --- | --- |
| 0–4 s | Hook | `AESTHETIC / STUDIO` · «Tu estudio de uñas en un solo lugar.» · «Turnos online, seña automática y ficha técnica de cada clienta.» |
| 4–8 s | Agenda | `01 · AGENDA` · «Cada turno, bajo control.» · Esmaltado semipermanente / Nail art personalizado / Retiro y mantenimiento · `Completar y cobrar` |
| 8–12 s | Turnos online | `02 · TURNOS ONLINE` · «Compartí tu link. El turno se reserva solo.» · QR · «La seña se confirma sola.» |
| 12–16 s | Portal público | `03 · PORTAL PÚBLICO` · «Sin llamadas. Sin idas y vueltas.» · 1 Elegí el día y horario / 2 Confirmar reserva / 3 Listo · «Reprogramá o cancelá sin llamar.» |
| 16–20 s | Cierre | `04 · FICHA TÉCNICA` · `AESTHETIC / STUDIO` · «Notas técnicas, alergias y evolución de cada sesión, siempre a mano.» · `Tu estudio, en el celular` · `aestheticstudio.pages.dev` |

## Reproducción
```powershell
$env:HYPERFRAMES_NO_TELEMETRY='1'
$env:HYPERFRAMES_BROWSER_PATH='C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
cd scripts\brag-video\composition
npx --yes hyperframes@latest check
npx --yes hyperframes@latest render -o "C:\Users\W10 GPT\Desktop\Aesthetic_Studio_Brag.mp4" --workers 2 --quality looks
```
Revisión de salida: `ffprobe` confirma `1080x1920`, `h264`, `aac`, `20.000000 s`.

## Privacidad
No se incluyen claves, tokens, correos reales ni nombres reales de clientas; todo dato visible es ficcional o copy del propio repositorio.
