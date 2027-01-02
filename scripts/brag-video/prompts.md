# Prompts y comandos Brag

## InstalaciÃ³n del skill `/brag` en Claude Code
```shell
/plugin marketplace add latent-spaces/brag
/plugin install brag@brag
```
Luego, dentro de `C:\Users\W10 GPT\proyectos\estudio-unas`:
```text
/brag
```

## Prompt maestro (si se regenera desde el cÃ³digo)
```text
/brag --voice
HacÃ© un video vertical de 20 segundos para Aesthetic Studio, en espaÃ±ol rioplatense.
Tono: editorial cÃ¡lido y premium, sin corporativo.
Paleta: fondo #181416, tarjeta #221D20, rosa empolvado #D89AAC, texto #F3EBE3.
MostrÃ¡ el recorrido real: Agenda -> Turnos online con QR y seÃ±a automÃ¡tica con Mercado Pago -> portal pÃºblico "ElegÃ­ el dÃ­a y horario / Confirmar reserva / Listo / sin llamar" -> ficha tÃ©cnica.
CerrÃ¡ con wordmark AESTHETIC STUDIO y aesthetic-studio-pc.vercel.app.
UsÃ¡ nombres ficcionales de clientas y no incluyas claves, correos ni datos reales.
```

## Ajustes de estilo (prompts opcionales)
- Â«MÃ¡s minimalista y limpio, animaciones suaves, estilo Apple, foco en QR y confirmaciÃ³n de seÃ±a.Â»
- Â«CortÃ¡ a 15 segundos eliminando la escena de ficha tÃ©cnica.Â»
- Â«AgregÃ¡ voz en off en espaÃ±ol neutro con `--voice`, manteniendo la cama musical tenue.Â»
- `/brag-slim` para iteraciones rÃ¡pidas; `--full` o `--voice` fuerza el flujo completo.

## Alternativa web sin CLI
Pegar `https://aesthetic-studio-pc.vercel.app` en `https://letsbrag.app/`.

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

