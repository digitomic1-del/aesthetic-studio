# Prompts y comandos Brag

## Instalación del skill `/brag` en Claude Code
```shell
/plugin marketplace add latent-spaces/brag
/plugin install brag@brag
```
Luego, dentro de `C:\Users\W10 GPT\proyectos\estudio-unas`:
```text
/brag
```

## Prompt maestro (si se regenera desde el código)
```text
/brag --voice
Hacé un video vertical de 20 segundos para Aesthetic Studio, en español rioplatense.
Tono: editorial cálido y premium, sin corporativo.
Paleta: fondo #181416, tarjeta #221D20, rosa empolvado #D89AAC, texto #F3EBE3.
Mostrá el recorrido real: Agenda -> Turnos online con QR y seña automática con Mercado Pago -> portal público "Elegí el día y horario / Confirmar reserva / Listo / sin llamar" -> ficha técnica.
Cerrá con wordmark AESTHETIC STUDIO y aestheticstudio.pages.dev.
Usá nombres ficcionales de clientas y no incluyas claves, correos ni datos reales.
```

## Ajustes de estilo (prompts opcionales)
- «Más minimalista y limpio, animaciones suaves, estilo Apple, foco en QR y confirmación de seña.»
- «Cortá a 15 segundos eliminando la escena de ficha técnica.»
- «Agregá voz en off en español neutro con `--voice`, manteniendo la cama musical tenue.»
- `/brag-slim` para iteraciones rápidas; `--full` o `--voice` fuerza el flujo completo.

## Alternativa web sin CLI
Pegar `https://aestheticstudio.pages.dev` en `https://letsbrag.app/`.

## Comandos locales ya ejecutados
```powershell
$env:HYPERFRAMES_NO_TELEMETRY='1'
$env:HYPERFRAMES_BROWSER_PATH='C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
cd scripts\brag-video
python make_audio.py
cd composition
npx --yes hyperframes@latest check
npx --yes hyperframes@latest render -o "C:\Users\W10 GPT\Desktop\Aesthetic_Studio_Brag.mp4" --workers 2 --quality looks
```
