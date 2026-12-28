"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ReleaseRow = {
  id?: string;
  app_id?: string | null;
  environment?: string | null;
  version?: string | null;
  apk_url?: string | null;
  changelog?: string | null;
  release_notes?: string | null;
  updated_at?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  runtime_fingerprint?: string | null;
  ota_update_id?: string | null;
  release_type?: string | null;
  is_active?: boolean | null;
  is_mandatory?: boolean | null;
};

function normalize(r: ReleaseRow | null | undefined): ReleaseRow | null {
  if (!r) return null;
  return {
    ...r,
    environment: r.environment === "developer" ? "developer" : r.environment === "end_user" ? "end_user" : r.environment,
    apk_url: r.apk_url || "",
    version: r.version || "",
  };
}

function labelFor(env: "developer" | "end_user") {
  return env === "developer" ? "APK Desarrollador" : "APK Usuario Final";
}

function qrUrl(apkUrl: string) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=0&data=${encodeURIComponent(apkUrl)}`;
}

export default function ReleaseRealtimeCards({ appId, initialReleases }: { appId: string; initialReleases: ReleaseRow[] }) {
  const supabase = useMemo(() => createClient(), []);
  const baseRows = useMemo(() => (initialReleases || []).map((r) => normalize(r)!).filter(Boolean) as ReleaseRow[], [initialReleases]);
  const [liveRows, setLiveRows] = useState<ReleaseRow[] | null>(null);
  const rows = liveRows ?? baseRows;
  const [status, setStatus] = useState<"connecting" | "live" | "error">("connecting");

  useEffect(() => {
    let mounted = true;
    const channel = supabase
      .channel(`app-releases:${appId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "app_releases" }, (payload) => {
        if (!mounted) return;
        const next = normalize((payload.new || payload.old) as ReleaseRow);
        if (!next) return;
        const nextAppId = String(next.app_id || "");
        if (nextAppId && nextAppId !== appId) return;
        setLiveRows((prev) => {
          const base = prev ?? baseRows;
          const without = base.filter((r) => !(r.environment === next.environment && (r.app_id || "") === (next.app_id || "")) && r.id !== next.id);
          if (payload.eventType === "DELETE") return without;
          return [next, ...without];
        });
      })
      .subscribe((s) => {
        if (!mounted) return;
        if (s === "SUBSCRIBED") setStatus("live");
        else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") setStatus("error");
      });

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [supabase, appId, baseRows]);

  const byEnv = useMemo(() => {
    const dev = rows.find((r) => r.environment === "developer") || null;
    const end = rows.find((r) => r.environment === "end_user") || rows.find((r) => r.environment !== "developer") || null;
    return { developer: dev, end_user: end } as const;
  }, [rows]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="font-medium">Versiones sincronizadas</div>
          <div className="text-xs text-muted">Actualización en tiempo real desde app_releases (sin recargar).</div>
        </div>
        <span className={`badge ${status === "live" ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : status === "error" ? "border-red-500/30 text-red-300 bg-red-500/10" : "border-amber-500/30 text-amber-300 bg-amber-500/10"}`}>
          {status === "live" ? "Sincronizado en vivo" : status === "error" ? "Reconectando..." : "Conectando..."}
        </span>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {(["developer", "end_user"] as const).map((env) => {
          const r = byEnv[env];
          const apkUrl = r?.apk_url || "";
          const version = r?.version || "-";
          const when = r?.updated_at || r?.published_at || r?.created_at || null;
          const note = r?.changelog || r?.release_notes || "";
          return (
            <div key={env} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium">{labelFor(env)}</div>
                  <div className="text-xs text-muted mt-1">Versión: <span className="text-text">{version}</span></div>
                  <div className="text-xs text-muted">Estado: {apkUrl ? "Lista para descargar" : "Sin APK publicada"}</div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={`badge ${apkUrl ? "border-cyan-500/30 text-cyan-300 bg-cyan-500/10" : "border-white/10 text-muted"}`}>{r?.release_type || (env === "developer" ? "dev" : "prod")}</span>
                  {r?.is_mandatory ? <span className="badge border-red-500/30 text-red-300 bg-red-500/10">Obligatoria</span> : null}
                </div>
              </div>

              {apkUrl ? (
                <div className="flex gap-4 items-start flex-wrap">
                  <img src={qrUrl(apkUrl)} alt={`QR ${labelFor(env)}`} width={140} height={140} className="rounded-xl border border-white/10 bg-white p-1" loading="lazy" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <a className="btn-primary inline-flex" href={apkUrl} target="_blank" rel="noreferrer" download>Descargar APK</a>
                    <div className="text-[11px] text-muted break-all">{apkUrl}</div>
                    {r?.runtime_fingerprint ? <div className="text-[11px] text-muted break-all">Fingerprint: {r.runtime_fingerprint}</div> : null}
                    {r?.ota_update_id ? <div className="text-[11px] text-muted break-all">OTA: {r.ota_update_id}</div> : null}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-muted">Esperando sincronización para este entorno.</div>
              )}

              {note ? <div className="text-xs text-muted whitespace-pre-wrap border-t border-white/5 pt-2">{note}</div> : null}
              <div className="text-[11px] text-muted">{when ? `Actualizado: ${new Date(when).toLocaleString("es-AR")}` : "Sin fecha"}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
