import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
import webbrowser
from datetime import datetime

try:
    import tkinter as tk
    from tkinter import messagebox, filedialog
except Exception:
    tk = None
    messagebox = None
    filedialog = None

try:
    import customtkinter as ctk
except Exception:
    ctk = None

APP_NAME = "PanelApps"
BASE_DIR = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), APP_NAME)
CONFIG_PATH = os.path.join(BASE_DIR, "apps.json")
TASKS_PATH = os.path.join(BASE_DIR, "tasks.json")
DIAG_PATH = os.path.join(BASE_DIR, "diagnostics.json")
LOG_PATH = os.path.join(BASE_DIR, "panel.log")
TMP_DIR = os.path.join(os.environ.get("TEMP") or BASE_DIR, APP_NAME)
REFRESH_MS = 5 * 60 * 1000

# Canal gratuito de diagnóstico (ntfy.sh, sin cuenta). Debe coincidir con src/telemetry.tsx.
TELEMETRY_TOPIC = "aesthetic-studio-diag-9d6e2c7b4a1f"
NTFY_BASE = "https://ntfy.sh"

STATUS_LABELS = {
    "pendiente": "Pendiente",
    "en_curso": "En curso",
    "hecho": "Hecho",
    "cancelado": "Cancelado",
}

PALETTES = {
    "dark": {
        "bg": "#080B10",
        "sidebar": "#0C1118",
        "card": "#111823",
        "card2": "#0E141D",
        "border": "#1E2937",
        "text": "#F1F5FB",
        "sub": "#8CA0B8",
        "accent": "#3B82F6",
        "accent_hover": "#2563EB",
        "accent_text": "#FFFFFF",
        "accent2": "#22D3EE",
        "accent2_text": "#04141A",
        "ok": "#34D399",
        "ok_text": "#052E1E",
        "warn": "#FBBF24",
        "warn_text": "#2A1F05",
        "bad": "#F87171",
        "bad_text": "#2A0A0A",
        "chip": "#1B2532",
        "chip_text": "#C7D5E5",
        "ghost": "#18212D",
        "ghost_hover": "#222E3D",
    },
    "light": {
        "bg": "#F1F4F9",
        "sidebar": "#FFFFFF",
        "card": "#FFFFFF",
        "card2": "#F5F8FC",
        "border": "#DEE5EF",
        "text": "#0F172A",
        "sub": "#5B6B84",
        "accent": "#2563EB",
        "accent_hover": "#1D4ED8",
        "accent_text": "#FFFFFF",
        "accent2": "#0891B2",
        "accent2_text": "#FFFFFF",
        "ok": "#0F9D68",
        "ok_text": "#FFFFFF",
        "warn": "#B7791F",
        "warn_text": "#FFFFFF",
        "bad": "#C0392B",
        "bad_text": "#FFFFFF",
        "chip": "#E8EEF7",
        "chip_text": "#3A4A63",
        "ghost": "#EDF1F7",
        "ghost_hover": "#E1E8F2",
    },
}


def say(text):
    try:
        print(text)
    except Exception:
        pass


def log(text):
    try:
        os.makedirs(BASE_DIR, exist_ok=True)
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now().isoformat(timespec='seconds')} {text}\n")
    except Exception:
        pass


def now_iso():
    return datetime.now().isoformat(timespec="seconds")


def slugify(text):
    out = "".join(ch.lower() if ch.isalnum() else "-" for ch in str(text))
    out = "-".join(p for p in out.split("-") if p)
    return out or uuid.uuid4().hex[:8]


def guess_project_dir():
    candidates = [
        os.path.join(os.path.expanduser("~"), "proyectos", "estudio-unas"),
        os.path.join(os.path.expanduser("~"), "Documents", "estudio-unas"),
        os.getcwd(),
    ]
    for cand in candidates:
        if cand and os.path.isdir(cand):
            return cand
    return ""


DEFAULT_APPS = [
    {
        "id": "aesthetic-studio",
        "name": "Aesthetic Studio",
        "manifestUrl": "https://aestheticstudio.pages.dev/version.json",
        "pageUrl": "https://aestheticstudio.pages.dev/",
        "healthUrl": "https://aestheticstudio.pages.dev/",
        "channel": "preview",
    }
]


def default_settings():
    return {"otaChannel": "preview", "opencodeCmd": "opencode", "appearance": "dark", "telemetryTopic": TELEMETRY_TOPIC}


def load_diag_state():
    data = read_json(DIAG_PATH, {})
    events = data.get("events") if isinstance(data.get("events"), list) else []
    seen = data.get("seen") if isinstance(data.get("seen"), list) else []
    last = data.get("last")
    return {
        "events": [e for e in events if isinstance(e, dict)][-200:],
        "seen": [str(s) for s in seen][-400:],
        "last": int(last) if str(last).isdigit() else 0,
    }


def save_diag_state(state):
    events = [e for e in (state.get("events") or []) if isinstance(e, dict)][-200:]
    seen = [str(s) for s in (state.get("seen") or [])][-400:]
    last = state.get("last")
    save_json(DIAG_PATH, {"events": events, "seen": seen, "last": int(last) if str(last).isdigit() else 0})


def read_json(path, default):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else default
    except Exception:
        return default


def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def load_config():
    data = read_json(CONFIG_PATH, {})
    if not isinstance(data.get("apps"), list) or not data["apps"]:
        data["apps"] = [dict(a) for a in DEFAULT_APPS]
    settings = default_settings()
    settings.update(data.get("settings") or {})
    data["settings"] = settings
    seen = set()
    dirty = False
    for app in data["apps"]:
        if not isinstance(app, dict):
            continue
        if not app.get("id") or app["id"] in seen:
            base = slugify(app.get("name") or "app")
            app["id"] = base
            while app["id"] in seen:
                app["id"] = base + "-" + uuid.uuid4().hex[:4]
        seen.add(app["id"])
        if not isinstance(app.get("projectDir"), str) or not app.get("projectDir"):
            app["projectDir"] = guess_project_dir()
            dirty = True
        if not app.get("channel"):
            app["channel"] = settings.get("otaChannel") or "preview"
        for key in ("lastVersion", "lastVersionCode", "lastNotes", "lastChecked", "lastStatus"):
            if not isinstance(app.get(key), str):
                app[key] = ""
                dirty = True
        app["name"] = str(app.get("name") or "(sin nombre)")
    if dirty:
        save_json(CONFIG_PATH, data)
    return data


def load_tasks():
    data = read_json(TASKS_PATH, {})
    if not isinstance(data.get("tasks"), list):
        data["tasks"] = []
    return data


def save_tasks(data):
    save_json(TASKS_PATH, data)


def ensure_data():
    os.makedirs(BASE_DIR, exist_ok=True)
    if not os.path.exists(CONFIG_PATH):
        cfg = {"apps": [dict(a) for a in DEFAULT_APPS], "settings": default_settings()}
        for app in cfg["apps"]:
            app["projectDir"] = guess_project_dir()
        save_json(CONFIG_PATH, cfg)
    if not os.path.exists(TASKS_PATH):
        save_json(TASKS_PATH, {"tasks": []})
    if not os.path.exists(DIAG_PATH):
        save_diag_state({"events": [], "seen": [], "last": 0})


