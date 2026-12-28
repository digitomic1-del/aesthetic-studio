"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Failure = {
  id: string;
  event_key: string | null;
  payment_type: string | null;
  mp_id: string | null;
  raw_status: string | null;
  error_message: string | null;
  retry_count: number | null;
  resolved_at: string | null;
  created_at: string;
  payload: any;
};

export default function Fase1Console({ failures }: { failures: Failure[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function reprocess(id?: string) {
    setMessage("");
    setBusy(id || "all");
    try {
      const res = await fetch("/api/mp/webhook/reprocess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { failure_id: id } : {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || json.message || `HTTP ${res.status}`);
      const failed = Array.isArray(json.results) ? json.results.filter((r: any) => !r.ok).length : Number(json.failed || 0);
      setMessage(`Reproceso finalizado: ${json.processed ?? 0} eventos, ${failed} con error.`);
      router.refresh();
    } catch (err: any) {
      setMessage(err?.message || "No se pudo reprocesar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold">Cola de webhooks MP con error ({(failures || []).filter((f) => !f.resolved_at).length} pendientes)</h2>
          <p className="text-xs text-muted">Los eventos fallidos se encolan sin perder el pago; podés reprocesarlos individual o masivamente.</p>
        </div>
        <button className="btn-primary" disabled={!!busy} onClick={() => void reprocess()}>{busy === "all" ? "Reprocesando..." : "Reprocesar todos"}</button>
      </div>
      {message ? <div className="text-sm text-muted">{message}</div> : null}
      <div className="overflow-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Evento</th><th className="text-left py-2 pr-3">Estado MP</th><th className="text-left py-2 pr-3">Reintentos</th><th className="text-left py-2 pr-3">Error</th><th className="text-left py-2">Acción</th></tr>
          </thead>
          <tbody>
            {(failures || []).map((f) => (
              <tr key={f.id} className="border-b border-white/5 align-top">
                <td className="py-2 pr-3 text-muted whitespace-nowrap">{new Date(f.created_at).toLocaleString("es-AR")}</td>
                <td className="py-2 pr-3 text-xs">{f.event_key || `${f.payment_type || "?"}:${f.mp_id || "?"}`}</td>
                <td className="py-2 pr-3">{f.raw_status || "-"}</td>
                <td className="py-2 pr-3">{Number(f.retry_count || 0)}</td>
                <td className="py-2 pr-3 text-xs text-red-300 max-w-[340px] break-words">{f.error_message || "-"}</td>
                <td className="py-2">
                  {f.resolved_at ? (
                    <span className="badge border-emerald-500/30 text-emerald-300">Resuelto</span>
                  ) : (
                    <button className="btn-primary text-xs" disabled={!!busy} onClick={() => void reprocess(f.id)}>{busy === f.id ? "Procesando..." : "Reprocesar"}</button>
                  )}
                </td>
              </tr>
            ))}
            {(!failures || failures.length === 0) && <tr><td colSpan={6} className="py-6 text-muted">Sin fallos de webhook registrados.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
