import { readFileSync } from "node:fs";
import path from "node:path";
import IntegrationControls from "./IntegrationControls";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile, getPreviewMode } from "@/lib/auth-profile";
import { fmtDate } from "@/lib/utils";

export default async function IntegrationsPage() {
  const { user, profile } = await getMyProfile();
  const preview = await getPreviewMode();
  if (!user || (profile?.role !== "developer" && String(user.email || "").toLowerCase() !== "digitomic1@gmail.com") || preview === "user") {
    return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;
  }

  const cfg = JSON.parse(readFileSync(path.join(process.cwd(), "platform.config.json"), "utf8"));
  const admin = createAdminClient();
  const { data: runs } = await admin.from("integration_sync_runs").select("*").order("created_at", { ascending: false }).limit(30);

  const tokenState: Record<string, boolean> = {
    github: Boolean(process.env.INTEGRATION_GITHUB_TOKEN || process.env.GITHUB_TOKEN),
    vercel: Boolean(process.env.VERCEL_TOKEN),
    supabase: Boolean(process.env.SUPABASE_ACCESS_TOKEN),
    expo: Boolean(process.env.EXPO_TOKEN),
    cloudflare: Boolean(process.env.CLOUDFLARE_API_TOKEN),
  };
  const callbackReady = Boolean(process.env.INTEGRATION_CALLBACK_SECRET && process.env.INTEGRATION_CALLBACK_URL);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Integraciones</h1>
        <p className="text-sm text-muted">AppCommand Center dispara y registra cambios reales en GitHub, Vercel, Supabase, Expo y Cloudflare.</p>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
        {Object.entries(cfg.platforms).map(([name, p]: any) => (
          <div key={name} className="card p-4">
            <div className="flex items-center justify-between">
              <div className="font-medium capitalize">{name}</div>
              <span className={`badge ${p.enabled && tokenState[name] ? "border-emerald-500/30 text-emerald-300" : "border-amber-500/30 text-amber-300"}`}>{p.enabled && tokenState[name] ? "listo" : "configurar"}</span>
            </div>
            <div className="text-xs text-muted mt-2 break-all">{p.productionUrl || p.repo || p.project || p.projectRef || p.app || ""}</div>
            <div className="text-xs text-muted mt-1">Token: {tokenState[name] ? "presente" : " faltante"}</div>
          </div>
        ))}
        <div className="card p-4">
          <div className="font-medium">Callback</div>
          <span className={`badge ${callbackReady ? "border-emerald-500/30 text-emerald-300" : "border-amber-500/30 text-amber-300"}`}>{callbackReady ? "listo" : "configurar"}</span>
          <div className="text-xs text-muted mt-2">Eventos de finalización vuelven a AppCommand Center.</div>
        </div>
      </div>

      <IntegrationControls />

      <div className="card p-4">
        <div className="font-medium mb-3">Historial de sincronizaciones</div>
        <div className="space-y-2">
          {(runs || []).map((r: any) => (
            <div key={r.id} className="border rounded-xl p-3 bg-white/[0.02]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-sm">{(r.platforms || []).join(", ") || "todas"}</div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span className="badge">{r.status}</span>
                  <span>{fmtDate(r.created_at)}</span>
                </div>
              </div>
              <div className="text-xs text-muted mt-1">{r.reason || "manual"}</div>
              {r.workflow_url && <a className="text-xs text-accent mt-2 inline-block hover:underline" href={r.workflow_url} target="_blank" rel="noreferrer">Ver workflow</a>}
              {r.details && Object.keys(r.details).length > 0 && <pre className="text-[11px] text-muted mt-2 overflow-auto max-h-32">{JSON.stringify(r.details, null, 2)}</pre>}
            </div>
          ))}
          {(!runs || runs.length === 0) && <div className="text-sm text-muted py-6 text-center">Sin sincronizaciones registradas.</div>}
        </div>
      </div>
    </div>
  );
}
