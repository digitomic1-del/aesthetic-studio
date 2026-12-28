"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type AppOption = { id: string; name: string; platform: string };

export default function ReleaseUploader({ apps, initialAppId }: { apps: AppOption[]; initialAppId: string }) {
  const router = useRouter();
  const [appId, setAppId] = useState(initialAppId);
  const [environment, setEnvironment] = useState<"end_user" | "developer">("end_user");
  const [version, setVersion] = useState("");
  const [buildNumber, setBuildNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [minSupported, setMinSupported] = useState("");
  const [forceUpdate, setForceUpdate] = useState(false);
  const [isMandatory, setIsMandatory] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    if (!file) {
      setMessage("Seleccioná un archivo APK.");
      return;
    }
    setBusy(true);
    try {
      const data = new FormData();
      data.set("app_id", appId);
      data.set("environment", environment);
      data.set("version", version.trim());
      data.set("build_number", buildNumber.trim());
      data.set("release_notes", notes.trim());
      data.set("min_supported_version", minSupported.trim());
      data.set("force_update", forceUpdate ? "true" : "false");
      data.set("is_mandatory", isMandatory ? "true" : "false");
      data.set("file", file);
      const res = await fetch("/api/app-releases/upload", { method: "POST", body: data });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || json.message || `HTTP ${res.status}`);
      setMessage(`APK v${version} cargada y publicada.`);
      setVersion("");
      setBuildNumber("");
      setNotes("");
      setFile(null);
      router.refresh();
    } catch (err: any) {
      setMessage(err?.message || "No se pudo cargar el APK.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className="label">App</label>
        <select className="input" value={appId} onChange={(e) => setAppId(e.target.value)}>
          {apps.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.platform}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Entorno</label>
          <select className="input" value={environment} onChange={(e) => setEnvironment(e.target.value as "end_user" | "developer")}>
            <option value="end_user">Usuario final</option>
            <option value="developer">Desarrollador</option>
          </select>
        </div>
        <div><label className="label">Versión</label><input className="input" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.3.0" required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Build number</label><input className="input" inputMode="numeric" value={buildNumber} onChange={(e) => setBuildNumber(e.target.value)} placeholder="42" /></div>
        <div><label className="label">Min. versión soportada</label><input className="input" value={minSupported} onChange={(e) => setMinSupported(e.target.value)} placeholder="1.2.0" /></div>
      </div>
      <div>
        <label className="label">Archivo APK</label>
        <input className="input" type="file" accept=".apk,application/vnd.android.package-archive" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
        {file && <div className="text-xs text-muted mt-1">{(file.size / 1024 / 1024).toFixed(1)} MB · {file.name}</div>}
      </div>
      <div><label className="label">Notas</label><textarea className="input min-h-[90px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="- Fix access session refresh" /></div>
      <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={forceUpdate} onChange={(e) => setForceUpdate(e.target.checked)} /> Forzar actualización</label>
      <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={isMandatory} onChange={(e) => setIsMandatory(e.target.checked)} /> OTA obligatoria (bloquear apps debajo de esta versión)</label>
      <button className="btn-primary" disabled={busy}>{busy ? "Subiendo..." : "Subir APK y publicar"}</button>
      {message && <div className="text-sm text-muted">{message}</div>}
    </form>
  );
}
