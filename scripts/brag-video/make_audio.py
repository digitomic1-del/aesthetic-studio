import math, wave, struct
import numpy as np
from pathlib import Path

out = Path(__file__).parent / "composition" / "audio"
out.mkdir(parents=True, exist_ok=True)
sr = 44100
dur = 20.0
n = int(sr * dur)
t = np.arange(n, dtype=np.float64) / sr
left = np.zeros(n, dtype=np.float64)
right = np.zeros(n, dtype=np.float64)

chords = [
    (0, 4, [220.00, 261.63, 329.63, 392.00, 493.88]),
    (4, 8, [174.61, 220.00, 261.63, 329.63, 440.00]),
    (8, 12, [196.00, 261.63, 329.63, 392.00, 493.88]),
    (12, 16, [174.61, 220.00, 293.66, 349.23, 440.00]),
    (16, 20, [220.00, 261.63, 329.63, 392.00, 523.25]),
]

for start, end, freqs in chords:
    i0, i1 = int(start * sr), int(end * sr)
    local = t[i0:i1] - start
    env = np.minimum(1.0, local / 0.55) * np.minimum(1.0, (end - start - local) / 0.75)
    env = np.clip(env, 0.0, 1.0)
    pad = np.zeros_like(local)
    for k, f in enumerate(freqs):
        amp = 0.055 / (1 + k * 0.35)
        pad += amp * np.sin(2 * np.pi * f * local + k * 0.4)
        pad += 0.012 * np.sin(2 * np.pi * f * 2 * local)
    pad *= env * (0.85 + 0.15 * np.sin(2 * np.pi * 0.6 * local))
    left[i0:i1] += pad
    right[i0:i1] += pad * 0.93 + 0.006 * env * np.sin(2 * np.pi * freqs[-1] * 1.003 * local)

for beat in [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5]:
    i0 = int(beat * sr)
    i1 = min(n, i0 + int(0.09 * sr))
    local = np.arange(i1 - i0, dtype=np.float64) / sr
    click = 0.05 * np.exp(-local * 55) * np.sin(2 * np.pi * 880 * local)
    left[i0:i1] += click
    right[i0:i1] += click

for beat in [4.0, 8.0, 12.0, 16.0]:
    i0 = int(beat * sr)
    i1 = min(n, i0 + int(0.35 * sr))
    local = np.arange(i1 - i0, dtype=np.float64) / sr
    chime = 0.075 * np.exp(-local * 12) * (
        np.sin(2 * np.pi * 659.25 * local) + 0.6 * np.sin(2 * np.pi * 987.77 * local)
    )
    left[i0:i1] += chime
    right[i0:i1] += chime

fade = np.minimum(1.0, t / 0.8) * np.minimum(1.0, (dur - t) / 1.2)
left = np.clip(left * fade, -0.95, 0.95)
right = np.clip(right * fade, -0.95, 0.95)

stereo = np.stack([left, right], axis=1)
pcm = (stereo * 32767).astype("<i2")
with wave.open(str(out / "bed.wav"), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(sr)
    w.writeframes(pcm.tobytes())
print("wrote", out / "bed.wav", "bytes", (out / "bed.wav").stat().st_size)
