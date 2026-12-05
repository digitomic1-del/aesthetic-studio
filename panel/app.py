import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from datetime import datetime

try:
    import tkinter as tk
    from tkinter import ttk, messagebox
except Exception:
    tk = None

APP_NAME = "PanelApps"
BASE_DIR = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~"), APP_NAME)
CONFIG_PATH = os.path.join(BASE_DIR, "apps.json")
LOG_PATH = os.path.join(BASE_DIR, "panel.log")
REFRESH_MS = 5 * 60 * 1000

DEFAULT_APPS = [
    {
        "name": "Estudio de Uñas",
        "manifestUrl": "https://estudio-unas.pages.dev/version.json",
        "pageUrl": "https://estudio-unas.pages.dev/",
        "healthUrl": "https://estudio-unas.pages.dev/",
    }
]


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


def load_config():
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        data = {}
    if not isinstance(data.get("apps"), list):
        data["apps"] = []
    return data


def save_config(data):
    os.makedirs(BASE_DIR, exist_ok=True)
    tmp = CONFIG_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, CONFIG_PATH)


def ensure_config():
    os.makedirs(BASE_DIR, exist_ok=True)
    if not os.path.exists(CONFIG_PATH):
        save_config({"apps": DEFAULT_APPS})
    return load_config()


def fetch(url, timeout=12, as_json=False):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "PanelApps/1.0",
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


def check_app(app):
    name = str(app.get("name") or "(sin nombre)")
    out = {
        "name": name,
        "version": "—",
        "status": "Offline",
        "latency": "—",
        "notes": "",
        "apk": "",
        "page": str(app.get("pageUrl") or ""),
    }
    t0 = time.time()
    manifest = None
    try:
        murl = str(app.get("manifestUrl") or "").strip()
        if murl:
            manifest, _ = fetch(murl, as_json=True)
        out["latency"] = f"{int((time.time() - t0) * 1000)} ms"
    except Exception as e:
        out["notes"] = f"Manifiesto: {e}"
    health_ok = None
    try:
        hurl = str(app.get("healthUrl") or app.get("pageUrl") or "").strip()
        if hurl:
            _, code = fetch(hurl)
            health_ok = 200 <= code < 400
    except Exception as e:
        health_ok = False
        if not out["notes"]:
            out["notes"] = f"Sitio: {e}"
    if isinstance(manifest, dict):
        out["version"] = str(manifest.get("version") or "—")
        out["notes"] = str(manifest.get("notes") or out["notes"] or "")
        out["apk"] = str(manifest.get("apkUrl") or app.get("apkUrl") or "")
        out["page"] = str(manifest.get("pageUrl") or out["page"] or "")
        out["status"] = "Online" if health_ok is not False else "Online (sitio con error)"
    else:
        out["status"] = "Sin manifiesto" if health_ok else "Offline"
    return out


