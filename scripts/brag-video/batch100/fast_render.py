from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from generate_html import render_html, write_catalog_csv
from render_100 import BROWSER, DEST, FFMPEG, FFPROBE, LOG, ROOT, WORK, log, prepare, valid
from spec import all_rows

CACHE = ROOT / "cache"
TMP = ROOT / "tmp"


def find_puppeteer_core() -> str:
    base = Path(r"C:\Users\W10 GPT\AppData\Local\npm-cache\_npx")
    hits = sorted(base.glob("*/node_modules/puppeteer-core"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not hits:
        raise RuntimeError("puppeteer-core no encontrado en caché npx")
    return str(hits[0])


def capture_batch(indices: list[int], rows: list[dict], node_exe: str = "C:/Program Files/nodejs/node.exe") -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = []
    for i in indices:
        row = rows[i - 1]
        cum = 0.0
        for s, dur in enumerate(row["scene_lengths"]):
            out = f"v{i:03d}_s{s:02d}.png"
            if not (CACHE / out).exists():
                seek = cum + min(1.35, dur * 0.38)
                jobs.append({"video": i, "scene": s, "seek": round(seek, 3), "out": out})
            cum += dur
    if not jobs:
        return
    spec_file = TMP / "capture_jobs.json"
    spec_file.write_text(json.dumps(jobs), encoding="utf-8")
    cmd = [node_exe, str(ROOT / "capture_scenes.mjs"), find_puppeteer_core(), str(WORK), str(CACHE), str(spec_file)]
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    res = subprocess.run(cmd, cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=1800)
    if res.returncode != 0:
        log(f"ERROR captura: {(res.stderr or res.stdout)[-800:]}")
        sys.exit(1)


def assemble(i: int, rows: list[dict], crf: int = 22, preset: str = "veryfast") -> Path:
    row = rows[i - 1]
    out = DEST / row["nombre_archivo"]
    if out.exists():
        out.unlink()
    lengths = row["scene_lengths"]
    fps = 30
    cmd = [FFMPEG, "-y", "-v", "error"]
    for s, dur in enumerate(lengths):
        cmd += ["-loop", "1", "-t", f"{dur:.3f}", "-i", str(CACHE / f"v{i:03d}_s{s:02d}.png")]
    bed = WORK / "audio" / f"bed_{row['audio_idx']}.wav"
    cmd += ["-i", str(bed)]

    filters = []
    for s, dur in enumerate(lengths):
        frames = int(round(dur * fps))
        pan = 0.5 if s % 2 == 0 else 0.35
        filters.append(
            f"[{s}:v]zoompan=z='min(zoom+0.00016,1.045)':"
            f"x='(iw-iw/zoom)*{pan}':y='(ih-ih/zoom)*0.5':"
            f"d={frames}:s=1080x1920:fps={fps},setsar=1,format=yuv420p[v{s}]"
        )
    concat_in = "".join(f"[v{s}]" for s in range(len(lengths)))
    filters.append(f"{concat_in}concat=n={len(lengths)}:v=1:a=0[vout]")
    audio_idx = len(lengths)
    cmd += [
        "-filter_complex", ";".join(filters),
        "-map", "[vout]", "-map", f"{audio_idx}:a",
        "-c:v", "libx264", "-preset", preset, "-crf", str(crf), "-pix_fmt", "yuv420p",
        "-r", str(fps), "-c:a", "aac", "-b:a", "160k", "-t", "45.0",
        "-movflags", "+faststart", str(out),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if res.returncode != 0:
        log(f"#{i:03d} ERROR ffmpeg: {res.stderr[-800:]}")
        if out.exists():
            out.unlink()
        return out
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="start", type=int, default=1)
    ap.add_argument("--to", dest="end", type=int, default=100)
    ap.add_argument("--crf", type=int, default=22)
    ap.add_argument("--preset", default="veryfast")
    ap.add_argument("--capture-only", action="store_true")
    ap.add_argument("--assemble-only", action="store_true")
    args = ap.parse_args()

    rows = all_rows()
    if not args.assemble_only:
        prepare(rows, half=False)
    else:
        DEST.mkdir(parents=True, exist_ok=True)
        CACHE.mkdir(parents=True, exist_ok=True)
    write_catalog_csv(DEST, rows)

    indices = list(range(max(1, args.start), min(100, args.end) + 1))
    if not args.assemble_only:
        t0 = time.time()
        log(f"CAPTURA inicio {indices[0]}..{indices[-1]}")
        capture_batch(indices, rows)
        log(f"CAPTURA lista ({time.time() - t0:.1f}s)")
    if args.capture_only:
        return

    for i in indices:
        row = rows[i - 1]
        out = DEST / row["nombre_archivo"]
        if valid(out):
            log(f"#{i:03d} OK existente (omitido)")
            continue
        t0 = time.time()
        assemble(i, rows, args.crf, args.preset)
        if valid(out):
            log(f"#{i:03d} OK ({time.time() - t0:.1f}s, {out.stat().st_size} bytes)")
        else:
            log(f"#{i:03d} INVÁLIDO")

    ok = sum(1 for r in rows if valid(DEST / r["nombre_archivo"]))
    log(f"TANDA FAST: {ok}/100 videos validos")


if __name__ == "__main__":
    main()
