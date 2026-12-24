from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from generate_html import render_html, write_catalog_csv
from spec import all_rows

ROOT = Path(__file__).resolve().parent
BASE_COMP = ROOT.parent / "composition"
WORK = ROOT / "compositions"
DEST = Path(r"C:\Users\W10 GPT\Desktop\Aesthetic_Studio_100_Videos")
BROWSER = r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
FFMPEG_BIN = (
    "C:/Users/W10 GPT/AppData/Local/Microsoft/WinGet/Packages/"
    "Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin"
)
FFPROBE = FFMPEG_BIN + "/ffprobe.exe"
FFMPEG = FFMPEG_BIN + "/ffmpeg.exe"
LOG = ROOT / "render_100.log"


def log(msg: str) -> None:
    line = f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def prepare(rows: list[dict], half: bool) -> None:
    (WORK / "audio").mkdir(parents=True, exist_ok=True)
    (ROOT / "tmp").mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    shutil.copy2(BASE_COMP / "hyperframes.json", WORK / "hyperframes.json")
    shutil.copy2(BASE_COMP / "package.json", WORK / "package.json")
    for idx in range(5):
        src = ROOT / "audio" / f"bed_{idx}.wav"
        shutil.copy2(src, WORK / "audio" / f"bed_{idx}.wav")
    for i, row in enumerate(rows):
        (WORK / f"v{i + 1:03d}.html").write_text(render_html(row, half=half), encoding="utf-8")
    write_catalog_csv(DEST, rows)
    log(f"preparadas {len(rows)} composiciones (half={half}) y catalogo_100_videos.csv en {DEST}")


def probe(path: Path) -> dict | None:
    if not path.exists() or path.stat().st_size < 50_000:
        return None
    cmd = [
        FFPROBE, "-v", "error", "-show_entries",
        "format=duration:stream=codec_name,width,height",
        "-of", "json", str(path),
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if res.returncode != 0:
            return None
        return json.loads(res.stdout)
    except Exception:
        return None


def valid(path: Path) -> bool:
    info = probe(path)
    if not info:
        return False
    try:
        dur = float(info["format"]["duration"])
        streams = info.get("streams", [])
        codecs = {s.get("codec_name") for s in streams}
        dims = {(s.get("width"), s.get("height")) for s in streams if s.get("width")}
        return abs(dur - 45.0) <= 0.06 and "h264" in codecs and "aac" in codecs and (1080, 1920) in dims
    except Exception:
        return False


def render_one(i: int, rows: list[dict], workers: int, fps: int, crf: int, half: bool, capture_fps: int) -> bool:
    row = rows[i - 1]
    out = DEST / row["nombre_archivo"]
    if valid(out):
        log(f"#{i:03d} OK existente (omitido)")
        return True
    if out.exists():
        out.unlink()
    env = os.environ.copy()
    env["HYPERFRAMES_NO_TELEMETRY"] = "1"
    env["HYPERFRAMES_BROWSER_PATH"] = BROWSER
    env["PYTHONIOENCODING"] = "utf-8"
    raw = (ROOT / "tmp" / f"raw_{i:03d}.mp4") if half else out
    if raw.exists():
        raw.unlink()
    cmd = [
        "C:/Program Files/nodejs/npx.cmd", "--yes", "hyperframes@0.10.67", "render", str(WORK),
        "-c", f"v{i:03d}.html",
        "-o", str(raw),
        "--fps", str(capture_fps if half else fps),
        "--workers", str(workers),
        "--crf", str(crf),
        "--quiet",
    ]
    t0 = time.time()
    log(f"#{i:03d} INICIO {row['nombre_archivo']} | {row['palette']['name']} | {row['audio']['name']}")
    res = subprocess.run(cmd, cwd=str(WORK), env=env, capture_output=True, text=True, timeout=900)
    if res.returncode != 0:
        tail = (res.stderr or res.stdout or "").strip()[-700:].replace("\n", " | ")
        log(f"#{i:03d} ERROR HyperFrames ({time.time() - t0:.1f}s): {tail}")
        return False
    if half:
        up = [
            FFMPEG, "-y", "-v", "error", "-i", str(raw),
            "-vf", f"scale=1080:1920:flags=lanczos,fps={fps}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-t", "45.0", "-movflags", "+faststart", str(out),
        ]
        up_res = subprocess.run(up, capture_output=True, text=True, timeout=300)
        if up_res.returncode != 0:
            log(f"#{i:03d} ERROR ffmpeg: {up_res.stderr[-500:]}")
            return False
        raw.unlink(missing_ok=True)
    dt = time.time() - t0
    if valid(out):
        log(f"#{i:03d} OK ({dt:.1f}s, {out.stat().st_size} bytes)")
        return True
    info = probe(out)
    log(f"#{i:03d} INVÁLIDO ({dt:.1f}s): {info}")
    return False


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="start", type=int, default=1)
    ap.add_argument("--to", dest="end", type=int, default=100)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--crf", type=int, default=22)
    ap.add_argument("--capture-fps", type=int, default=15)
    ap.add_argument("--full", action="store_true")
    ap.add_argument("--verify-only", action="store_true")
    args = ap.parse_args()

    half = not args.full
    rows = all_rows()
    prepare(rows, half)
    if args.verify_only:
        ok = sum(1 for r in rows if valid(DEST / r["nombre_archivo"]))
        log(f"VERIFICACION: {ok}/100 videos validos")
        return

    failures = 0
    for i in range(max(1, args.start), min(100, args.end) + 1):
        if not render_one(i, rows, args.workers, args.fps, args.crf, half, args.capture_fps):
            failures += 1
            if failures >= 3:
                log("demasiados fallos consecutivos, abortando")
                sys.exit(1)
        else:
            failures = 0
    ok = sum(1 for r in rows if valid(DEST / r["nombre_archivo"]))
    log(f"TANDA COMPLETA: {ok}/100 videos validos")


if __name__ == "__main__":
    main()