def add_task(data, app_id, title, directive, status="pendiente"):
    task = {
        "id": uuid.uuid4().hex[:12],
        "appId": app_id,
        "title": title or "Tarea sin título",
        "directive": directive or "",
        "status": status,
        "sessionId": "",
        "notes": "",
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    data.setdefault("tasks", []).insert(0, task)
    save_tasks(data)
    return task


def update_task(data, task_id, **changes):
    for task in data.get("tasks", []):
        if task.get("id") == task_id:
            task.update(changes)
            task["updatedAt"] = now_iso()
            save_tasks(data)
            return task
    return None


def delete_task(data, task_id):
    before = len(data.get("tasks", []))
    data["tasks"] = [t for t in data.get("tasks", []) if t.get("id") != task_id]
    if len(data["tasks"]) != before:
        save_tasks(data)
        return True
    return False


def fetch(url, timeout=12, as_json=False):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "PanelApps/2.0",
            "Accept": "application/json, text/html, */*",
            "Cache-Control": "no-cache",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
        status = getattr(r, "status", 200)
    if as_json:
        return json.loads(raw.decode("utf-8", "replace")), status
    return raw.decode("utf-8", "replace"), status


def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "PanelApps/2.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def http_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": "PanelApps/2.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.status, resp.read().decode("utf-8", errors="replace")


def check_app(app):
    started = time.perf_counter()
    manifest = app.get("manifestUrl") or ""
    page = app.get("pageUrl") or ""
    base = {
        "id": app.get("id"),
        "name": app.get("name") or "(sin nombre)",
        "version": "-",
        "versionCode": "",
        "status": "Offline",
        "latency": "-",
        "notes": "No hay manifiesto publicado todavía.",
        "apk": app.get("apkUrl") or "",
        "page": page,
        "publishedAt": "",
        "ok": False,
    }
    if not manifest:
        return base
    try:
        status, body = http_json(manifest)
        if status < 200 or status >= 300:
            base["status"] = f"Error {status}"
            base["notes"] = "No se pudo leer version.json."
            return base
        latency = int((time.perf_counter() - started) * 1000)
        out = dict(base)
        out["version"] = str(body.get("version") or "-")
        out["versionCode"] = str(body.get("versionCode") or "")
        out["notes"] = str(body.get("notes") or "")
        out["apk"] = str(body.get("apkUrl") or app.get("apkUrl") or "")
        out["page"] = str(body.get("pageUrl") or page)
        out["publishedAt"] = str(body.get("publishedAt") or "")
        out["status"] = "Online"
        out["latency"] = f"{latency} ms"
        out["ok"] = True
        return out
    except urllib.error.HTTPError as e:
        base["status"] = f"Error {e.code}"
        base["notes"] = "El manifiesto respondió con error."
        return base
    except Exception:
        if page:
            try:
                status, _ = http_text(page)
                if 200 <= status < 400:
                    base["status"] = "Online (sin manifiesto)"
                    base["notes"] = "La página responde, pero falta version.json."
                    base["latency"] = f"{int((time.perf_counter() - started) * 1000)} ms"
                    base["ok"] = True
                    return base
            except Exception:
                pass
        base["status"] = "Offline"
        base["notes"] = "No responde la página/manifest en este momento."
        return base


def local_app_version(app):
    project = Path(app.get("projectDir") or "")
    app_json = project / "app.json"
    if not app_json.exists():
        return "-", ""
    try:
        data = json.loads(app_json.read_text(encoding="utf-8"))
        expo = data.get("expo") or {}
        version = str(expo.get("version") or "-")
        android = expo.get("android") or {}
        code = android.get("versionCode")
        if code is None:
            code = ""
        return version, str(code)
    except Exception:
        return "-", ""


def local_app_package(app):
    project = Path(app.get("projectDir") or "")
    app_json = project / "app.json"
    if not app_json.exists():
        return str(app.get("package") or "")
    try:
        data = json.loads(app_json.read_text(encoding="utf-8"))
        expo = data.get("expo") or {}
        android = expo.get("android") or {}
        pkg = android.get("package") or ""
        return str(pkg or app.get("package") or "")
    except Exception:
        return str(app.get("package") or "")


def adb_installed_version(package):
    if not package:
        return {"installed": False, "error": "sin package"}
    try:
        r = subprocess.run(["adb", "devices"], capture_output=True, text=True, timeout=10)
        lines = [l for l in (r.stdout or "").splitlines() if l.strip() and not l.lower().startswith("list of devices")]
        authorized = [l for l in lines if "\tdevice" in l or l.endswith(" device")]
        unauthorized = [l for l in lines if "unauthorized" in l]
        if not authorized:
            if unauthorized:
                return {"installed": False, "error": "dispositivo no autorizado (aceptá depuración USB en el teléfono)"}
            return {"installed": False, "error": "sin dispositivo USB"}
        r2 = subprocess.run(["adb", "shell", "dumpsys", "package", package], capture_output=True, text=True, timeout=20)
        out = r2.stdout or ""
        if "Unable to find package" in out or not out.strip():
            return {"installed": False, "error": "no instalada"}
        version_name = ""
        version_code = ""
        for line in out.splitlines():
            line = line.strip()
            if line.startswith("versionName=") and not version_name:
                version_name = line.split("=", 1)[1].strip()
            m = re.search(r"versionCode=(\d+)", line)
            if m and not version_code:
                version_code = m.group(1)
            m2 = re.search(r"longVersionCode=(\d+)", line)
            if m2:
                version_code = m2.group(1)
        return {"installed": bool(version_name or version_code), "versionName": version_name, "versionCode": version_code, "error": ""}
    except Exception as e:
        return {"installed": False, "error": str(e)}


def installed_android_info(app):
    pkg = local_app_package(app)
    info = adb_installed_version(pkg)
    info["package"] = pkg
    return info


def tail_log(lines=400):
    try:
        with open(LOG_PATH, "r", encoding="utf-8") as f:
            content = f.readlines()
        return "".join(content[-lines:])
    except Exception:
        return "(Todavía no hay registro)"


def ps_quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def launch_script(script, cwd):
    os.makedirs(TMP_DIR, exist_ok=True)
    path = os.path.join(TMP_DIR, "run-" + uuid.uuid4().hex[:10] + ".ps1")
    with open(path, "w", encoding="utf-8-sig") as f:
        f.write(script)
    flags = getattr(subprocess, "CREATE_NEW_CONSOLE", 0) if os.name == "nt" else 0
    subprocess.Popen(
        ["powershell.exe", "-NoExit", "-ExecutionPolicy", "Bypass", "-File", path],
        cwd=cwd,
        creationflags=flags,
    )
    return path


CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def resolve_opencode(cmd):
    """Devuelve la ruta al ejecutable real de opencode (evita el wrapper .cmd/.ps1)."""
    raw = str(cmd or "opencode").strip() or "opencode"
    found = shutil.which(raw) or raw
    if found.lower().endswith((".cmd", ".bat", ".ps1")):
        base = os.path.dirname(found)
        cand = os.path.join(base, "node_modules", "opencode-ai", "bin", "opencode.exe")
        if os.path.isfile(cand):
            return cand
    return found


if ctk is not None:

    class Panel(ctk.CTk):
        def __init__(self):
            super().__init__()
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            self.mode = (self.cfg.get("settings") or {}).get("appearance") or "dark"
            ctk.set_appearance_mode(self.mode)
            self.pal = PALETTES.get(self.mode, PALETTES["dark"])
            self.results = {}
            self.refreshing = False
            self.active_view = "home"
            self.assistant_proc = None
            self.assistant_busy = False
            self.assistant_app_id = None
            diag = load_diag_state()
            self.diag_events = list(diag.get("events") or [])
            self.diag_seen = set(diag.get("seen") or [])
            self.diag_last = int(diag.get("last") or 0)
            self.diag_busy = False
            self.title("PanelApps · Centro de comando")
            self.geometry("1320x840")
            self.minsize(1080, 700)
            self._build_ui()
            self.show_view("home")
            self._recover_pending_orders()
            self.after(300, self.refresh)
            self.after(REFRESH_MS, self._auto)
            self.after(3000, self._auto_diag)

        def _font(self, size=13, weight="normal"):
            return ctk.CTkFont(family="Segoe UI", size=size, weight=weight)

        def _build_ui(self):
            for w in self.winfo_children():
                w.destroy()
            self.configure(fg_color=self.pal["bg"])
            self.grid_rowconfigure(0, weight=1)
            self.grid_columnconfigure(0, weight=0)
            self.grid_columnconfigure(1, weight=1)
            self._build_sidebar()
            self._build_content()

        def _build_sidebar(self):
            p = self.pal
            side = ctk.CTkFrame(self, fg_color=p["sidebar"], corner_radius=0, width=224)
            side.grid(row=0, column=0, sticky="nsew")
            side.grid_propagate(False)
            side.grid_rowconfigure(2, weight=1)
            side.grid_columnconfigure(0, weight=1)

            brand = ctk.CTkFrame(side, fg_color="transparent")
            brand.grid(row=0, column=0, sticky="ew", padx=20, pady=(24, 18))
            logorow = ctk.CTkFrame(brand, fg_color="transparent")
            logorow.pack(anchor="w", fill="x")
            logo = ctk.CTkLabel(logorow, text="◈", font=self._font(24, "bold"), text_color=p["accent"], width=30)
            logo.pack(side="left")
            ctk.CTkLabel(logorow, text="PanelApps", font=self._font(22, "bold"), text_color=p["text"], anchor="w").pack(side="left")
            ctk.CTkLabel(brand, text="Centro de comando tecnológico", font=self._font(11), text_color=p["sub"], anchor="w").pack(anchor="w", pady=(2, 0))

            nav = ctk.CTkFrame(side, fg_color="transparent")
            nav.grid(row=1, column=0, sticky="ew", padx=12)
            nav.grid_columnconfigure(0, weight=1)
            self.nav_buttons = {}
            items = [
                ("home", "Inicio", "◆"),
                ("assistant", "Asistente IA", "✦"),
                ("diagnostics", "Diagnóstico", "⚠"),
                ("apps", "Aplicaciones", "▦"),
                ("updates", "Actualizaciones", "⇅"),
                ("tasks", "Tareas", "✓"),
                ("log", "Registro", "≡"),
                ("settings", "Ajustes", "⚙"),
            ]
            for i, (key, label, icon) in enumerate(items):
                btn = ctk.CTkButton(
                    nav,
                    text=f"{icon}   {label}",
                    anchor="w",
                    height=40,
                    corner_radius=10,
                    font=self._font(13, "bold"),
                    fg_color="transparent",
                    hover_color=p["ghost"],
                    text_color=p["sub"],
                    command=lambda k=key: self.show_view(k),
                )
                btn.grid(row=i, column=0, sticky="ew", pady=3)
                self.nav_buttons[key] = btn

            foot = ctk.CTkFrame(side, fg_color="transparent")
            foot.grid(row=3, column=0, sticky="ew", padx=20, pady=18)
            self.side_status = ctk.CTkLabel(foot, text="● Inicializando…", font=self._font(11, "bold"), text_color=p["sub"], anchor="w")
            self.side_status.pack(anchor="w")
            ctk.CTkLabel(foot, text="Datos locales", font=self._font(10, "bold"), text_color=p["sub"], anchor="w").pack(anchor="w", pady=(10, 0))
            ctk.CTkLabel(foot, text=BASE_DIR, font=self._font(9), text_color=p["sub"], anchor="w", wraplength=185, justify="left").pack(anchor="w", pady=(2, 0))

        def _build_content(self):
            p = self.pal
            main = ctk.CTkFrame(self, fg_color=p["bg"], corner_radius=0)
            main.grid(row=0, column=1, sticky="nsew")
            main.grid_rowconfigure(1, weight=1)
            main.grid_columnconfigure(0, weight=1)

            top = ctk.CTkFrame(main, fg_color="transparent")
            top.grid(row=0, column=0, sticky="ew", padx=24, pady=(20, 12))
            top.grid_columnconfigure(0, weight=1)
            left = ctk.CTkFrame(top, fg_color="transparent")
            left.grid(row=0, column=0, sticky="w")
            self.title_label = ctk.CTkLabel(left, text="Aplicaciones", font=self._font(24, "bold"), text_color=p["text"], anchor="w")
            self.title_label.pack(anchor="w")
            self.subtitle_label = ctk.CTkLabel(left, text="Estado, versiones y tareas de cada app", font=self._font(12), text_color=p["sub"], anchor="w")
            self.subtitle_label.pack(anchor="w", pady=(2, 0))

            actions = ctk.CTkFrame(top, fg_color="transparent")
            actions.grid(row=0, column=1, sticky="e")
            self._btn(actions, "✦  Asistente", lambda: self.show_view("assistant")).pack(side="left", padx=(0, 8))
            self._btn(actions, "Actualizar", self.refresh, ghost=True).pack(side="left", padx=(0, 8))
            self._btn(actions, "Agregar app", lambda: self.app_dialog(None), ghost=True).pack(side="left", padx=(0, 8))
            self._btn(actions, "Publicar OTA", lambda: self.publish_ota_dialog(None)).pack(side="left")

            body = ctk.CTkFrame(main, fg_color="transparent")
            body.grid(row=1, column=0, sticky="nsew", padx=24, pady=(0, 8))
            body.grid_rowconfigure(0, weight=1)
            body.grid_columnconfigure(0, weight=1)
            self.views = {}
            self.views["home"] = self._build_home_view(body)
            self.views["assistant"] = self._build_assistant_view(body)
            self.views["diagnostics"] = self._build_diagnostics_view(body)
            self.views["apps"] = self._build_apps_view(body)
            self.views["updates"] = self._build_updates_view(body)
            self.views["tasks"] = self._build_tasks_view(body)
            self.views["log"] = self._build_log_view(body)
            self.views["settings"] = self._build_settings_view(body)
            for v in self.views.values():
                v.grid(row=0, column=0, sticky="nsew")
                v.grid_remove()

            self.status_var = tk.StringVar(value="Listo.")
            bar = ctk.CTkFrame(main, fg_color="transparent")
            bar.grid(row=2, column=0, sticky="ew", padx=24, pady=(0, 12))
            ctk.CTkLabel(bar, textvariable=self.status_var, font=self._font(11), text_color=p["sub"], anchor="w").pack(side="left")
            ctk.CTkLabel(bar, text="Cada 5 min", font=self._font(11), text_color=p["sub"]).pack(side="right")

        def _build_apps_view(self, parent):
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            self.apps_scroll = ctk.CTkScrollableFrame(frame, fg_color="transparent")
            self.apps_scroll.pack(fill="both", expand=True)
            return frame

        def _build_diagnostics_view(self, parent):
            p = self.pal
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            frame.grid_columnconfigure(0, weight=1)
            frame.grid_rowconfigure(1, weight=1)

            top = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            top.grid(row=0, column=0, sticky="ew", pady=(0, 12))
            tin = ctk.CTkFrame(top, fg_color="transparent")
            tin.pack(fill="x", padx=18, pady=14)
            ctk.CTkLabel(tin, text="Diagnóstico de dispositivos", font=self._font(16, "bold"), text_color=p["text"]).pack(anchor="w")
            ctk.CTkLabel(tin, text="Errores y sugerencias que envían las apps instaladas. Gratis vía ntfy.sh; el asistente analiza y publica la corrección por OTA.", font=self._font(11), text_color=p["sub"], wraplength=860, justify="left").pack(anchor="w", pady=(2, 10))
            row = ctk.CTkFrame(tin, fg_color="transparent")
            row.pack(fill="x")
            self.diag_topic_label = ctk.CTkLabel(row, text="canal —", font=self._font(11, "bold"), text_color=p["sub"])
            self.diag_topic_label.pack(side="left", padx=(0, 14))
            self._btn(row, "Actualizar diagnósticos", self.diag_refresh).pack(side="left", padx=(0, 8))
            self._btn(row, "Analizar todo con IA", self.diag_analyze_all, ghost=True).pack(side="left", padx=(0, 8))
            self._btn(row, "Publicar OTA", lambda: self.publish_ota_dialog(None), ghost=True).pack(side="left")
            self.diag_state = ctk.CTkLabel(row, text="Sin consultar", font=self._font(11, "bold"), text_color=p["sub"])
            self.diag_state.pack(side="right")

            self.diag_scroll = ctk.CTkScrollableFrame(frame, fg_color="transparent")
            self.diag_scroll.grid(row=1, column=0, sticky="nsew")
            return frame

        def _kv_card(self, parent, title, value, hint, accent=None):
            p = self.pal
            card = ctk.CTkFrame(parent, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            inner = ctk.CTkFrame(card, fg_color="transparent")
            inner.pack(fill="both", expand=True, padx=18, pady=16)
            ctk.CTkLabel(inner, text=title, font=self._font(11, "bold"), text_color=p["sub"], anchor="w").pack(anchor="w")
            ctk.CTkLabel(inner, text=str(value), font=self._font(26, "bold"), text_color=accent or p["text"], anchor="w").pack(anchor="w", pady=(6, 0))
            if hint:
                ctk.CTkLabel(inner, text=hint, font=self._font(11), text_color=p["sub"], anchor="w").pack(anchor="w", pady=(4, 0))
            return card

        def _build_home_view(self, parent):
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            self.home_scroll = ctk.CTkScrollableFrame(frame, fg_color="transparent")
            self.home_scroll.pack(fill="both", expand=True)
            return frame

        def _build_updates_view(self, parent):
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            self.updates_scroll = ctk.CTkScrollableFrame(frame, fg_color="transparent")
            self.updates_scroll.pack(fill="both", expand=True)
            return frame

        def _build_assistant_view(self, parent):
            p = self.pal
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            frame.grid_columnconfigure(0, weight=1)
            frame.grid_rowconfigure(2, weight=1)

            top = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            top.grid(row=0, column=0, sticky="ew", pady=(0, 12))
            tin = ctk.CTkFrame(top, fg_color="transparent")
            tin.pack(fill="x", padx=18, pady=14)
            ctk.CTkLabel(tin, text="Asistente IA · opencode", font=self._font(16, "bold"), text_color=p["text"]).pack(anchor="w")
            ctk.CTkLabel(tin, text="Elegí un proyecto, escribí la directiva y el asistente la ejecuta sobre el código real del proyecto.", font=self._font(11), text_color=p["sub"], wraplength=820, justify="left").pack(anchor="w", pady=(2, 10))
            row = ctk.CTkFrame(tin, fg_color="transparent")
            row.pack(fill="x")
            ctk.CTkLabel(row, text="Proyecto", font=self._font(11, "bold"), text_color=p["sub"]).pack(side="left", padx=(0, 8))
            self.assistant_menu = ctk.CTkOptionMenu(row, values=["—"], width=260)
            self.assistant_menu.pack(side="left", padx=(0, 16))
            self.assistant_auto = tk.BooleanVar(value=False)
            ctk.CTkCheckBox(row, text="Auto-aprobar cambios", variable=self.assistant_auto, font=self._font(11), text_color=p["sub"], fg_color=p["accent"], hover_color=p["accent_hover"], checkmark_color=p["accent_text"]).pack(side="left", padx=(0, 16))
            self.assistant_state = ctk.CTkLabel(row, text="Listo", font=self._font(11, "bold"), text_color=p["sub"])
            self.assistant_state.pack(side="right")

            prompt_card = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            prompt_card.grid(row=1, column=0, sticky="ew", pady=(0, 12))
            pin = ctk.CTkFrame(prompt_card, fg_color="transparent")
            pin.pack(fill="x", padx=18, pady=14)
            head = ctk.CTkFrame(pin, fg_color="transparent")
            head.pack(fill="x", pady=(0, 6))
            ctk.CTkLabel(head, text="Directiva para el asistente", font=self._font(12, "bold"), text_color=p["sub"]).pack(side="left")
            self.assistant_template = ctk.CTkOptionMenu(head, values=list(self.direct_template().keys()), width=260, command=self._assistant_apply_template)
            self.assistant_template.pack(side="right")
            self.assistant_prompt = ctk.CTkTextbox(pin, fg_color=p["card2"], text_color=p["text"], border_width=1, border_color=p["border"], corner_radius=12, height=110, wrap="word")
            self.assistant_prompt.pack(fill="x")
            btns = ctk.CTkFrame(pin, fg_color="transparent")
            btns.pack(fill="x", pady=(10, 0))
            self.assistant_send_btn = self._btn(btns, "▶  Ejecutar asistente", self.assistant_send)
            self.assistant_send_btn.pack(side="left", padx=(0, 8))
            self._btn(btns, "Continuar sesión", self.assistant_continue, ghost=True).pack(side="left", padx=(0, 8))
            self._btn(btns, "Terminal interactivo", self.assistant_open_terminal, ghost=True).pack(side="left", padx=(0, 8))
            self._btn(btns, "Detener", self.assistant_stop, ghost=True).pack(side="left", padx=(0, 8))
            self._btn(btns, "Limpiar", self.assistant_clear, ghost=True).pack(side="right")

            console_card = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            console_card.grid(row=2, column=0, sticky="nsew")
            console_card.grid_rowconfigure(1, weight=1)
            console_card.grid_columnconfigure(0, weight=1)
            chead = ctk.CTkFrame(console_card, fg_color="transparent")
            chead.grid(row=0, column=0, sticky="ew", padx=18, pady=(12, 6))
            ctk.CTkLabel(chead, text="Consola del asistente", font=self._font(12, "bold"), text_color=p["sub"]).pack(side="left")
            self.assistant_console = ctk.CTkTextbox(console_card, fg_color=p["card2"], text_color=p["text"], border_width=1, border_color=p["border"], corner_radius=12, font=ctk.CTkFont(family="Consolas", size=11), wrap="word")
            self.assistant_console.grid(row=1, column=0, sticky="nsew", padx=14, pady=(0, 14))
            self.assistant_console.insert("1.0", "El asistente está listo. Elegí un proyecto y escribí qué querés hacer.\n")
            return frame

        def _build_tasks_view(self, parent):
            p = self.pal
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            bar = ctk.CTkFrame(frame, fg_color="transparent")
            bar.pack(fill="x", pady=(0, 8))
            ctk.CTkLabel(bar, text="Filtrar:", font=self._font(12, "bold"), text_color=p["sub"]).pack(side="left", padx=(0, 8))
            self.filter_app = ctk.CTkOptionMenu(bar, values=["Todas"], width=180, command=lambda _v: self.render_tasks())
            self.filter_app.pack(side="left", padx=(0, 8))
            self.filter_status = ctk.CTkOptionMenu(bar, values=["Todos", "Pendiente", "En curso", "Hecho", "Cancelado"], width=150, command=lambda _v: self.render_tasks())
            self.filter_status.pack(side="left", padx=(0, 8))
            self._btn(bar, "Nueva tarea", lambda: self.task_dialog(None, None), ghost=True).pack(side="right")
            self.tasks_scroll = ctk.CTkScrollableFrame(frame, fg_color="transparent")
            self.tasks_scroll.pack(fill="both", expand=True)
            return frame

        def _build_log_view(self, parent):
            p = self.pal
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            bar = ctk.CTkFrame(frame, fg_color="transparent")
            bar.pack(fill="x", pady=(0, 8))
            ctk.CTkLabel(bar, text="Registro de acciones y directivas", font=self._font(13, "bold"), text_color=p["text"]).pack(side="left")
            self._btn(bar, "Actualizar", self.render_log, ghost=True).pack(side="right", padx=(0, 8))
            self._btn(bar, "Abrir carpeta", lambda: self.open_path(BASE_DIR), ghost=True).pack(side="right", padx=(0, 8))
            self.log_box = ctk.CTkTextbox(frame, fg_color=p["card"], text_color=p["text"], border_width=1, border_color=p["border"], corner_radius=12, font=ctk.CTkFont(family="Consolas", size=11))
            self.log_box.pack(fill="both", expand=True)
            return frame

        def _build_settings_view(self, parent):
            p = self.pal
            frame = ctk.CTkFrame(parent, fg_color="transparent")
            card = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            card.pack(fill="x", pady=(0, 12))
            inner = ctk.CTkFrame(card, fg_color="transparent")
            inner.pack(fill="x", padx=20, pady=18)
            ctk.CTkLabel(inner, text="Preferencias", font=self._font(15, "bold"), text_color=p["text"]).pack(anchor="w")
            row = ctk.CTkFrame(inner, fg_color="transparent")
            row.pack(fill="x", pady=(12, 6))
            ctk.CTkLabel(row, text="Tema", font=self._font(12), text_color=p["sub"], width=150, anchor="w").pack(side="left")
            self.theme_menu = ctk.CTkOptionMenu(row, values=["Oscuro", "Claro"], width=160, command=self.change_theme)
            self.theme_menu.set("Oscuro" if self.mode == "dark" else "Claro")
            self.theme_menu.pack(side="left")
            row2 = ctk.CTkFrame(inner, fg_color="transparent")
            row2.pack(fill="x", pady=6)
            ctk.CTkLabel(row2, text="Canal OTA", font=self._font(12), text_color=p["sub"], width=150, anchor="w").pack(side="left")
            self.channel_entry = ctk.CTkEntry(row2, width=200)
            self.channel_entry.insert(0, str((self.cfg.get("settings") or {}).get("otaChannel") or "preview"))
            self.channel_entry.pack(side="left")
            row3 = ctk.CTkFrame(inner, fg_color="transparent")
            row3.pack(fill="x", pady=6)
            ctk.CTkLabel(row3, text="Comando opencode", font=self._font(12), text_color=p["sub"], width=150, anchor="w").pack(side="left")
            self.cmd_entry = ctk.CTkEntry(row3, width=260)
            self.cmd_entry.insert(0, str((self.cfg.get("settings") or {}).get("opencodeCmd") or "opencode"))
            self.cmd_entry.pack(side="left")
            row4 = ctk.CTkFrame(inner, fg_color="transparent")
            row4.pack(fill="x", pady=6)
            ctk.CTkLabel(row4, text="Canal diagnóstico", font=self._font(12), text_color=p["sub"], width=150, anchor="w").pack(side="left")
            self.topic_entry = ctk.CTkEntry(row4, width=300)
            self.topic_entry.insert(0, str((self.cfg.get("settings") or {}).get("telemetryTopic") or TELEMETRY_TOPIC))
            self.topic_entry.pack(side="left")
            self._btn(inner, "Guardar ajustes", self.save_settings).pack(anchor="w", pady=(14, 0))

            paths = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            paths.pack(fill="x")
            pin = ctk.CTkFrame(paths, fg_color="transparent")
            pin.pack(fill="x", padx=20, pady=18)
            ctk.CTkLabel(pin, text="Archivos", font=self._font(15, "bold"), text_color=p["text"]).pack(anchor="w")
            for label, path in (("apps.json", CONFIG_PATH), ("tasks.json", TASKS_PATH), ("panel.log", LOG_PATH)):
                r = ctk.CTkFrame(pin, fg_color="transparent")
                r.pack(fill="x", pady=4)
                ctk.CTkLabel(r, text=label, font=self._font(12, "bold"), text_color=p["sub"], width=120, anchor="w").pack(side="left")
                ctk.CTkLabel(r, text=path, font=self._font(11), text_color=p["sub"], anchor="w").pack(side="left")
                self._btn(r, "Abrir", lambda pth=path: self.open_path(pth), ghost=True, width=70, height=26).pack(side="right")
            self._btn(pin, "Abrir carpeta de datos", lambda: self.open_path(BASE_DIR), ghost=True).pack(anchor="w", pady=(12, 0))

            guide = ctk.CTkFrame(frame, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            guide.pack(fill="x", pady=(12, 0))
            gin = ctk.CTkFrame(guide, fg_color="transparent")
            gin.pack(fill="x", padx=20, pady=18)
            ctk.CTkLabel(gin, text="Cómo funciona", font=self._font(15, "bold"), text_color=p["text"]).pack(anchor="w")
            txt = (
                "PanelApps es el centro de mando. Cada app tiene su manifiesto version.json, su carpeta de proyecto y sus tareas.\n"
                "Asistente abre una terminal con opencode en la carpeta del proyecto y la directiva redactada.\n"
                "Publicar OTA ejecuta eas update en una terminal para que las instalaciones se actualicen solas.\n"
                "Diagnóstico recibe errores/sugerencias de los dispositivos por ntfy.sh (gratis) y los envía al asistente.\n"
                "El registro guarda cada acción en panel.log y cada directiva en tasks.json."
            )
            ctk.CTkLabel(gin, text=txt, font=self._font(12), text_color=p["sub"], justify="left", anchor="w", wraplength=820).pack(anchor="w", pady=(8, 0))
            return frame

        def _btn(self, parent, text, command, ghost=False, width=None, height=34):
            p = self.pal
            kwargs = {
                "text": text,
                "command": command,
                "height": height,
                "corner_radius": 10,
                "font": self._font(12, "bold"),
                "fg_color": p["ghost"] if ghost else p["accent"],
                "hover_color": p["ghost_hover"] if ghost else p["accent_hover"],
                "text_color": p["text"] if ghost else p["accent_text"],
            }
            if width:
                kwargs["width"] = width
            return ctk.CTkButton(parent, **kwargs)

        def _chip(self, parent, text, fg, fg_text):
            return ctk.CTkLabel(parent, text=text, font=self._font(11, "bold"), fg_color=fg, text_color=fg_text, corner_radius=999, padx=10, pady=3)

        def show_view(self, name):
            self.active_view = name
            for key, view in self.views.items():
                if key == name:
                    view.grid()
                else:
                    view.grid_remove()
            titles = {
                "home": ("Inicio", "Estado general y accesos rápidos"),
                "assistant": ("Asistente IA", "Dirigí modificaciones y actualizaciones con opencode"),
                "diagnostics": ("Diagnóstico", "Errores y sugerencias de los dispositivos"),
                "apps": ("Aplicaciones", "Estado, versiones y tareas de cada app"),
                "updates": ("Actualizaciones", "Publicá y revisá OTA por aplicación"),
                "tasks": ("Tareas", "Directivas y trabajo pendiente por app"),
                "log": ("Registro", "Historial persistente de acciones"),
                "settings": ("Ajustes", "Temas, canal OTA y archivos"),
            }
            title, subtitle = titles.get(name, ("PanelApps", ""))
            self.title_label.configure(text=title)
            self.subtitle_label.configure(text=subtitle)
            for key, btn in self.nav_buttons.items():
                if key == name:
                    btn.configure(fg_color=self.pal["ghost"], text_color=self.pal["text"])
                else:
                    btn.configure(fg_color="transparent", text_color=self.pal["sub"])
            if name == "home":
                self.render_home()
            elif name == "assistant":
                self.refresh_assistant_apps()
            elif name == "diagnostics":
                self.render_diagnostics()
                self.diag_refresh()
            elif name == "apps":
                self.render_apps()
            elif name == "updates":
                self.render_updates()
            elif name == "tasks":
                self.render_tasks()
            elif name == "log":
                self.render_log()
            elif name == "settings":
                pass

        def set_status(self, text):
            try:
                self.status_var.set(text)
            except Exception:
                pass

        def app_by_id(self, app_id):
            for app in self.cfg.get("apps", []):
                if app.get("id") == app_id:
                    return app
            return None

        def tasks_of(self, app_id, status=None):
            items = [t for t in self.tasks_data.get("tasks", []) if t.get("appId") == app_id]
            if status:
                items = [t for t in items if t.get("status") == status]
            return items

        def pending_count(self, app_id):
            return len(self.tasks_of(app_id, "pendiente")) + len(self.tasks_of(app_id, "en_curso"))

        def refresh(self):
            if self.refreshing:
                return
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            apps = list(self.cfg.get("apps", []))
            if not apps:
                self.render_apps()
                self.set_status("No hay apps. Usá “Agregar app”.")
                return
            self.refreshing = True
            self.set_status("Actualizando manifiestos y estado…")

            def work():
                results = {}
                for app in apps:
                    try:
                        results[app["id"]] = check_app(app)
                    except Exception as e:
                        results[app["id"]] = {
                            "id": app.get("id"),
                            "name": app.get("name") or "(sin nombre)",
                            "version": "—",
                            "versionCode": "",
                            "status": "Offline",
                            "latency": "—",
                            "notes": str(e),
                            "apk": "",
                            "page": app.get("pageUrl") or "",
                            "publishedAt": "",
                            "ok": False,
                        }
                self.after(0, lambda: self._apply_refresh(results))

            threading.Thread(target=work, daemon=True).start()

        def _apply_refresh(self, results):
            self.results = results
            for app in self.cfg.get("apps", []):
                st = results.get(app.get("id"))
                if not st:
                    continue
                cur = str(st.get("version") or "—")
                prev = str(app.get("lastVersion") or "")
                if cur not in ("", "—") and prev and cur != prev:
                    app["updateAvailable"] = True
                    log(f"NUEVA VERSION {app.get('name')}: {prev} -> {cur}")
                app["lastVersion"] = cur if cur != "—" else prev
                if st.get("versionCode"):
                    app["lastVersionCode"] = str(st.get("versionCode"))
                app["lastNotes"] = str(st.get("notes") or app.get("lastNotes") or "")
                app["lastChecked"] = now_iso()
                app["lastStatus"] = str(st.get("status") or "")
            save_json(CONFIG_PATH, self.cfg)
            online = sum(1 for r in results.values() if str(r.get("status", "")).startswith("Online"))
            self.set_status(f"Actualizado {datetime.now().strftime('%H:%M:%S')} · {online}/{len(results)} online · registro guardado")
            try:
                color = self.pal["ok"] if online == len(results) and results else self.pal["warn"]
                self.side_status.configure(text=f"● {online}/{len(results)} apps online", text_color=color)
            except Exception:
                pass
            self.render_home()
            self.render_updates()
            self.render_apps()
            self.render_tasks()
            self.render_diagnostics()
            self.refreshing = False

        def _auto(self):
            if self.active_view in ("home", "apps", "updates", "tasks"):
                self.refresh()
            self.after(REFRESH_MS, self._auto)

        def _auto_diag(self):
            self.diag_refresh()
            self.after(15000, self._auto_diag)

        def render_apps(self):
            if not hasattr(self, "apps_scroll"):
                return
            for w in self.apps_scroll.winfo_children():
                w.destroy()
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            apps = self.cfg.get("apps", [])
            if not apps:
                ctk.CTkLabel(self.apps_scroll, text="No hay aplicaciones. Agregá una para empezar.", font=self._font(13), text_color=self.pal["sub"]).pack(pady=40)
                return
            for app in apps:
                st = self.results.get(app.get("id"))
                if not st:
                    st = {
                        "version": app.get("lastVersion") or "—",
                        "versionCode": app.get("lastVersionCode") or "",
                        "status": app.get("lastStatus") or "Sin consultar",
                        "latency": "—",
                        "notes": app.get("lastNotes") or "",
                        "apk": app.get("apkUrl") or "",
                        "page": app.get("pageUrl") or "",
                        "publishedAt": "",
                        "ok": False,
                    }
                self._app_card(self.apps_scroll, app, st)

        def _status_colors(self, status):
            p = self.pal
            s = str(status or "").lower()
            if s.startswith("online"):
                return p["ok"], p["ok_text"]
            if "error" in s:
                return p["warn"], p["warn_text"]
            if s.startswith("offline"):
                return p["bad"], p["bad_text"]
            return p["chip"], p["chip_text"]

        def _app_card(self, parent, app, st):
            p = self.pal
            card = ctk.CTkFrame(parent, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            card.pack(fill="x", padx=2, pady=8)

            head = ctk.CTkFrame(card, fg_color="transparent")
            head.pack(fill="x", padx=18, pady=(16, 6))
            ctk.CTkLabel(head, text=str(app.get("name")), font=self._font(17, "bold"), text_color=p["text"]).pack(side="left")
            sc, sct = self._status_colors(st.get("status"))
            self._chip(head, str(st.get("status") or "-"), sc, sct).pack(side="right")
            if app.get("updateAvailable"):
                self._chip(head, "Nueva versión", p["warn"], p["warn_text"]).pack(side="right", padx=(0, 6))
            pend = self.pending_count(app.get("id"))
            if pend:
                self._chip(head, f"{pend} tarea{'s' if pend != 1 else ''}", p["chip"], p["chip_text"]).pack(side="right", padx=(0, 6))

            meta = ctk.CTkFrame(card, fg_color="transparent")
            meta.pack(fill="x", padx=18, pady=(2, 0))
            web_version = str(st.get("version") or "-")
            web_vcode = str(st.get("versionCode") or "")
            creator_version, creator_code = local_app_version(app)
            consumer = installed_android_info(app)
            consumer_txt = "-"
            if consumer.get("installed"):
                consumer_txt = str(consumer.get("versionName") or "-")
                vc = str(consumer.get("versionCode") or "")
                if vc:
                    consumer_txt += f" (código {vc})"
            elif consumer.get("error"):
                consumer_txt = str(consumer.get("error"))
            bits = [
                ("Versión creador (código)", f"{creator_version}" + (f"  ·  código {creator_code}" if creator_code else "")),
                ("Versión consumidor (instalada)", consumer_txt),
                ("Versión web publicada", f"{web_version}" + (f"  ·  código {web_vcode}" if web_vcode else "")),
                ("Latencia", str(st.get("latency") or "-")),
                ("Canal", str(app.get("channel") or "preview")),
                ("Última sync", str(app.get("lastChecked") or "-")),
            ]
            row = ctk.CTkFrame(meta, fg_color="transparent")
            row.pack(fill="x")
            for i, (label, value) in enumerate(bits):
                cell = ctk.CTkFrame(row, fg_color="transparent")
                cell.grid(row=i // 3, column=i % 3, sticky="w", padx=(0, 26), pady=(0, 8))
                ctk.CTkLabel(cell, text=label, font=self._font(10, "bold"), text_color=p["sub"], anchor="w").pack(anchor="w")
                ctk.CTkLabel(cell, text=value, font=self._font(12), text_color=p["text"], anchor="w", wraplength=260, justify="left").pack(anchor="w")

            notes = str(st.get("notes") or "")
            if notes:
                ctk.CTkLabel(card, text=notes, font=self._font(12), text_color=p["sub"], justify="left", anchor="w", wraplength=820).pack(fill="x", padx=18, pady=(8, 0))

            proj = str(app.get("projectDir") or "")
            if proj:
                ctk.CTkLabel(card, text="Proyecto: " + proj, font=self._font(10), text_color=p["sub"], anchor="w").pack(fill="x", padx=18, pady=(6, 0))
            buttons = ctk.CTkFrame(card, fg_color="transparent")
            buttons.pack(fill="x", padx=18, pady=(12, 16))
            self._btn(buttons, "Abrir web", lambda a=app, s=st: self.open_page(a, s), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(buttons, "APK", lambda a=app, s=st: self.download_apk(a, s), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(buttons, "Instalar USB", lambda a=app, s=st: self.install_usb(a, s), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(buttons, "Asistente opencode", lambda a=app: self.directive_dialog(a)).pack(side="left", padx=(0, 6))
            self._btn(buttons, "Tarea", lambda a=app: self.task_dialog(a, None), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(buttons, "Editar", lambda a=app: self.app_dialog(a), ghost=True).pack(side="left", padx=(0, 6))
            if app.get("updateAvailable"):
                self._btn(buttons, "Marcar visto", lambda a=app: self.clear_update(a), ghost=True).pack(side="right")
            else:
                self._btn(buttons, "Carpeta", lambda a=app: self.open_folder(a), ghost=True).pack(side="right")

        def clear_update(self, app):
            app["updateAvailable"] = False
            save_json(CONFIG_PATH, self.cfg)
            log(f"VISTO {app.get('name')} version {app.get('lastVersion')}")
            self.render_apps()

        def _summary(self):
            apps = self.cfg.get("apps", [])
            online = 0
            for a in apps:
                st = self.results.get(a.get("id")) or {}
                status = str(st.get("status") or a.get("lastStatus") or "")
                if status.lower().startswith("online"):
                    online += 1
            pending = len([t for t in self.tasks_data.get("tasks", []) if t.get("status") in ("pendiente", "en_curso")])
            updates = len([a for a in apps if a.get("updateAvailable")])
            return len(apps), online, pending, updates

        def render_home(self):
            if not hasattr(self, "home_scroll"):
                return
            for w in self.home_scroll.winfo_children():
                w.destroy()
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            p = self.pal
            total, online, pending, updates = self._summary()

            hero = ctk.CTkFrame(self.home_scroll, fg_color=p["card"], corner_radius=18, border_width=1, border_color=p["border"])
            hero.pack(fill="x", padx=2, pady=(0, 14))
            hin = ctk.CTkFrame(hero, fg_color="transparent")
            hin.pack(fill="x", padx=22, pady=20)
            left = ctk.CTkFrame(hin, fg_color="transparent")
            left.pack(side="left", fill="x", expand=True)
            ctk.CTkLabel(left, text="Centro de comando", font=self._font(22, "bold"), text_color=p["text"], anchor="w").pack(anchor="w")
            ctk.CTkLabel(left, text="Monitoreá, actualizá y dirigí tus apps con el asistente IA integrado.", font=self._font(12), text_color=p["sub"], anchor="w").pack(anchor="w", pady=(2, 0))
            right = ctk.CTkFrame(hin, fg_color="transparent")
            right.pack(side="right")
            self._btn(right, "✦  Abrir asistente", lambda: self.show_view("assistant")).pack(side="left", padx=(0, 8))
            self._btn(right, "Publicar OTA", lambda: self.publish_ota_dialog(None), ghost=True).pack(side="left")

            kpis = ctk.CTkFrame(self.home_scroll, fg_color="transparent")
            kpis.pack(fill="x", pady=(0, 14))
            for i in range(4):
                kpis.grid_columnconfigure(i, weight=1, uniform="kpi")
            self._kv_card(kpis, "APPS", total, "en el panel").grid(row=0, column=0, sticky="ew", padx=(0, 8))
            self._kv_card(kpis, "ONLINE", f"{online}/{total}", "estado actual", accent=p["ok"]).grid(row=0, column=1, sticky="ew", padx=4)
            self._kv_card(kpis, "TAREAS", pending, "pendientes / en curso", accent=p["warn"]).grid(row=0, column=2, sticky="ew", padx=4)
            self._kv_card(kpis, "ACTUALIZACIONES", updates, "versiones nuevas", accent=p["accent2"]).grid(row=0, column=3, sticky="ew", padx=(8, 0))

            ctk.CTkLabel(self.home_scroll, text="Estado por aplicación", font=self._font(14, "bold"), text_color=p["text"], anchor="w").pack(anchor="w", pady=(6, 8))
            if not self.cfg.get("apps"):
                ctk.CTkLabel(self.home_scroll, text="No hay apps. Usá “Agregar app”.", font=self._font(12), text_color=p["sub"]).pack(anchor="w", pady=20)
            for app in self.cfg.get("apps", []):
                self._home_app_row(self.home_scroll, app)
            self.refresh_assistant_apps()

        def _home_app_row(self, parent, app):
            p = self.pal
            st = self.results.get(app.get("id")) or {
                "version": app.get("lastVersion") or "—",
                "status": app.get("lastStatus") or "Sin consultar",
                "latency": "—",
            }
            card = ctk.CTkFrame(parent, fg_color=p["card"], corner_radius=14, border_width=1, border_color=p["border"])
            card.pack(fill="x", padx=2, pady=6)
            row = ctk.CTkFrame(card, fg_color="transparent")
            row.pack(fill="x", padx=16, pady=12)
            online = str(st.get("status", "")).lower().startswith("online")
            ctk.CTkLabel(row, text="●", font=self._font(16, "bold"), text_color=p["ok"] if online else p["bad"], width=18).pack(side="left", padx=(0, 10))
            info = ctk.CTkFrame(row, fg_color="transparent")
            info.pack(side="left", fill="x", expand=True)
            ctk.CTkLabel(info, text=str(app.get("name")), font=self._font(14, "bold"), text_color=p["text"], anchor="w").pack(anchor="w")
            ctk.CTkLabel(info, text=f"v{st.get('version', '—')} · {st.get('status', '—')} · {st.get('latency', '—')} · canal {app.get('channel', 'preview')}", font=self._font(11), text_color=p["sub"], anchor="w").pack(anchor="w")
            acts = ctk.CTkFrame(row, fg_color="transparent")
            acts.pack(side="right")
            self._btn(acts, "Asistente", lambda a=app: self.assistant_focus(a), ghost=True, height=30).pack(side="left", padx=(0, 6))
            self._btn(acts, "OTA", lambda a=app: self.publish_ota_dialog(a), ghost=True, height=30).pack(side="left", padx=(0, 6))
            self._btn(acts, "Web", lambda a=app, s=st: self.open_page(a, s), ghost=True, height=30).pack(side="left")

        def render_updates(self):
            if not hasattr(self, "updates_scroll"):
                return
            for w in self.updates_scroll.winfo_children():
                w.destroy()
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            p = self.pal
            note = ctk.CTkFrame(self.updates_scroll, fg_color=p["card"], corner_radius=16, border_width=1, border_color=p["border"])
            note.pack(fill="x", padx=2, pady=(0, 12))
            nin = ctk.CTkFrame(note, fg_color="transparent")
            nin.pack(fill="x", padx=18, pady=14)
            ctk.CTkLabel(nin, text="Actualizaciones OTA", font=self._font(15, "bold"), text_color=p["text"]).pack(anchor="w")
            ctk.CTkLabel(nin, text="Publicá una actualización JS con EAS. Las apps instaladas la descargan y aplican solas al iniciar (el runtime debe coincidir).", font=self._font(11), text_color=p["sub"], wraplength=860, justify="left").pack(anchor="w", pady=(2, 10))
            row = ctk.CTkFrame(nin, fg_color="transparent")
            row.pack(fill="x")
            self._btn(row, "Publicar OTA", lambda: self.publish_ota_dialog(None)).pack(side="left", padx=(0, 8))
            self._btn(row, "Actualizar estado", self.refresh, ghost=True).pack(side="left")
            if not self.cfg.get("apps"):
                ctk.CTkLabel(self.updates_scroll, text="No hay apps registradas.", font=self._font(12), text_color=p["sub"]).pack(anchor="w", pady=20)
                return
            for app in self.cfg.get("apps", []):
                st = self.results.get(app.get("id")) or {}
                card = ctk.CTkFrame(self.updates_scroll, fg_color=p["card"], corner_radius=14, border_width=1, border_color=p["border"])
                card.pack(fill="x", padx=2, pady=6)
                cin = ctk.CTkFrame(card, fg_color="transparent")
                cin.pack(fill="x", padx=16, pady=14)
                head = ctk.CTkFrame(cin, fg_color="transparent")
                head.pack(fill="x")
                ctk.CTkLabel(head, text=str(app.get("name")), font=self._font(15, "bold"), text_color=p["text"]).pack(side="left")
                self._chip(head, "canal " + str(app.get("channel") or "preview"), p["chip"], p["chip_text"]).pack(side="right")
                ctk.CTkLabel(cin, text=f"versión {st.get('version') or app.get('lastVersion') or '—'} · código {st.get('versionCode') or app.get('lastVersionCode') or '—'} · publicado {st.get('publishedAt') or app.get('publishedAt') or '—'}", font=self._font(11), text_color=p["sub"], anchor="w").pack(anchor="w", pady=(6, 8))
                acts = ctk.CTkFrame(cin, fg_color="transparent")
                acts.pack(fill="x")
                self._btn(acts, "Publicar OTA", lambda a=app: self.publish_ota_dialog(a)).pack(side="left", padx=(0, 8))
                self._btn(acts, "Ver manifiesto", lambda a=app: self.open_manifest(a), ghost=True).pack(side="left", padx=(0, 8))
                self._btn(acts, "Abrir web", lambda a=app, s=st: self.open_page(a, s), ghost=True).pack(side="left")

        def open_manifest(self, app):
            url = str(app.get("manifestUrl") or "")
            if url:
                webbrowser.open(url)

        def _assistant_target(self):
            name = self.assistant_menu.get() if hasattr(self, "assistant_menu") else ""
            for app in self.cfg.get("apps", []):
                if str(app.get("name")) == name:
                    return app
            return None

        def refresh_assistant_apps(self):
            if not hasattr(self, "assistant_menu"):
                return
            names = [str(a.get("name")) for a in self.cfg.get("apps", [])] or ["—"]
            try:
                self.assistant_menu.configure(values=names)
                if self.assistant_menu.get() not in names:
                    self.assistant_menu.set(names[0])
            except Exception:
                pass

        def assistant_focus(self, app):
            self.show_view("assistant")
            self.refresh_assistant_apps()
            if app:
                self.assistant_menu.set(str(app.get("name")))

        def _assistant_apply_template(self, value):
            text = self.direct_template().get(value, "")
            try:
                self.assistant_prompt.delete("1.0", "end")
                if text:
                    self.assistant_prompt.insert("1.0", text)
            except Exception:
                pass

        def _assistant_write(self, text):
            try:
                self.assistant_console.insert("end", text)
                self.assistant_console.see("end")
            except Exception:
                pass

        def assistant_clear(self):
            try:
                self.assistant_console.delete("1.0", "end")
            except Exception:
                pass

        def _assistant_set_busy(self, busy, state=None):
            self.assistant_busy = busy
            try:
                self.assistant_send_btn.configure(state="disabled" if busy else "normal")
                self.assistant_state.configure(text=state or ("Ejecutando…" if busy else "Listo"), text_color=self.pal["warn"] if busy else self.pal["sub"])
            except Exception:
                pass

        def assistant_send(self):
            self._assistant_run(continue_last=False)

        def assistant_continue(self):
            self._assistant_run(continue_last=True)

        def _assistant_run(self, continue_last=False, existing_task_id=None, force_auto=None):
            if self.assistant_busy:
                return
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            app = self._assistant_target()
            if not app:
                messagebox.showinfo("PanelApps", "Agregá una app con carpeta de proyecto.", parent=self)
                return
            project_dir = str(app.get("projectDir") or "").strip()
            if not project_dir or not os.path.isdir(project_dir):
                messagebox.showerror("PanelApps", "La carpeta del proyecto no existe. Editala en la app.", parent=self)
                return
            directive = self.assistant_prompt.get("1.0", "end").strip()
            if not directive and not continue_last:
                messagebox.showwarning("PanelApps", "Escribí una directiva para el asistente.", parent=self)
                return
            cmd = resolve_opencode((self.cfg.get("settings") or {}).get("opencodeCmd") or "opencode")
            args = [cmd, "run", "--dir", project_dir]
            if continue_last:
                args.append("--continue")
            auto = bool(self.assistant_auto.get()) if force_auto is None else bool(force_auto)
            if auto:
                args.append("--auto")
            if directive:
                args.append(directive)
            title = (directive.split("\n")[0][:70] if directive else "Continuar sesión")
            if existing_task_id:
                task = update_task(self.tasks_data, existing_task_id, directive=directive, status="en_curso") or {}
                self.tasks_data = load_tasks()
            else:
                task = add_task(self.tasks_data, app.get("id"), title, directive, "en_curso")
                self.tasks_data = load_tasks()
            self._assistant_write(f"\n──── {datetime.now().strftime('%H:%M:%S')} · {app.get('name')} ────\n")
            self._assistant_write(f"$ opencode run --dir {project_dir}{' --continue' if continue_last else ''}{' --auto' if auto else ''}\n")
            self._assistant_set_busy(True)
            try:
                proc = subprocess.Popen(
                    args,
                    cwd=project_dir,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                    creationflags=CREATE_NO_WINDOW,
                )
            except Exception as e:
                self._assistant_set_busy(False)
                log(f"ERROR opencode run {e}")
                self._assistant_write(f"[error] {e}\n")
                return
            self.assistant_proc = proc

            def reader():
                try:
                    for line in proc.stdout:
                        self.after(0, lambda l=line: self._assistant_write(l))
                except Exception as e:
                    self.after(0, lambda e=e: self._assistant_write(f"[error] {e}\n"))
                code = proc.wait()

                def done():
                    self.assistant_proc = None
                    self._assistant_set_busy(False, f"Terminado (código {code})")
                    self._assistant_write(f"\n──── fin · código {code} ────\n")
                    self.tasks_data = load_tasks()
                    update_task(self.tasks_data, task["id"], status="hecho" if code == 0 else "pendiente")
                    log(f"OPENCODE run fin app={app.get('name')} code={code}")
                    self.render_tasks()
                    self.render_apps()
                    self.render_home()

                self.after(0, done)

            threading.Thread(target=reader, daemon=True).start()
            self.set_status("Asistente ejecutándose…")

        def assistant_stop(self):
            proc = self.assistant_proc
            if proc and proc.poll() is None:
                try:
                    proc.terminate()
                except Exception:
                    pass
                self._assistant_write("\n[detenido por el usuario]\n")
            self._assistant_set_busy(False, "Detenido")

        def assistant_open_terminal(self):
            self.cfg = load_config()
            app = self._assistant_target()
            if not app:
                messagebox.showinfo("PanelApps", "Agregá una app con carpeta de proyecto.", parent=self)
                return
            project_dir = str(app.get("projectDir") or "").strip()
            if not project_dir or not os.path.isdir(project_dir):
                messagebox.showerror("PanelApps", "La carpeta del proyecto no existe.", parent=self)
                return
            cmd = str((self.cfg.get("settings") or {}).get("opencodeCmd") or "opencode")
            lines = [
                "$Host.UI.RawUI.WindowTitle = " + ps_quote("opencode · " + str(app.get("name"))),
                "Set-Location -LiteralPath " + ps_quote(project_dir),
                "& " + ps_quote(cmd) + " " + ps_quote(project_dir),
            ]
            try:
                launch_script("\r\n".join(lines) + "\r\n", project_dir)
            except Exception as e:
                messagebox.showerror("PanelApps", str(e), parent=self)

        def _diag_topic(self):
            self.cfg = load_config()
            return str((self.cfg.get("settings") or {}).get("telemetryTopic") or TELEMETRY_TOPIC).strip() or TELEMETRY_TOPIC

        def diag_refresh(self):
            if self.diag_busy:
                return
            topic = self._diag_topic()
            self.diag_busy = True
            try:
                self.diag_state.configure(text="Consultando…", text_color=self.pal["warn"])
            except Exception:
                pass
            since = "all" if not self.diag_last else str(int(self.diag_last))
            url = f"{NTFY_BASE}/{topic}/json?poll=1&since={since}"

            def work():
                events = []
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "PanelApps/1.0"})
                    with urllib.request.urlopen(req, timeout=15) as r:
                        text = r.read().decode("utf-8", "replace")
                    for raw in text.splitlines():
                        raw = raw.strip()
                        if not raw:
                            continue
                        try:
                            item = json.loads(raw)
                        except Exception:
                            continue
                        if item.get("event") != "message":
                            continue
                        body = item.get("message") or ""
                        try:
                            payload = json.loads(body)
                        except Exception:
                            payload = {"kind": "log", "message": str(body)[:2000]}
                        payload["_id"] = str(item.get("id") or "")
                        payload["_time"] = int(item.get("time") or 0)
                        events.append(payload)
                except Exception as e:
                    self.after(0, lambda e=e: self._diag_error(e))
                    return
                self.after(0, lambda: self._apply_diag(events))

            threading.Thread(target=work, daemon=True).start()

        def _diag_error(self, e):
            self.diag_busy = False
            try:
                self.diag_state.configure(text=f"Error: {e}", text_color=self.pal["bad"])
            except Exception:
                pass

        def _apply_diag(self, events):
            self.diag_busy = False
            added = 0
            for ev in events:
                key = ev.get("_id") or f"{ev.get('_time')}-{ev.get('kind')}-{ev.get('message')}"
                if key in self.diag_seen:
                    continue
                self.diag_seen.add(key)
                self.diag_events.append(ev)
                added += 1
                t = int(ev.get("_time") or 0)
                if t > self.diag_last:
                    self.diag_last = t
            self.diag_events.sort(key=lambda e: int(e.get("_time") or 0), reverse=True)
            self.diag_events = self.diag_events[:200]
            save_diag_state({
                "events": self.diag_events,
                "seen": list(self.diag_seen),
                "last": self.diag_last,
            })
            log(f"DIAG recibidos +{added} guardados total={len(self.diag_events)}")
            if added:
                self._queue_diag_tasks(events)
            try:
                self.diag_state.configure(text=f"{len(self.diag_events)} eventos guardados | +{added} nuevos | {datetime.now().strftime('%H:%M:%S')}", text_color=self.pal["sub"])
            except Exception:
                pass
            self.render_diagnostics()
            self._process_pending_orders()

        def _recover_pending_orders(self):
            self.tasks_data = load_tasks()
            recovered = 0
            for t in self.tasks_data.get("tasks", []):
                if str(t.get("status")) == "en_curso" and str(t.get("notes") or "").startswith("Orden pendiente recibida"):
                    t["status"] = "pendiente"
                    t["updatedAt"] = now_iso()
                    recovered += 1
            if recovered:
                save_tasks(self.tasks_data)
                log(f"ORDEN recuperadas {recovered} tareas en curso -> pendiente")

        def _process_pending_orders(self):
            if self.assistant_busy:
                return
            self.tasks_data = load_tasks()
            pending = [
                t for t in self.tasks_data.get("tasks", [])
                if str(t.get("status")) == "pendiente"
                and not t.get("notified")
                and str(t.get("appId")) == "aesthetic-studio"
                and str(t.get("notes") or "").startswith("Orden pendiente recibida")
            ]
            if not pending:
                return
            task = pending[0]
            self.show_view("assistant")
            try:
                self.assistant_menu.set("Aesthetic Studio")
            except Exception:
                pass
            try:
                self.assistant_prompt.delete("1.0", "end")
                self.assistant_prompt.insert("1.0", str(task.get("directive") or ""))
            except Exception:
                pass
            update_task(
                self.tasks_data,
                task.get("id"),
                notified=True,
                notes="Orden pendiente recibida del dispositivo; requiere aprobación manual para ejecutarse.",
            )
            self.tasks_data = load_tasks()
            log(f"ORDEN pendiente lista para revisión {task.get('id')} (aprobación manual requerida)")
            self._assistant_write(
                f"\n[pending] Diagnóstico {task.get('id')} listo para revisar. "
                "Por seguridad no se ejecuta automáticamente: revisá la directiva y usá ▶ Ejecutar asistente.\n"
            )
            self.set_status("Diagnóstico pendiente: revisá y ejecutá manualmente.")

        def _queue_diag_tasks(self, events):
            if not events:
                return
            self.tasks_data = load_tasks()
            tasks = self.tasks_data.setdefault("tasks", [])
            existing = {str(t.get("id") or "") for t in tasks}
            added = 0
            for ev in events:
                key = ev.get("_id") or f"{ev.get('_time')}-{ev.get('kind')}-{ev.get('message')}"
                task_id = f"diag-{key}"[:48]
                if task_id in existing:
                    continue
                kind = str(ev.get("kind") or "log")
                message = str(ev.get("message") or ev.get("error") or "(sin mensaje)")[:400]
                directive = (
                    f"Diagnóstico recibido desde un dispositivo instalado de Aesthetic Studio.\n"
                    f"ID: {key}\n"
                    f"Tipo: {kind}\n"
                    f"Versión: {ev.get('appVersion') or '-'} | Plataforma: {ev.get('platform') or '-'} | Canal: {ev.get('channel') or '-'}\n"
                    f"Mensaje: {message}\n\n"
                    "Analizá la causa, aplicá la corrección o mejora en el código y dejá el proyecto listo "
                    "para publicar por OTA. Corré lint y typecheck antes de terminar."
                )
                tasks.append({
                    "id": task_id,
                    "appId": "aesthetic-studio",
                    "title": f"Diagnóstico {kind}: {message[:70]}",
                    "directive": directive,
                    "status": "pendiente",
                    "sessionId": "",
                    "notes": "Orden pendiente recibida del dispositivo; requiere aprobación manual para ejecutarse.",
                    "createdAt": now_iso(),
                    "updatedAt": now_iso(),
                })
                existing.add(task_id)
                added += 1
            if added:
                save_tasks(self.tasks_data)
                log(f"DIAG tareas creadas={added}")
                self.render_tasks()

        def render_diagnostics(self):
            if not hasattr(self, "diag_scroll"):
                return
            for w in self.diag_scroll.winfo_children():
                w.destroy()
            p = self.pal
            try:
                self.diag_topic_label.configure(text="canal " + self._diag_topic())
            except Exception:
                pass
            if not self.diag_events:
                empty = ctk.CTkFrame(self.diag_scroll, fg_color=p["card"], corner_radius=14, border_width=1, border_color=p["border"])
                empty.pack(fill="x", padx=2, pady=6)
                ctk.CTkLabel(empty, text="Sin eventos todavía. Cuando una app instalada registre un error o una sugerencia aparecerá acá.", font=self._font(12), text_color=p["sub"], wraplength=820, justify="left").pack(anchor="w", padx=18, pady=18)
                return
            for ev in self.diag_events:
                self._diag_card(ev)

        def _diag_card(self, ev):
            p = self.pal
            kind = str(ev.get("kind") or "log")
            color = p["bad"] if kind in ("error", "crash") else (p["accent2"] if kind in ("suggestion", "test") else p["warn"])
            card = ctk.CTkFrame(self.diag_scroll, fg_color=p["card"], corner_radius=14, border_width=1, border_color=p["border"])
            card.pack(fill="x", padx=2, pady=6)
            cin = ctk.CTkFrame(card, fg_color="transparent")
            cin.pack(fill="x", padx=16, pady=12)
            head = ctk.CTkFrame(cin, fg_color="transparent")
            head.pack(fill="x")
            ctk.CTkLabel(head, text=kind.upper(), font=self._font(11, "bold"), text_color=color).pack(side="left")
            ts = ev.get("_time")
            try:
                when = datetime.fromtimestamp(int(ts)).strftime("%d/%m %H:%M:%S") if ts else str(ev.get("ts") or "—")
            except Exception:
                when = str(ev.get("ts") or "—")
            ctk.CTkLabel(head, text=when, font=self._font(11), text_color=p["sub"]).pack(side="left", padx=(10, 0))
            meta = f"v{ev.get('appVersion') or '—'} · {ev.get('platform') or '—'}"
            if ev.get("channel"):
                meta += f" · {ev.get('channel')}"
            ctk.CTkLabel(head, text=meta, font=self._font(11), text_color=p["sub"]).pack(side="right")
            ctk.CTkLabel(cin, text=str(ev.get("message") or ev.get("error") or "(sin mensaje)"), font=self._font(12), text_color=p["text"], anchor="w", justify="left", wraplength=860).pack(anchor="w", pady=(6, 8))
            acts = ctk.CTkFrame(cin, fg_color="transparent")
            acts.pack(fill="x")
            self._btn(acts, "Enviar al asistente", lambda e=ev: self.diag_send_to_assistant(e)).pack(side="left", padx=(0, 8))
            self._btn(acts, "Publicar OTA", lambda: self.publish_ota_dialog(None), ghost=True).pack(side="left")

        def diag_send_to_assistant(self, ev):
            self.show_view("assistant")
            directive = (
                "Diagnóstico recibido desde un dispositivo instalado de Aesthetic Studio.\n"
                f"Tipo: {ev.get('kind')}\n"
                f"Versión: {ev.get('appVersion')} · Plataforma: {ev.get('platform')} · Canal: {ev.get('channel')}\n"
                f"Mensaje: {ev.get('message') or ev.get('error')}\n\n"
                "Analizá la causa, aplicá la corrección o mejora en el código y dejá el proyecto listo para publicar por OTA. "
                "Corré lint y typecheck antes de terminar."
            )
            try:
                self.assistant_prompt.delete("1.0", "end")
                self.assistant_prompt.insert("1.0", directive)
            except Exception:
                pass

        def diag_analyze_all(self):
            if not self.diag_events:
                messagebox.showinfo("PanelApps", "No hay eventos para analizar.", parent=self)
                return
            lines = []
            for ev in self.diag_events[:20]:
                lines.append(f"- [{ev.get('kind')}] v{ev.get('appVersion')} {ev.get('platform')}: {str(ev.get('message') or ev.get('error'))[:300]}")
            self.show_view("assistant")
            directive = (
                "Analizá estos diagnósticos de producción y proponé y aplicá correcciones y mejoras:\n"
                + "\n".join(lines)
                + "\n\nAplicá los cambios en el código, corré lint y typecheck, y dejá todo listo para publicar por OTA."
            )
            try:
                self.assistant_prompt.delete("1.0", "end")
                self.assistant_prompt.insert("1.0", directive)
            except Exception:
                pass

        def render_tasks(self):
            if not hasattr(self, "tasks_scroll"):
                return
            for w in self.tasks_scroll.winfo_children():
                w.destroy()
            self.cfg = load_config()
            self.tasks_data = load_tasks()
            names = ["Todas"] + [str(a.get("name")) for a in self.cfg.get("apps", [])]
            current = self.filter_app.get() if hasattr(self, "filter_app") else "Todas"
            self.filter_app.configure(values=names)
            if current not in names:
                current = "Todas"
                self.filter_app.set("Todas")
            status_map = {"Todos": None, "Pendiente": "pendiente", "En curso": "en_curso", "Hecho": "hecho", "Cancelado": "cancelado"}
            fstatus = status_map.get(self.filter_status.get() if hasattr(self, "filter_status") else "Todos")
            tasks = list(self.tasks_data.get("tasks", []))
            app_name_by_id = {a.get("id"): a.get("name") for a in self.cfg.get("apps", [])}
            if current != "Todas":
                selected_id = next((a.get("id") for a in self.cfg.get("apps", []) if a.get("name") == current), None)
                tasks = [t for t in tasks if t.get("appId") == selected_id]
            if fstatus:
                tasks = [t for t in tasks if t.get("status") == fstatus]
            if not tasks:
                ctk.CTkLabel(self.tasks_scroll, text="No hay tareas con ese filtro.", font=self._font(13), text_color=self.pal["sub"]).pack(pady=40)
                return
            for task in tasks:
                self._task_row(self.tasks_scroll, task, app_name_by_id.get(task.get("appId"), "(app eliminada)"))

        def _task_row(self, parent, task, app_name):
            p = self.pal
            card = ctk.CTkFrame(parent, fg_color=p["card"], corner_radius=14, border_width=1, border_color=p["border"])
            card.pack(fill="x", padx=2, pady=6)
            top = ctk.CTkFrame(card, fg_color="transparent")
            top.pack(fill="x", padx=16, pady=(12, 4))
            ctk.CTkLabel(top, text=str(task.get("title")), font=self._font(14, "bold"), text_color=p["text"]).pack(side="left")
            status = str(task.get("status") or "pendiente")
            colors = {
                "pendiente": (p["warn"], p["warn_text"]),
                "en_curso": (p["accent"], p["accent_text"]),
                "hecho": (p["ok"], p["ok_text"]),
                "cancelado": (p["chip"], p["chip_text"]),
            }
            sc, sct = colors.get(status, (p["chip"], p["chip_text"]))
            self._chip(top, STATUS_LABELS.get(status, status), sc, sct).pack(side="right")
            meta = ctk.CTkLabel(card, text=f"{app_name} · creada {str(task.get('createdAt') or '')[:16].replace('T', ' ')}", font=self._font(10), text_color=p["sub"], anchor="w")
            meta.pack(fill="x", padx=16)
            directive = str(task.get("directive") or "").replace("\n", " ")
            if directive:
                ctk.CTkLabel(card, text=directive[:260] + ("…" if len(directive) > 260 else ""), font=self._font(12), text_color=p["sub"], justify="left", anchor="w", wraplength=800).pack(fill="x", padx=16, pady=(4, 0))
            if task.get("sessionId"):
                ctk.CTkLabel(card, text="Sesión: " + str(task.get("sessionId")), font=self._font(10), text_color=p["sub"], anchor="w").pack(fill="x", padx=16, pady=(2, 0))
            row = ctk.CTkFrame(card, fg_color="transparent")
            row.pack(fill="x", padx=16, pady=(8, 12))
            app = self.app_by_id(task.get("appId")) or {}
            self._btn(row, "Abrir opencode", lambda t=task, a=app: self.open_task(t, a)).pack(side="left", padx=(0, 6))
            self._btn(row, "Continuar", lambda t=task, a=app: self.open_task(t, a, continue_last=True), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(row, "Editar", lambda t=task, a=app: self.task_dialog(a, t), ghost=True).pack(side="left", padx=(0, 6))
            if status != "hecho":
                self._btn(row, "Marcar hecho", lambda t=task: self.set_task_status(t, "hecho"), ghost=True).pack(side="left", padx=(0, 6))
            if status != "cancelado":
                self._btn(row, "Cancelar", lambda t=task: self.set_task_status(t, "cancelado"), ghost=True).pack(side="left", padx=(0, 6))
            self._btn(row, "Borrar", lambda t=task: self.delete_task_ui(t), ghost=True).pack(side="right")

        def set_task_status(self, task, status):
            self.tasks_data = load_tasks()
            update_task(self.tasks_data, task.get("id"), status=status)
            log(f"TAREA {status} {task.get('id')} {task.get('title')}")
            self.render_tasks()
            self.render_apps()

        def delete_task_ui(self, task):
            if not messagebox.askyesno("Borrar tarea", f"¿Borrar la tarea “{task.get('title')}”?", parent=self):
                return
            self.tasks_data = load_tasks()
            delete_task(self.tasks_data, task.get("id"))
            log(f"TAREA borrada {task.get('id')} {task.get('title')}")
            self.render_tasks()
            self.render_apps()

        def open_page(self, app, st):
            url = str(st.get("page") or app.get("pageUrl") or "")
            if url:
                webbrowser.open(url)
            else:
                messagebox.showinfo("PanelApps", "Esta app no tiene URL de página.", parent=self)

        def install_usb(self, app, st):
            url = str(st.get("apk") or app.get("apkUrl") or "")
            if not url:
                messagebox.showinfo("PanelApps", "No hay APK publicado para esta app.", parent=self)
                return
            pkg = local_app_package(app)

            def work():
                try:
                    self.after(0, lambda: self.set_status("Instalando por USB..."))
                    log(f"ADB install inicio {app.get('name')} {url}")
                    r = subprocess.run(["adb", "devices"], capture_output=True, text=True, timeout=10)
                    lines = [l for l in (r.stdout or "").splitlines() if l.strip() and not l.lower().startswith("list of devices")]
                    authorized = [l for l in lines if "\tdevice" in l or l.endswith(" device")]
                    unauthorized = [l for l in lines if "unauthorized" in l]
                    if not authorized:
                        msg = "Conectá el celular por USB y aceptá la depuración." if not unauthorized else "Aceptá la depuración USB en el celular y reintentá."
                        self.after(0, lambda m=msg: messagebox.showwarning("PanelApps", m, parent=self))
                        self.after(0, lambda: self.set_status("USB no autorizado / no conectado"))
                        return
                    dl = urllib.request.Request(url, headers={"User-Agent": "PanelApps/2.0"})
                    tmp = Path(os.environ.get("TEMP") or ".") / f"{app.get('id') or 'app'}-update.apk"
                    with urllib.request.urlopen(dl, timeout=120) as resp:
                        data = resp.read()
                    tmp.write_bytes(data)
                    cmd = ["adb", "install", "-r", "-d", str(tmp)]
                    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
                    out = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
                    ok = proc.returncode == 0 and "Success" in out
                    if ok:
                        log(f"ADB install OK {pkg}")
                        self.after(0, lambda: self.set_status("Actualización instalada por USB"))
                        self.after(0, lambda: messagebox.showinfo("PanelApps", "Actualización instalada en el dispositivo.", parent=self))
                        self.after(0, self.refresh)
                    else:
                        log(f"ADB install error: {out[:500]}")
                        self.after(0, lambda o=out: messagebox.showerror("PanelApps", f"No se pudo instalar por USB.\n\n{o[:800]}", parent=self))
                        self.after(0, lambda: self.set_status("Error instalando por USB"))
                except Exception as e:
                    self.after(0, lambda err=e: messagebox.showerror("PanelApps", str(err), parent=self))
                    self.after(0, lambda: self.set_status("Error instalando por USB"))

            threading.Thread(target=work, daemon=True).start()

        def download_apk(self, app, st):
            url = str(st.get("apk") or app.get("apkUrl") or "")
            if url:
                webbrowser.open(url)
                log(f"APK abierto {app.get('name')} {url}")
            else:
                messagebox.showinfo("PanelApps", "No hay APK publicado para esta app.", parent=self)

        def open_folder(self, app):
            path = str(app.get("projectDir") or "")
            if path and os.path.isdir(path):
                os.startfile(path)
            else:
                messagebox.showinfo("PanelApps", "Configurá la carpeta del proyecto en “Editar”.", parent=self)

        def open_path(self, path):
            try:
                if os.path.isdir(path):
                    os.startfile(path)
                elif os.path.exists(path):
                    os.startfile(path)
                else:
                    messagebox.showinfo("PanelApps", f"No existe:\n{path}", parent=self)
            except Exception as e:
                messagebox.showerror("PanelApps", str(e), parent=self)

        def change_theme(self, value):
            self.mode = "dark" if value == "Oscuro" else "light"
            self.cfg["settings"]["appearance"] = self.mode
            ctk.set_appearance_mode(self.mode)
            save_json(CONFIG_PATH, self.cfg)
            self.pal = PALETTES[self.mode]
            current = self.active_view
            self._build_ui()
            self.show_view(current)

        def save_settings(self):
            channel = self.channel_entry.get().strip() or "preview"
            cmd = self.cmd_entry.get().strip() or "opencode"
            topic = self.topic_entry.get().strip() or TELEMETRY_TOPIC
            self.cfg["settings"]["otaChannel"] = channel
            self.cfg["settings"]["opencodeCmd"] = cmd
            self.cfg["settings"]["telemetryTopic"] = topic
            save_json(CONFIG_PATH, self.cfg)
            log(f"AJUSTES canal={channel} opencode={cmd} diagnostico={topic}")
            self.set_status("Ajustes guardados.")

        def _center(self, win, width, height):
            win.update_idletasks()
            x = max(0, (self.winfo_screenwidth() - width) // 2)
            y = max(0, (self.winfo_screenheight() - height) // 2)
            win.geometry(f"{width}x{height}+{x}+{y}")

        def _dialog_shell(self, title, width=560, height=420):
            p = self.pal
            win = ctk.CTkToplevel(self)
            win.title(title)
            win.configure(fg_color=p["bg"])
            win.transient(self)
            win.grab_set()
            self._center(win, width, height)
            win.grid_columnconfigure(0, weight=1)
            win.grid_rowconfigure(1, weight=1)
            ctk.CTkLabel(win, text=title, font=self._font(20, "bold"), text_color=p["text"], anchor="w").grid(row=0, column=0, sticky="ew", padx=22, pady=(20, 10))
            body = ctk.CTkFrame(win, fg_color="transparent")
            body.grid(row=1, column=0, sticky="nsew", padx=22, pady=(0, 10))
            return win, body

        def app_dialog(self, app):
            p = self.pal
            editing = app is not None
            win, body = self._dialog_shell("Editar app" if editing else "Agregar app", 620, 560)
            ctk.CTkLabel(body, text="Nombre", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            name = ctk.CTkEntry(body, placeholder_text="Mi app")
            name.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="URL del manifiesto (version.json)", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            manifest = ctk.CTkEntry(body, placeholder_text="https://mi-app.pages.dev/version.json")
            manifest.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="URL de la página", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            page = ctk.CTkEntry(body, placeholder_text="https://mi-app.pages.dev/")
            page.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="URL de salud (opcional)", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            health = ctk.CTkEntry(body, placeholder_text="https://mi-app.pages.dev/")
            health.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="Carpeta del proyecto (para opencode)", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            path_row = ctk.CTkFrame(body, fg_color="transparent")
            path_row.pack(fill="x", pady=(0, 10))
            project = ctk.CTkEntry(path_row, placeholder_text="C:\\ruta\\del\\proyecto")
            project.pack(side="left", fill="x", expand=True)
            def pick_dir():
                chosen = filedialog.askdirectory(parent=win, initialdir=project.get() or os.path.expanduser("~"))
                if chosen:
                    project.delete(0, "end")
                    project.insert(0, chosen)
            self._btn(path_row, "Elegir", pick_dir, ghost=True, width=80).pack(side="left", padx=(8, 0))
            ctk.CTkLabel(body, text="Canal OTA", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            channel = ctk.CTkEntry(body, placeholder_text="preview")
            channel.pack(fill="x", pady=(0, 10))
            open_after = tk.BooleanVar(value=False)
            ctk.CTkCheckBox(body, text="Abrir opencode al guardar", variable=open_after, font=self._font(12), text_color=p["text"], fg_color=p["accent"], hover_color=p["accent_hover"], checkmark_color=p["accent_text"]).pack(anchor="w", pady=(4, 0))

            if editing:
                name.insert(0, str(app.get("name") or ""))
                manifest.insert(0, str(app.get("manifestUrl") or ""))
                page.insert(0, str(app.get("pageUrl") or ""))
                health.insert(0, str(app.get("healthUrl") or ""))
                project.insert(0, str(app.get("projectDir") or ""))
                channel.insert(0, str(app.get("channel") or (self.cfg.get("settings") or {}).get("otaChannel") or "preview"))
            else:
                channel.insert(0, str((self.cfg.get("settings") or {}).get("otaChannel") or "preview"))
                if not project.get():
                    project.insert(0, guess_project_dir())

            actions = ctk.CTkFrame(body, fg_color="transparent")
            actions.pack(fill="x", pady=(14, 0))
            def save():
                nm = name.get().strip()
                murl = manifest.get().strip()
                if not nm:
                    messagebox.showwarning("PanelApps", "Escribí un nombre.", parent=win)
                    return
                if not murl.startswith("http"):
                    messagebox.showwarning("PanelApps", "El manifiesto debe ser una URL http(s).", parent=win)
                    return
                self.cfg = load_config()
                if editing:
                    target = self.app_by_id(app.get("id"))
                    if target is None:
                        target = app
                    target["name"] = nm
                    target["manifestUrl"] = murl
                else:
                    target = {
                        "id": slugify(nm),
                        "name": nm,
                        "manifestUrl": murl,
                        "lastVersion": "",
                        "lastVersionCode": "",
                        "lastNotes": "",
                        "lastChecked": "",
                        "lastStatus": "",
                    }
                    while self.app_by_id(target["id"]):
                        target["id"] = slugify(nm) + "-" + uuid.uuid4().hex[:4]
                    self.cfg.setdefault("apps", []).append(target)
                target["pageUrl"] = page.get().strip()
                target["healthUrl"] = health.get().strip()
                target["projectDir"] = project.get().strip()
                target["channel"] = channel.get().strip() or "preview"
                save_json(CONFIG_PATH, self.cfg)
                log(("APP editada " if editing else "APP agregada ") + nm)
                win.destroy()
                self.refresh()
                if open_after.get():
                    directive = f"Revisá y configurá la app “{nm}” en este proyecto. Sincronizá version.json, canal OTA y dejá todo listo para publicar."
                    self.spawn_task_and_opencode(target, directive, "Configurar " + nm)
            self._btn(actions, "Guardar", save).pack(side="left")
            self._btn(actions, "Cancelar", win.destroy, ghost=True).pack(side="left", padx=(8, 0))
            if editing:
                def remove():
                    if not messagebox.askyesno("Eliminar app", f"¿Eliminar “{app.get('name')}” del panel?\nLas tareas se conservan.", parent=win):
                        return
                    self.cfg = load_config()
                    self.cfg["apps"] = [a for a in self.cfg.get("apps", []) if a.get("id") != app.get("id")]
                    save_json(CONFIG_PATH, self.cfg)
                    log("APP eliminada " + str(app.get("name")))
                    win.destroy()
                    self.refresh()
                self._btn(actions, "Eliminar", remove, ghost=True).pack(side="right")
            win.wait_window()

        def direct_template(self):
            return {
                "Libre": "",
                "Actualizar y sincronizar versión": "Actualizá la app a la última versión, sincronizá version.json (versión, versionCode, notes, publishedAt) y publicá la actualización OTA si corresponde.",
                "Revisar y corregir errores": "Revisá los errores de la app, corregí lo que haga falta, corré typecheck/lint y dejá un resumen de los cambios.",
                "Agregar funcionalidad": "Agregá la siguiente funcionalidad a la app, respetando el diseño y la arquitectura existente.",
                "Repasar tareas pendientes": "Revisá las tareas pendientes de esta app, priorizá las más urgentes y continuá con la primera.",
                "Publicar y verificar": "Verificá que todo compile, publicá la actualización OTA y comprobá el estado del sitio y del manifiesto.",
            }

        def directive_dialog(self, app):
            p = self.pal
            win, body = self._dialog_shell("Asistente opencode", 620, 500)
            ctk.CTkLabel(body, text=f"App: {app.get('name')}", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x")
            ctk.CTkLabel(body, text="Plantilla", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(10, 4))
            templates = self.direct_template()
            box = ctk.CTkTextbox(body, fg_color=p["card2"], text_color=p["text"], border_width=1, border_color=p["border"], corner_radius=12, height=240, wrap="word")
            box.pack(fill="both", expand=True, pady=(8, 0))
            picker = ctk.CTkOptionMenu(body, values=list(templates.keys()), width=300)
            picker.pack(fill="x", pady=(8, 0))
            def apply_template(value):
                text = templates.get(value, "")
                box.delete("1.0", "end")
                if text:
                    box.insert("1.0", text)
            picker.configure(command=apply_template)
            ctk.CTkLabel(body, text="Directiva para opencode", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(10, 4))
            actions = ctk.CTkFrame(body, fg_color="transparent")
            actions.pack(fill="x", pady=(10, 0))
            def start(open_now):
                directive = box.get("1.0", "end").strip()
                if not directive:
                    messagebox.showwarning("PanelApps", "Escribí una directiva o elegí una plantilla.", parent=win)
                    return
                title = directive.split("\n")[0][:70]
                win.destroy()
                self.spawn_task_and_opencode(app, directive, title, open_now=open_now)
            self._btn(actions, "Abrir opencode", lambda: start(True)).pack(side="left")
            self._btn(actions, "Solo guardar tarea", lambda: start(False), ghost=True).pack(side="left", padx=(8, 0))
            self._btn(actions, "Cancelar", win.destroy, ghost=True).pack(side="right")
            apply_template("Libre")
            win.wait_window()

        def task_dialog(self, app, task):
            p = self.pal
            win, body = self._dialog_shell("Editar tarea" if task else "Nueva tarea", 620, 560)
            names = [str(a.get("name")) for a in self.cfg.get("apps", [])]
            if not names:
                messagebox.showinfo("PanelApps", "Primero agregá una app.", parent=win)
                win.destroy()
                return
            current_app = app.get("name") if app else (names[0] if names else "")
            ctk.CTkLabel(body, text="App", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            app_menu = ctk.CTkOptionMenu(body, values=names, width=300)
            app_menu.pack(anchor="w", pady=(0, 10))
            if current_app in names:
                app_menu.set(current_app)
            ctk.CTkLabel(body, text="Título", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            title = ctk.CTkEntry(body, placeholder_text="Qué hay que hacer")
            title.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="Directiva", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            directive = ctk.CTkTextbox(body, fg_color=p["card2"], text_color=p["text"], border_width=1, border_color=p["border"], corner_radius=12, height=180, wrap="word")
            directive.pack(fill="both", expand=True)
            row = ctk.CTkFrame(body, fg_color="transparent")
            row.pack(fill="x", pady=(10, 0))
            ctk.CTkLabel(row, text="Estado", font=self._font(12, "bold"), text_color=p["sub"]).pack(side="left", padx=(0, 8))
            status = ctk.CTkOptionMenu(row, values=["Pendiente", "En curso", "Hecho", "Cancelado"], width=150)
            status.pack(side="left", padx=(0, 16))
            ctk.CTkLabel(row, text="Sesión", font=self._font(12, "bold"), text_color=p["sub"]).pack(side="left", padx=(0, 8))
            session = ctk.CTkEntry(row, width=220, placeholder_text="ID opcional")
            session.pack(side="left")
            ctk.CTkLabel(body, text="Notas", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(10, 4))
            notes = ctk.CTkEntry(body, placeholder_text="Opcional")
            notes.pack(fill="x")
            if task:
                title.insert(0, str(task.get("title") or ""))
                directive.insert("1.0", str(task.get("directive") or ""))
                rev = {v: k for k, v in STATUS_LABELS.items()}
                status.set(STATUS_LABELS.get(str(task.get("status")), "Pendiente"))
                session.insert(0, str(task.get("sessionId") or ""))
                notes.insert(0, str(task.get("notes") or ""))
                if app:
                    app_menu.set(str(app.get("name")))
            actions = ctk.CTkFrame(body, fg_color="transparent")
            actions.pack(fill="x", pady=(14, 0))
            def save():
                chosen = app_menu.get()
                target_app = next((a for a in self.cfg.get("apps", []) if a.get("name") == chosen), None)
                if target_app is None:
                    messagebox.showwarning("PanelApps", "Elegí una app.", parent=win)
                    return
                ttl = title.get().strip() or "Tarea sin título"
                dirv = directive.get("1.0", "end").strip()
                rev = {"Pendiente": "pendiente", "En curso": "en_curso", "Hecho": "hecho", "Cancelado": "cancelado"}
                self.tasks_data = load_tasks()
                if task:
                    update_task(self.tasks_data, task.get("id"), title=ttl, directive=dirv, status=rev.get(status.get(), "pendiente"), sessionId=session.get().strip(), notes=notes.get().strip(), appId=target_app.get("id"))
                    log(f"TAREA editada {task.get('id')} {ttl}")
                else:
                    t = add_task(self.tasks_data, target_app.get("id"), ttl, dirv, rev.get(status.get(), "pendiente"))
                    if session.get().strip():
                        update_task(self.tasks_data, t["id"], sessionId=session.get().strip())
                    log(f"TAREA creada {t['id']} {ttl}")
                win.destroy()
                self.render_tasks()
                self.render_apps()
            self._btn(actions, "Guardar", save).pack(side="left")
            self._btn(actions, "Cancelar", win.destroy, ghost=True).pack(side="left", padx=(8, 0))
            win.wait_window()

        def publish_ota_dialog(self, app):
            p = self.pal
            win, body = self._dialog_shell("Publicar actualización OTA", 560, 360)
            names = [str(a.get("name")) for a in self.cfg.get("apps", [])]
            if not names:
                messagebox.showinfo("PanelApps", "Primero agregá una app.", parent=win)
                win.destroy()
                return
            ctk.CTkLabel(body, text="App", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            app_menu = ctk.CTkOptionMenu(body, values=names, width=300)
            app_menu.pack(anchor="w", pady=(0, 10))
            if app and app.get("name") in names:
                app_menu.set(str(app.get("name")))
            ctk.CTkLabel(body, text="Canal", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            channel = ctk.CTkEntry(body)
            default_channel = (app or {}).get("channel") or (self.cfg.get("settings") or {}).get("otaChannel") or "preview"
            channel.insert(0, str(default_channel))
            channel.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="Mensaje", font=self._font(12, "bold"), text_color=p["sub"], anchor="w").pack(fill="x", pady=(0, 4))
            message = ctk.CTkEntry(body, placeholder_text="Qué cambió")
            message.pack(fill="x", pady=(0, 10))
            ctk.CTkLabel(body, text="Se abre una terminal con eas update. Al terminar, actualizá el panel para sincronizar.", font=self._font(11), text_color=p["sub"], anchor="w", wraplength=500, justify="left").pack(fill="x")
            actions = ctk.CTkFrame(body, fg_color="transparent")
            actions.pack(fill="x", pady=(14, 0))
            def go():
                chosen = app_menu.get()
                target = next((a for a in self.cfg.get("apps", []) if a.get("name") == chosen), None)
                if target is None:
                    return
                ch = channel.get().strip() or "preview"
                msg = message.get().strip() or f"Actualización {datetime.now().strftime('%Y-%m-%d %H:%M')}"
                win.destroy()
                self.spawn_task_and_publish(target, ch, msg)
            self._btn(actions, "Publicar", go).pack(side="left")
            self._btn(actions, "Cancelar", win.destroy, ghost=True).pack(side="left", padx=(8, 0))
            win.wait_window()

        def spawn_task_and_opencode(self, app, directive, title, open_now=True, continue_last=False, session_id=""):
            self.tasks_data = load_tasks()
            task = add_task(self.tasks_data, app.get("id"), title, directive, "en_curso" if open_now else "pendiente")
            log(f"TAREA creada {task['id']} {title} (app={app.get('name')})")
            if open_now:
                self.launch_opencode(app, directive, task, continue_last=continue_last, session_id=session_id)
            self.render_tasks()
            self.render_apps()
            return task

        def open_task(self, task, app, continue_last=False):
            if not app:
                messagebox.showwarning("PanelApps", "La app de esta tarea ya no existe.", parent=self)
                return
            self.launch_opencode(app, str(task.get("directive") or ""), task, continue_last=continue_last, session_id=str(task.get("sessionId") or ""))
            self.tasks_data = load_tasks()
            if task.get("status") == "pendiente":
                update_task(self.tasks_data, task.get("id"), status="en_curso")
            self.render_tasks()
            self.render_apps()

        def launch_opencode(self, app, directive, task, continue_last=False, session_id=""):
            project_dir = str(app.get("projectDir") or "").strip()
            if not project_dir or not os.path.isdir(project_dir):
                messagebox.showerror("PanelApps", "La carpeta del proyecto no existe. Editala en “Editar app”.", parent=self)
                return
            cmd = str((self.cfg.get("settings") or {}).get("opencodeCmd") or "opencode")
            os.makedirs(TMP_DIR, exist_ok=True)
            prompt_path = os.path.join(TMP_DIR, "prompt-" + task.get("id", uuid.uuid4().hex[:8]) + ".txt")
            with open(prompt_path, "w", encoding="utf-8") as f:
                f.write(directive or "")
            lines = [
                "$Host.UI.RawUI.WindowTitle = " + ps_quote("opencode · " + str(app.get("name"))),
                "$prompt = ''",
                "if (Test-Path -LiteralPath " + ps_quote(prompt_path) + ") { $prompt = Get-Content -LiteralPath " + ps_quote(prompt_path) + " -Raw -Encoding UTF8 }",
                "Set-Location -LiteralPath " + ps_quote(project_dir),
            ]
            if session_id:
                lines.append("& " + ps_quote(cmd) + " " + ps_quote(project_dir) + " --session " + ps_quote(session_id))
            elif continue_last:
                lines.append("& " + ps_quote(cmd) + " " + ps_quote(project_dir) + " --continue")
            else:
                lines.append("& " + ps_quote(cmd) + " " + ps_quote(project_dir) + " --prompt $prompt")
            script = "\r\n".join(lines) + "\r\n"
            try:
                launch_script(script, project_dir)
            except Exception as e:
                log(f"ERROR opencode {e}")
                messagebox.showerror("PanelApps", f"No se pudo abrir opencode:\n{e}", parent=self)
                return
            self.tasks_data = load_tasks()
            update_task(self.tasks_data, task.get("id"), status="en_curso")
            log(f"OPENCODE app={app.get('name')} task={task.get('id')} dir={project_dir}")
            self.set_status("opencode abierto en una terminal.")

        def spawn_task_and_publish(self, app, channel, message):
            project_dir = str(app.get("projectDir") or "").strip()
            if not project_dir or not os.path.isdir(project_dir):
                messagebox.showerror("PanelApps", "La carpeta del proyecto no existe. Editala en “Editar app”.", parent=self)
                return
            clean = " ".join(str(message).split())
            lines = [
                "$Host.UI.RawUI.WindowTitle = " + ps_quote("EAS update · " + str(app.get("name"))),
                "Set-Location -LiteralPath " + ps_quote(project_dir),
                "eas update --channel " + ps_quote(channel) + " --environment " + ps_quote(channel) + " --platform android --message " + ps_quote(clean),
                "Write-Host ''",
                "Write-Host 'Proceso terminado. Cerrá esta ventana y actualizá el panel.'",
            ]
            try:
                launch_script("\r\n".join(lines) + "\r\n", project_dir)
            except Exception as e:
                log(f"ERROR eas update {e}")
                messagebox.showerror("PanelApps", f"No se pudo iniciar eas update:\n{e}", parent=self)
                return
            self.tasks_data = load_tasks()
            task = add_task(self.tasks_data, app.get("id"), "Publicar OTA · " + channel, "eas update --channel " + channel + " --message " + clean, "en_curso")
            log(f"OTA publicando app={app.get('name')} channel={channel} task={task['id']}")
            self.set_status("Publicando OTA en una terminal…")
            self.render_tasks()
            self.render_apps()

        def render_log(self):
            if not hasattr(self, "log_box"):
                return
            self.log_box.configure(state="normal")
            self.log_box.delete("1.0", "end")
            self.log_box.insert("1.0", tail_log(500))
            self.log_box.configure(state="disabled")


def selftest():
    ensure_data()
    cfg = load_config()
    tasks = load_tasks()
    lines = []
    ok = True
    for app in cfg.get("apps", []):
        r = check_app(app)
        pend = len([t for t in tasks.get("tasks", []) if t.get("appId") == app.get("id") and t.get("status") in ("pendiente", "en_curso")])
        line = f"{r['name']}: {r['status']} | version={r['version']} code={r.get('versionCode') or '—'} | {r['latency']} | tareas={pend} | {r['notes']}"
        lines.append(line)
        if not r["status"].startswith("Online"):
            ok = False
    text = "\n".join(lines) or "Sin apps configuradas."
    say(text)
    log("SELFTEST " + ("OK" if ok else "FAIL") + "\n" + text)
    return 0 if ok else 1


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(selftest())
    if ctk is None:
        say("CustomTkinter no está instalado. Ejecutá: python -m pip install customtkinter")
        log("customtkinter no disponible")
        sys.exit(1)
    Panel().mainloop()
