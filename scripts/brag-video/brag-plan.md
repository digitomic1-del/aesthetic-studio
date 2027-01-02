# Plan Brag â€” Aesthetic Studio

MetodologÃ­a aplicada segÃºn `/brag` (latent-spaces/brag) y HyperFrames.
Video final: `C:\Users\W10 GPT\Desktop\Aesthetic_Studio_Brag.mp4` (1080x1920, 20.0 s, H.264 + AAC).
Proyecto editable: `scripts/brag-video/composition/index.html`.

## 1. QuÃ© es la app
Aesthetic Studio es una aplicaciÃ³n para administrar tu estudio de belleza y uÃ±as: agenda de turnos, servicios, catÃ¡logo y solicitudes de reserva online.

## 2. Claim mÃ¡s impactante
Â«Con Mercado Pago la seÃ±a se confirma sola y el turno se reserva al instante. Alias/efectivo no se verifica automÃ¡ticamente.Â»
Complemento de cierre: Â«GuardÃ¡ este enlace: desde ahÃ­ podÃ©s reprogramar o cancelar sin llamar.Â»

## 3. Gancho visual
- Wordmark: `AESTHETIC` en `#F3EBE3` + `STUDIO` en `#D89AAC`, `letter-spacing: 3` (`src/App.tsx`).
- Paleta exacta (`src/theme.ts`, `web/style.css`): fondo `#181416`, tarjeta `#221D20`, borde `#3D363A`, texto `#F3EBE3`, secundario `#CFC1B6`, acento `#D89AAC`, acento oscuro `#C48396`, azul `#8AAFCB`, ok `#86BFA8`, gradiente radial `#3A2A30 â†’ #181416`.
- TipografÃ­a: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- Visual mÃ¡s fuerte: bloque QR blanco de alto contraste sobre ciruela oscuro (`src/screens/Booking.tsx`), mÃ¡s las tarjetas de agenda y el portal pÃºblico.

## 4. UI real a mostrar
1. Entrada: wordmark `AESTHETIC STUDIO` + `Agenda` (`src/App.tsx`, `src/screens/Jobs.tsx`).
2. AcciÃ³n clave: `Turnos online` â†’ QR/enlace + `Conectar Mercado Pago` (`src/screens/Booking.tsx`).
3. Resultado: portal pÃºblico `ElegÃ­ el dÃ­a y horario` â†’ `Confirmar reserva` â†’ `Listo` + enlace de autogestiÃ³n (`web/app.js`, `panel/src/app/reservar/[slug]/BookingPortal.tsx`), y ficha tÃ©cnica (`src/screens/Clients.tsx`).

## 5. DuraciÃ³n mÃ­nima satisfactoria
20 s: 5 escenas de 4 s permiten mostrar entrada â†’ agenda â†’ QR/seÃ±a â†’ portal â†’ ficha/CTA sin apretar la lectura. Un corte de 15 s se logra eliminando la escena de ficha tÃ©cnica.

## 6. Tono y direcciÃ³n creativa
Preset: `polished`. DirecciÃ³n: Â«cÃ¡psula editorial cÃ¡lida y premium, con voseo rioplatense, ciruela oscuro y rosa empolvadoÂ». Sin datos reales de clientas: los nombres en pantalla son ficcionales (`SofÃ­a M.`, `Valentina R.`, `Camila G.`).

## 7. Audio
Cama lo-fi cÃ¡lida determinista generada por `scripts/brag-video/make_audio.py` (`composition/audio/bed.wav`): acordes Am9 â†’ Fmaj7 â†’ Cmaj7/G â†’ Fmaj7 â†’ Am9, pulsos suaves y chimes en cortes de escena; fade-in 0.6 s, fade-out 1.0 s. Sin voz ni permisos de micrÃ³fono.

## 8. Copy para compartir
Ver `scripts/brag-video/share-copy.txt`.

## 9. Recorrido de uso (2â€“3 beats)
1. `AESTHETIC STUDIO` â†’ `Agenda` con turnos, precios y `Completar y cobrar`.
2. `Turnos online` â†’ QR/link + `Con Mercado Pago la seÃ±a se confirma sola`.
3. Portal pÃºblico â†’ `ElegÃ­ el dÃ­a y horario`, `Confirmar reserva`, `Listo`, y autogestiÃ³n Â«sin llamarÂ»; ficha tÃ©cnica sincronizada.

## Storyboard (20 s)
| Tiempo | Escena | Texto clave |
| --- | --- | --- |
| 0â€“4 s | Hook | `AESTHETIC / STUDIO` Â· Â«Tu estudio de uÃ±as en un solo lugar.Â» Â· Â«Turnos online, seÃ±a automÃ¡tica y ficha tÃ©cnica de cada clienta.Â» |
| 4â€“8 s | Agenda | `01 Â· AGENDA` Â· Â«Cada turno, bajo control.Â» Â· Esmaltado semipermanente / Nail art personalizado / Retiro y mantenimiento Â· `Completar y cobrar` |
| 8â€“12 s | Turnos online | `02 Â· TURNOS ONLINE` Â· Â«CompartÃ­ tu link. El turno se reserva solo.Â» Â· QR Â· Â«La seÃ±a se confirma sola.Â» |
| 12â€“16 s | Portal pÃºblico | `03 Â· PORTAL PÃšBLICO` Â· Â«Sin llamadas. Sin idas y vueltas.Â» Â· 1 ElegÃ­ el dÃ­a y horario / 2 Confirmar reserva / 3 Listo Â· Â«ReprogramÃ¡ o cancelÃ¡ sin llamar.Â» |
| 16â€“20 s | Cierre | `04 Â· FICHA TÃ‰CNICA` Â· `AESTHETIC / STUDIO` Â· Â«Notas tÃ©cnicas, alergias y evoluciÃ³n de cada sesiÃ³n, siempre a mano.Â» Â· `Tu estudio, en el celular` Â· `aesthetic-studio-pc.vercel.app` |

## ReproducciÃ³n
```powershell
$env:HYPERFRAMES_NO_TELEMETRY='1'
$env:HYPERFRAMES_BROWSER_PATH='C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
cd scripts\brag-video\composition
npx --yes hyperframes@latest check
npx --yes hyperframes@latest render -o "C:\Users\W10 GPT\Desktop\Aesthetic_Studio_Brag.mp4" --workers 2 --quality looks
```
RevisiÃ³n de salida: `ffprobe` confirma `1080x1920`, `h264`, `aac`, `20.000000 s`.

## Privacidad
No se incluyen claves, tokens, correos reales ni nombres reales de clientas; todo dato visible es ficcional o copy del propio repositorio.

