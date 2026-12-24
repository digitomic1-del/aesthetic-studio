from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

from spec import AUDIO, scene_lengths

SR = 44100
DUR = 45.0
N = int(SR * DUR)
OUT = Path(__file__).resolve().parent / "audio"


def generate_bed(idx: int) -> Path:
    cfg = AUDIO[idx]
    t = np.arange(N, dtype=np.float64) / SR
    left = np.zeros(N, dtype=np.float64)
    right = np.zeros(N, dtype=np.float64)
    chords = cfg["chords"]
    bright = cfg["bright"]
    beat_sec = 60.0 / cfg["bpm"]
    seg_len = DUR / len(chords)

    for ci, freqs in enumerate(chords):
        start = ci * seg_len
        end = (ci + 1) * seg_len
        i0, i1 = int(start * SR), int(end * SR)
        local = t[i0:i1] - start
        env = np.minimum(1.0, local / 0.45) * np.minimum(1.0, (end - start - local) / 0.7)
        env = np.clip(env, 0.0, 1.0)
        pad = np.zeros_like(local)
        for k, f in enumerate(freqs):
            amp = 0.052 / (1 + k * 0.32)
            pad += amp * np.sin(2 * np.pi * f * local + k * 0.37 + ci * 0.4)
            pad += 0.011 * bright * np.sin(2 * np.pi * f * 2 * local + k * 0.2)
        pad *= env * (0.86 + 0.14 * np.sin(2 * np.pi * (cfg["bpm"] / 120.0) * local))
        left[i0:i1] += pad
        right[i0:i1] += pad * 0.92 + 0.006 * env * np.sin(2 * np.pi * freqs[-1] * 1.003 * local)
        bass = 0.045 * np.sin(2 * np.pi * (freqs[0] / 2) * local) * env
        left[i0:i1] += bass
        right[i0:i1] += bass

    beat = 0.5
    while beat < DUR - 0.4:
        i0 = int(beat * SR)
        i1 = min(N, i0 + int(0.075 * SR))
        local = np.arange(i1 - i0, dtype=np.float64) / SR
        tick = 0.038 * np.exp(-local * 58) * np.sin(2 * np.pi * (740 + idx * 70) * local)
        left[i0:i1] += tick
        right[i0:i1] += tick
        beat += beat_sec

    boundaries = np.cumsum([0.0] + scene_lengths(idx % 10))
    for b in boundaries:
        if b <= 0 or b >= DUR - 0.6:
            continue
        i0 = int(b * SR)
        i1 = min(N, i0 + int(0.42 * SR))
        local = np.arange(i1 - i0, dtype=np.float64) / SR
        chord = chords[int(b / seg_len) % len(chords)]
        hi = chord[-1] * 2
        chime = 0.055 * np.exp(-local * 11) * (
            np.sin(2 * np.pi * hi * local) + 0.45 * np.sin(2 * np.pi * hi * 1.5 * local)
        )
        left[i0:i1] += chime
        right[i0:i1] += chime * 0.96

    fade = np.minimum(1.0, t / 0.6) * np.minimum(1.0, (DUR - t) / 1.2)
    left = np.clip(left * fade, -0.95, 0.95)
    right = np.clip(right * fade, -0.95, 0.95)
    stereo = np.stack([left, right], axis=1)
    pcm = (stereo * 32767).astype("<i2")
    path = OUT / f"bed_{idx}.wav"
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return path


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for idx in range(len(AUDIO)):
        p = generate_bed(idx)
        print("wrote", p.name, p.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
