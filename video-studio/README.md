# Video Studio (HD)

Genera videos HD reales (captura en vivo Playwright + composición FFmpeg) para Estudio de Uñas.

## Requisitos
- Node 20+
- Playwright Chromium instalado (`npx playwright install chromium`) 
- `ffmpeg` y `ffprobe` en PATH
- App web local corriendo (`APP_ENV=production npx expo start --web --port 8083` en la raíz) o URL por `--baseUrl`
- Credenciales QA: `QA_EMAIL` + `QA_PASSWORD` (o `video-studio/capture-credentials.json` con `{ "email","password" }`)

## Uso
```bash
npm run render:pilot                 # videos 001-003
node src/render.mjs --from=1 --to=10 --baseUrl=http://localhost:8083
node src/render.mjs --id=video_015 --baseUrl=http://localhost:8083
node src/render.mjs --all --baseUrl=http://localhost:8083
npm run verify                       # ffprobe QC de output/*.mp4
```

## Salida
- Videos: `video-studio/output/video_XXX.mp4` (1080x1920, h264, 60fps, CRF 18)
- Frames/tmp por video: `video-studio/tmp/<id>/` (ignorado por git)
- Catálogo (100 flujos): `video-studio/scripts/catalog.json`
- Resumen de render: `video-studio/output/render-summary.json`

## Notas
- Captura UI real en vivo (no screenshots estáticas). Si una acción no aplica en la UI actual, el paso degrada a espera y el flujo continúa.
- No commitear `capture-credentials.json` ni `.env*`.