if tk is not None:

    class Panel(tk.Tk):
        def __init__(self):
            super().__init__()
            self.title("Panel de Apps")
            self.geometry("1000x580")
            self.minsize(780, 440)
            self.cfg = ensure_config()
            self.results = {}
            self.refreshing = False
            self._build()
            self.after(300, self.refresh)
            self.after(REFRESH_MS, self._auto)

        def _build(self):
            style = ttk.Style(self)
            try:
                style.theme_use("vista")
            except Exception:
                pass
            top = ttk.Frame(self, padding=(10, 10, 10, 6))
            top.pack(fill="x")
            ttk.Button(top, text="Actualizar", command=self.refresh).pack(side="left")
            ttk.Button(top, text="Agregar app", command=self.add_app).pack(side="left", padx=(8, 0))
            ttk.Button(top, text="Abrir página", command=self.open_page).pack(side="left", padx=(8, 0))
            ttk.Button(top, text="Descargar APK", command=self.download_apk).pack(side="left", padx=(8, 0))
            ttk.Button(top, text="Configuración", command=self.open_config).pack(side="right")
            ttk.Button(top, text="Ayuda", command=self.help).pack(side="right", padx=(0, 8))

            wrap = ttk.Frame(self, padding=(10, 0, 10, 6))
            wrap.pack(fill="both", expand=True)
            cols = ("app", "version", "status", "latency", "notes")
            self.tree = ttk.Treeview(wrap, columns=cols, show="headings", selectmode="browse")
            heads = {
                "app": ("App", 190),
                "version": ("Última versión", 110),
                "status": ("Estado", 140),
                "latency": ("Latencia", 80),
                "notes": ("Notas", 400),
            }
            for c in cols:
                text, width = heads[c]
                self.tree.heading(c, text=text)
                self.tree.column(c, width=width, minwidth=60, anchor="w", stretch=(c == "notes"))
            self.tree.tag_configure("bad", foreground="#b00020")
            self.tree.tag_configure("ok", foreground="#0a6b2d")
            ysb = ttk.Scrollbar(wrap, orient="vertical", command=self.tree.yview)
            self.tree.configure(yscrollcommand=ysb.set)
            self.tree.pack(side="left", fill="both", expand=True)
            ysb.pack(side="right", fill="y")
            self.tree.bind("<Double-1>", lambda _e: self.open_page())

            self.status = tk.StringVar(value="Listo.")
            ttk.Label(self, textvariable=self.status, anchor="w", padding=(10, 4)).pack(fill="x")

        def selected(self):
            sel = self.tree.selection()
            if not sel:
                messagebox.showinfo("Panel", "Elegí una app de la lista.")
                return None
            try:
                return int(sel[0])
            except Exception:
                return None

        def app_of(self, idx):
            apps = self.cfg.get("apps", [])
            return apps[idx] if 0 <= idx < len(apps) else None

        def refresh(self):
            if self.refreshing:
                return
            self.cfg = load_config()
            apps = list(self.cfg.get("apps", []))
            if not apps:
                self.tree.delete(*self.tree.get_children())
                self.status.set("No hay apps. Usá “Agregar app”.")
                return
            self.refreshing = True
            self.status.set("Actualizando…")

            def work():
                results = {}
                for i, app in enumerate(apps):
                    try:
                        results[i] = check_app(app)
                    except Exception as e:
                        results[i] = {
                            "name": str(app.get("name") or "(sin nombre)"),
                            "version": "—",
                            "status": "Offline",
                            "latency": "—",
                            "notes": str(e),
                            "apk": "",
                            "page": str(app.get("pageUrl") or ""),
                        }
                self.after(0, lambda: self._apply(results))

            threading.Thread(target=work, daemon=True).start()

        def _apply(self, results):
            self.results = results
            self.tree.delete(*self.tree.get_children())
            ok = 0
            for i, r in results.items():
                tag = "ok" if r["status"].startswith("Online") else "bad"
                self.tree.insert(
                    "",
                    "end",
                    iid=str(i),
                    values=(r["name"], r["version"], r["status"], r["latency"], r["notes"]),
                    tags=(tag,),
                )
                if r["status"].startswith("Online"):
                    ok += 1
            self.status.set(
                f"Actualizado {datetime.now().strftime('%H:%M:%S')} · {ok}/{len(results)} online · se actualiza cada 5 min"
            )
            self.refreshing = False

        def _auto(self):
            self.refresh()
            self.after(REFRESH_MS, self._auto)

        def open_page(self):
            i = self.selected()
            if i is None:
                return
            r = self.results.get(i, {})
            url = r.get("page") or (self.app_of(i) or {}).get("pageUrl") or ""
            if url:
                webbrowser.open(url)
            else:
                messagebox.showinfo("Panel", "Esta app no tiene URL de página.")

        def download_apk(self):
            i = self.selected()
            if i is None:
                return
            r = self.results.get(i, {})
            url = r.get("apk") or (self.app_of(i) or {}).get("apkUrl") or ""
            if url:
                webbrowser.open(url)
            else:
                messagebox.showinfo("Panel", "No hay APK publicado para esta app.")

        def open_config(self):
            ensure_config()
            try:
                os.startfile(CONFIG_PATH)
            except Exception:
                try:
                    subprocess.Popen(["notepad.exe", CONFIG_PATH])
                except Exception as e:
                    messagebox.showerror("Panel", f"No se pudo abrir la configuración:\n{e}")

        def add_app(self):
            dlg = tk.Toplevel(self)
            dlg.title("Agregar app")
            dlg.geometry("580x310")
            dlg.transient(self)
            dlg.grab_set()
            fields = [
                ("Nombre", "name"),
                ("URL del manifiesto (version.json)", "manifestUrl"),
                ("URL de la página (opcional)", "pageUrl"),
                ("URL de salud (opcional)", "healthUrl"),
            ]
            entries = {}
            for row, (label, key) in enumerate(fields):
                ttk.Label(dlg, text=label).grid(row=row, column=0, sticky="w", padx=12, pady=8)
                e = ttk.Entry(dlg, width=60)
                e.grid(row=row, column=1, sticky="we", padx=12, pady=8)
                entries[key] = e
            dlg.columnconfigure(1, weight=1)
            hint = ttk.Label(
                dlg,
                text="El manifiesto debe devolver JSON con version y apkUrl.\nEjemplo: https://mi-app.pages.dev/version.json",
                foreground="#555",
            )
            hint.grid(row=len(fields), column=0, columnspan=2, sticky="w", padx=12, pady=(0, 8))

            def save():
                name = entries["name"].get().strip()
                manifest = entries["manifestUrl"].get().strip()
                if not name:
                    messagebox.showwarning("Panel", "Escribí un nombre.", parent=dlg)
                    return
                if not manifest.startswith("http"):
                    messagebox.showwarning("Panel", "El manifiesto debe ser una URL http(s).", parent=dlg)
                    return
                item = {"name": name, "manifestUrl": manifest}
                for key in ("pageUrl", "healthUrl"):
                    v = entries[key].get().strip()
                    if v:
                        item[key] = v
                self.cfg = load_config()
                self.cfg.setdefault("apps", []).append(item)
                save_config(self.cfg)
                dlg.destroy()
                self.refresh()

            ttk.Button(dlg, text="Guardar", command=save).grid(row=len(fields) + 1, column=0, padx=12, pady=12, sticky="w")
            ttk.Button(dlg, text="Cancelar", command=dlg.destroy).grid(row=len(fields) + 1, column=1, padx=12, pady=12, sticky="e")

        def help(self):
            messagebox.showinfo(
                "Ayuda",
                "Panel de Apps\n\n"
                "• Actualizar: consulta los manifiestos y el estado de cada app.\n"
                "• Agregar app: suma una app con su version.json.\n"
                "• Doble clic en una fila: abre la página.\n"
                "• Descargar APK: abre el APK publicado.\n\n"
                "Manifiesto (version.json):\n"
                "{\n"
                '  "name": "Mi app",\n'
                '  "version": "1.2.0",\n'
                '  "apkUrl": "https://.../app.apk",\n'
                '  "pageUrl": "https://...",\n'
                '  "notes": "Novedades"\n'
                "}\n\n"
                f"Configuración: {CONFIG_PATH}\n"
                f"Registro: {LOG_PATH}",
            )


def selftest():
    ensure_config()
    cfg = load_config()
    lines = []
    ok = True
    for app in cfg.get("apps", []):
        r = check_app(app)
        line = f"{r['name']}: {r['status']} | version={r['version']} | {r['latency']} | {r['notes']}"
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
    if tk is None:
        log("tkinter no disponible")
        sys.exit(1)
    Panel().mainloop()
