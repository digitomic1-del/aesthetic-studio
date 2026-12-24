from __future__ import annotations

import html
import json
from pathlib import Path

from spec import APPROACHES, CTAS, HOOKS, PALETTES


def esc(s: str) -> str:
    return html.escape(s, quote=True).replace("&lt;br /&gt;", "<br />")


def palette_css(p: dict) -> str:
    return "\n".join(
        f"        --{k}: {v};"
        for k, v in [
            ("ground", p["ground"]),
            ("glow", p["glow"]),
            ("card", p["card"]),
            ("border", p["border"]),
            ("text", p["text"]),
            ("sub", p["sub"]),
            ("accent", p["accent"]),
            ("accent-dark", p["accent_dark"]),
            ("teal", p["teal"]),
            ("ok", p["ok"]),
            ("ink", p["ink"]),
        ]
    )


def caption_groups(text: str, size: int = 4) -> list[list[str]]:
    words = text.split()
    return [words[k : k + size] for k in range(0, len(words), size)]


def caption_html(groups: list[list[str]], idx: int) -> str:
    group = groups[idx % len(groups)]
    spans = "".join(f'<span class="w">{esc(w)}</span>' for w in group)
    return f'<div class="caption rise"><div class="caption-box">{spans}</div></div>'


def phone_html(row: dict, scene_idx: int) -> str:
    a = row["approach"]
    mockup = row["mockup"]
    brand = "iOS" if mockup == "ios" else "Android"
    steps = "".join(
        f'<div class="step"><div class="step-num">{k + 1}</div><div class="step-text">{esc(s)}</div></div>'
        for k, s in enumerate(a["steps"])
    )
    rows = "".join(
        f'<div class="row"><div><div class="row-title">{esc(t)}</div>'
        f'<div class="row-sub">{esc(sub)}</div></div><div class="row-time">{esc(tm)}</div></div>'
        for t, sub, tm in a["rows"]
    )
    if scene_idx % 2 == 0:
        body = rows
    else:
        body = steps
    notch = (
        '<div class="island"></div>'
        if mockup == "ios"
        else '<div class="punch"></div>'
    )
    return f"""
          <div class="mockup-wrap rise">
            <div class="mockup-shadow"></div>
            <div class="mockup mockup-{mockup}">
              <div class="mockup-glass"></div>
              {notch}
              <div class="phone-top"><span><span class="dot"></span>{brand} · {esc(a['tag'])}</span><span>Hoy</span></div>
              <div class="phone-body">{body}</div>
              <div class="pill">{esc(CTAS[(row['cta_idx'] + scene_idx) % 10]['button'])}</div>
            </div>
          </div>"""


def notif_html(row: dict, scene_idx: int) -> str:
    a = row["approach"]
    texts = a["notifs"]
    text = texts[scene_idx % len(texts)]
    style = "notif-ios" if row["mockup"] == "ios" else "notif-android"
    return f"""
          <div class="notif {style}" id="notif-{scene_idx}">
            <div class="notif-icon">{esc('A' if row['mockup'] == 'ios' else 'AS')}</div>
            <div class="notif-copy"><div class="notif-app">AESTHETIC STUDIO · ahora</div><div class="notif-text">{esc(text)}</div></div>
          </div>"""


def scene_html(row: dict, idx: int, start: float, dur: float, groups: list[list[str]]) -> str:
    hook = row["hook"]
    a = row["approach"]
    cta = row["cta"]
    if idx == 0:
        eyebrow = esc(hook["eyebrow"])
        headline = esc(hook["headline"])
        lead = esc(hook["lead"])
        extra = f'<div class="hook-tag">{esc(hook["notif"])}</div>'
    elif idx == 10:
        eyebrow = "TU ESTUDIO, EN ORDEN"
        headline = f'<span class="accent">{esc(cta["button"])}</span>'
        lead = esc(cta["sub"])
        extra = f'<div class="url rise">{esc(cta["url"])}</div>'
    elif idx == 9:
        eyebrow = "EMPEZÁ HOY"
        headline = esc(cta["button"])
        lead = esc(cta["sub"])
        extra = f'<div class="wordmark rise">AESTHETIC<br /><span>STUDIO</span></div>'
    elif idx in (1, 4, 7):
        eyebrow = esc(a["tag"])
        headline = esc(a["title"])
        lead = esc(a["lead"])
        extra = phone_html(row, idx)
    elif idx in (2, 5, 8):
        eyebrow = esc(a["tag"] if idx == 2 else "EN LA PRÁCTICA")
        headline = esc(a["quote"])
        lead = ""
        extra = caption_html(groups, idx)
    else:
        eyebrow = esc(a["tag"])
        headline = esc(a["title"] if idx != 3 else hook["headline"])
        lead = esc(a["lead"])
        extra = caption_html(groups, idx)

    center = " center" if idx in (2, 5, 8, 9, 10) else ""
    return f"""
      <div id="s{idx + 1}" class="clip scene{center}" data-start="{start:.3f}" data-duration="{dur:.3f}" data-track-index="0">
        <div class="eyebrow rise">{eyebrow}</div>
        <div class="headline rise">{headline}</div>
        {f'<div class="lead rise">{lead}</div>' if lead else ''}
        {extra}
        {notif_html(row, idx) if idx % 2 == 1 else ''}
      </div>"""


