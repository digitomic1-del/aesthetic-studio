"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const PLATFORMS = ["github", "vercel", "supabase", "expo", "cloudflare"];

export default function IntegrationControls() {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([...PLATFORMS]);
  const [reason, setReason] = useState("Sincronización desde AppCommand Center");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function toggle(name: string) {
    setSelected(prev => prev.includes(name) ? prev.filter(p => p !== name) : [...prev, name]);
  }

  async function sync() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/integrations/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platforms: selected, reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setMessage("Sincronización despachada. El estado se actualizará automáticamente.");
      router.refresh();
    } catch (err: any) {
      setMessage(err?.message || "No se pudo despachar la sincronización.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-4 space-y-4">
      <div className="font-medium">Disparar sincronización real</div>
      <div><label className="label">Motivo</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
        {PLATFORMS.map(name => (
          <label key={name} className="flex items-center gap-2 text-sm border rounded-xl px-3 py-2 bg-white/[0.02]">
            <input type="checkbox" checked={selected.includes(name)} onChange={() => toggle(name)} />
            <span className="capitalize">{name}</span>
          </label>
        ))}
      </div>
      <button className="btn-primary" disabled={busy || !selected.length} onClick={sync}>{busy ? "Despachando..." : "Sincronizar plataformas"}</button>
      {message && <div className="text-sm text-muted">{message}</div>}
    </div>
  );
}
