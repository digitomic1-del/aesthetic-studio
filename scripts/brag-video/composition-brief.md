# Composition Brief — Aesthetic Studio Brag

- Formato: 1080x1920 (portrait), 30 fps, 20 s, H.264 + AAC.
- Fondo: `radial-gradient(circle at 18% 0%, #3A2A30 0, #181416 48%)` sobre `#181416`.
- Tarjetas: `linear-gradient(160deg, #2A2328, #221D20)` con borde `#3D363A`, radio 36 px.
- Texto: `#F3EBE3`; secundario `#CFC1B6`; acento `#D89AAC` / `#C48396`; estado ok `#86BFA8`; enlace `#8AAFCB`.
- Tipografía: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`.
- Movimiento: timeline GSAP única pausada en `window.__timelines["main"]`, `data-start`/`data-duration` por escena, entradas `power3.out` con stagger 0.09 s, barra de progreso lineal 20 s. Sin `Date.now()`, sin `Math.random()`, sin fetches.
- Audio: `audio/bed.wav` generado con `make_audio.py` (NumPy + `wave`), 20 s estéreo 44.1 kHz, `data-volume="0.9"`, `data-fade-in="0.6"`, `data-fade-out="1.0"`.
- Verificación: `hyperframes check` → 0 errores; contraste WCAG AA 37/37; advertencias menores de safe zone en bordes derechos (TikTok/Shorts) sin impacto en legibilidad central.