def timeline_js(lengths: list[float], transition: str, groups_count: int) -> str:
    cum = []
    acc = 0.0
    for d in lengths:
        cum.append((acc, acc + d))
        acc += d
    scenes_js = ",\n".join(
        f'        {{ id: "#s{i + 1}", start: {s:.3f}, end: {e:.3f} }}'
        for i, (s, e) in enumerate(cum)
    )
    enter = {
        "dissolve": '{ opacity: 0 }',
        "rise": '{ opacity: 0, y: 70 }',
        "zoom": '{ opacity: 0, scale: 0.92 }',
        "slide": '{ opacity: 0, x: 90 }',
    }[transition]
    return f"""
      window.__timelines = window.__timelines || {{}};
      const tl = gsap.timeline({{ paused: true }});
      tl.fromTo("#bar-fill", {{ width: "0%" }}, {{ width: "100%", duration: 45, ease: "none" }}, 0);
      const scenes = [
{scenes_js}
      ];
      scenes.forEach(function (s, idx) {{
        tl.fromTo(s.id + " .rise", {{ opacity: 0, y: 44 }}, {{ opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: "power3.out" }}, s.start + 0.12);
        if (idx > 0) {{
          tl.fromTo(s.id, {enter}, {{ opacity: 1, x: 0, y: 0, scale: 1, duration: 0.32, ease: "power2.out" }}, s.start);
        }}
        const mockup = document.querySelector(s.id + " .mockup-inner");
        if (mockup) {{
          const tilt = (idx % 2 === 0) ? -1.8 : 1.8;
          tl.fromTo(mockup, {{ scale: 0.96, rotateZ: tilt, y: 14 }}, {{ scale: 1.035, rotateZ: -tilt, y: -14, duration: (s.end - s.start) - 0.3, ease: "none" }}, s.start + 0.1);
        }}
        const notif = document.querySelector(s.id + " .notif");
        if (notif) {{
          tl.fromTo(notif, {{ y: -220, opacity: 0 }}, {{ y: 66, opacity: 1, duration: 0.42, ease: "back.out(1.5)" }}, s.start + 0.55);
          tl.to(notif, {{ y: -140, opacity: 0, duration: 0.35, ease: "power2.in" }}, s.end - 0.4);
        }}
        const words = document.querySelectorAll(s.id + " .caption .w");
        words.forEach(function (w, wi) {{
          const at = s.start + 0.35 + wi * 0.27;
          if (at + 0.25 < s.end) {{
            tl.fromTo(w, {{ color: "var(--sub)", scale: 1 }}, {{ color: "var(--accent)", scale: 1.08, duration: 0.12, ease: "power2.out" }}, at);
            tl.to(w, {{ color: "var(--text)", scale: 1, duration: 0.12 }}, at + 0.18);
          }}
        }});
        tl.to(s.id, {{ opacity: 0, duration: 0.3, ease: "power2.in" }}, s.end - 0.3);
      }});
      window.__timelines["main"] = tl;
      tl.seek(0);"""


def render_html(row: dict, half: bool = False) -> str:
    p = row["palette"]
    lengths = row["scene_lengths"]
    groups = caption_groups(row["approach"]["words"], 4)
    cum = []
    acc = 0.0
    scenes = []
    for idx, d in enumerate(lengths):
        scenes.append(scene_html(row, idx, acc, d, groups))
        acc += d
    assert abs(acc - 45.0) < 1e-9

    css = f"""
      :root {{
{palette_css(p)}
        --font-display: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      }}
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ width: 1080px; height: 1920px; overflow: hidden; background: var(--ground); color: var(--text); font-family: var(--font-display); }}
      #root {{
        position: relative; width: 1080px; height: 1920px; overflow: hidden;
        background: radial-gradient(circle at 22% 4%, var(--glow) 0, var(--ground) 52%), var(--ground);
      }}
      #root::after {{
        content: ""; position: absolute; inset: 0; pointer-events: none;
        background: radial-gradient(circle at 86% 92%, var(--glow) 0, transparent 42%);
        opacity: 0.65;
      }}
      .clip {{ position: absolute; inset: 0; width: 1080px; height: 1920px; }}
      .scene {{ display: flex; flex-direction: column; justify-content: center; padding: 150px 150px 300px 150px; }}
      .center {{ text-align: center; align-items: center; }}
      .eyebrow {{ font-size: 28px; letter-spacing: 5px; color: var(--accent); font-weight: 750; text-transform: uppercase; }}
      .wordmark {{ font-size: 92px; font-weight: 800; letter-spacing: 6px; line-height: 1.02; margin-top: 30px; }}
      .wordmark span, .accent {{ color: var(--accent); }}
      .headline {{ font-size: 66px; font-weight: 780; letter-spacing: -2px; line-height: 1.13; margin-top: 30px; }}
      .lead {{ font-size: 33px; color: var(--sub); line-height: 1.45; margin-top: 30px; }}
      .hook-tag {{ margin-top: 42px; padding: 18px 28px; border-radius: 999px; background: rgba(255,255,255,0.06); border: 2px solid var(--border); font-size: 26px; color: var(--teal); }}
      .mockup-wrap {{ position: relative; width: 640px; margin: 46px auto 0; perspective: 1400px; }}
      .mockup-shadow {{ position: absolute; left: 28px; right: 28px; top: 60px; height: 580px; border-radius: 60px; background: radial-gradient(ellipse at center, rgba(0,0,0,0.55), transparent 72%); }}
      .mockup {{
        position: relative; overflow: hidden; border-radius: 54px; padding: 34px 32px 30px;
        background: linear-gradient(155deg, var(--card), var(--ground));
        border: 3px solid var(--border);
        box-shadow: 0 12px 28px rgba(0,0,0,0.35), 0 44px 110px rgba(0,0,0,0.45), inset 0 2px 2px rgba(255,255,255,0.1);
        transform-style: preserve-3d;
      }}
      .mockup-android {{ border-radius: 40px; border-width: 4px; }}
      .mockup-glass {{
        position: absolute; left: -40%; top: -30%; width: 90%; height: 120%; pointer-events: none;
        background: linear-gradient(112deg, rgba(255,255,255,0.13), rgba(255,255,255,0.02) 45%, transparent 70%);
        transform: rotate(12deg);
      }}
      .island {{ width: 150px; height: 28px; border-radius: 999px; background: #08080A; margin: -8px auto 18px; }}
      .punch {{ width: 22px; height: 22px; border-radius: 50%; background: #08080A; margin: -8px auto 18px; }}
      .phone-top {{ display: flex; justify-content: space-between; align-items: center; font-size: 25px; color: var(--sub); margin-bottom: 18px; }}
      .dot {{ width: 14px; height: 14px; border-radius: 50%; background: var(--ok); display: inline-block; margin-right: 8px; }}
      .row {{ display: flex; justify-content: space-between; align-items: center; padding: 20px 0; border-top: 2px solid var(--border); }}
      .row-title {{ font-size: 29px; font-weight: 680; }}
      .row-sub {{ font-size: 25px; color: var(--sub); margin-top: 5px; }}
      .row-time {{ font-size: 26px; color: var(--accent); font-weight: 750; }}
      .step {{ display: flex; align-items: center; gap: 20px; padding: 20px 24px; margin-top: 16px; border-radius: 22px; background: rgba(255,255,255,0.045); border: 2px solid var(--border); }}
      .step-num {{ font-size: 30px; font-weight: 820; color: var(--accent); width: 44px; }}
      .step-text {{ font-size: 30px; font-weight: 660; }}
      .pill {{
        display: inline-block; margin-top: 26px; padding: 17px 30px; border-radius: 999px;
        background: linear-gradient(135deg, var(--accent-dark), var(--accent));
        color: var(--ink); font-size: 25px; font-weight: 780;
        box-shadow: 0 14px 36px rgba(0,0,0,0.28);
      }}
      .caption {{ position: absolute; left: 110px; right: 110px; bottom: 210px; text-align: center; }}
      .caption-box {{
        display: inline-block; padding: 20px 30px; border-radius: 26px;
        background: rgba(0,0,0,0.42); border: 2px solid var(--border);
        font-size: 40px; font-weight: 800; line-height: 1.25;
      }}
      .caption-box .w {{ display: inline-block; margin: 0 6px; color: var(--text); transform-origin: center bottom; }}
      .notif {{
        position: absolute; left: 80px; right: 80px; top: 0; display: flex; align-items: center; gap: 20px;
        padding: 22px 26px; border: 2px solid var(--border); border-radius: 30px;
        background: linear-gradient(150deg, var(--card), var(--ground));
        box-shadow: 0 26px 60px rgba(0,0,0,0.45);
      }}
      .notif-android {{ border-radius: 22px; }}
      .notif-icon {{
        width: 58px; height: 58px; border-radius: 18px; flex: none;
        display: flex; align-items: center; justify-content: center;
        background: linear-gradient(135deg, var(--accent-dark), var(--accent));
        color: var(--ink); font-size: 26px; font-weight: 850;
      }}
      .notif-app {{ font-size: 21px; letter-spacing: 1px; color: var(--sub); font-weight: 700; }}
      .notif-text {{ font-size: 26px; font-weight: 720; margin-top: 4px; }}
      .quote {{ font-size: 42px; font-weight: 750; line-height: 1.35; margin-top: 34px; font-style: italic; color: var(--text); }}
      .url {{ font-size: 30px; color: var(--teal); margin-top: 36px; letter-spacing: 1px; font-weight: 700; }}
      .bar {{ position: absolute; left: 110px; right: 110px; bottom: 110px; height: 8px; border-radius: 999px; background: var(--border); overflow: hidden; }}
      #bar-fill {{ height: 100%; width: 0%; background: linear-gradient(90deg, var(--accent-dark), var(--accent)); }}
    """

    if half:
        css += """
      #root { width: 540px !important; height: 960px !important; }
      #stage { width: 1080px; height: 1920px; transform: scale(0.5); transform-origin: top left; position: absolute; inset: 0; }
    """
    stage_open = '<div id="stage">' if half else ""
    stage_close = "</div>" if half else ""
    root_attrs = (
        'data-width="540" data-height="960"' if half else 'data-width="1080" data-height="1920"'
    )
    return f"""<!doctype html>
<html lang="es" data-resolution="portrait" data-fps="30">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>{css}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="45" {root_attrs}>
      {stage_open}
{chr(10).join(scenes)}
      <div class="bar"><div id="bar-fill"></div></div>
      {stage_close}
      <audio id="bed" src="audio/bed_{row['audio_idx']}.wav" data-start="0" data-duration="45" data-volume="0.9" data-fade-in="0.6" data-fade-out="1.2"></audio>
    </div>
    <script>
      (function () {{
        var boxes = document.querySelectorAll(".mockup");
        boxes.forEach(function (b) {{
          var inner = document.createElement("div");
          inner.className = "mockup-inner";
          while (b.firstChild) inner.appendChild(b.firstChild);
          b.appendChild(inner);
        }});
      }})();
{timeline_js(lengths, row['transition'], len(groups))}
    </script>
  </body>
</html>
"""


def write_catalog_csv(dest: Path, rows: list[dict]) -> Path:
    import csv

    dest.mkdir(parents=True, exist_ok=True)
    csv_path = dest / "catalogo_100_videos.csv"
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow([
            "numero_video", "nombre_archivo", "gancho", "enfoque", "paleta",
            "pista_audio", "cta", "duracion_exacta", "resolucion", "fps",
        ])
        for r in rows:
            w.writerow([
                r["numero"], r["nombre_archivo"], r["hook"]["eyebrow"].replace("<br />", " "),
                r["approach"]["tag"].split(" · ")[1], r["palette"]["name"],
                r["audio"]["name"], r["cta"]["button"], "45.0s", "1080x1920", 30,
            ])
    return csv_path
