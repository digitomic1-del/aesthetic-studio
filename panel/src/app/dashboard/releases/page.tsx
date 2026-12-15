import { createClient } from "@/lib/supabase/server";
import { publishReleaseAction, toggleReleaseActiveAction } from "@/lib/actions";
import { fmtDate } from "@/lib/utils";
import { Package, Upload } from "lucide-react";

export default async function ReleasesPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: apps } = await supabase.from("apps").select("id,name").order("created_at", { ascending: false });
  const appId = sp.app || apps?.[0]?.id || null;
  const { data: releases } = appId ? await supabase.from("app_releases").select("*").eq("app_id", appId).order("created_at", { ascending: false }) : { data: [] as any[] };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Gestor de versiones (APK / OTA)</h1>
        <p className="text-sm text-muted">Publicá versiones, forzá actualizaciones y administrá releases por app.</p>
      </div>

      <div className="grid xl:grid-cols-3 gap-6">
        <div className="card p-4">
          <div className="font-medium flex items-center gap-2 mb-3"><Upload size={16} className="text-accent" />Publicar release</div>
          <form action={publishReleaseAction} className="space-y-3">
            <div>
              <label className="label">App</label>
              <select name="app_id" className="input" defaultValue={appId || ""} required>
                {(apps || []).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Versión</label><input name="version" className="input" placeholder="1.0.4" required /></div>
              <div><label className="label">Build number</label><input name="build_number" className="input" placeholder="12" /></div>
            </div>
            <div><label className="label">URL APK</label><input name="apk_url" className="input" placeholder="https://.../app.apk" /></div>
            <div><label className="label">Versión mínima soportada</label><input name="min_supported_version" className="input" placeholder="1.0.0" /></div>
            <div><label className="label">Notas</label><textarea name="release_notes" className="input min-h-[120px]" placeholder="Qué cambió..." /></div>
            <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="force_update" /> Forzar actualización</label>
            <button className="btn-primary w-full justify-center">Publicar versión</button>
          </form>
          <p className="text-[11px] text-muted mt-3">El SDK compara `latest_version` y abre el modal/flujo de actualización al iniciar.</p>
        </div>

        <div className="xl:col-span-2 card p-4">
          <div className="font-medium flex items-center gap-2 mb-3"><Package size={16} className="text-accent" />Releases</div>
          <div className="space-y-3">
            {(releases || []).map((r: any) => (
              <div key={r.id} className="rounded-xl border bg-white/[0.02] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">v{r.version} {r.build_number ? <span className="text-muted font-normal">({r.build_number})</span> : null}</div>
                    <div className="text-xs text-muted mt-1">{fmtDate(r.published_at || r.created_at)} {r.force_update ? "· forzada" : "· opcional"} {r.min_supported_version ? `· min ${r.min_supported_version}` : ""}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`badge ${r.is_active ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : "border-white/10 text-muted"}`}>{r.is_active ? "activa" : "inactiva"}</span>
                    <form action={toggleReleaseActiveAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="active" value={r.is_active ? "false" : "true"} />
                      <button className="btn-ghost text-xs">{r.is_active ? "Desactivar" : "Activar"}</button>
                    </form>
                  </div>
                </div>
                {r.apk_url && <a className="text-xs text-accent hover:underline break-all" href={r.apk_url} target="_blank">{r.apk_url}</a>}
                {r.release_notes && <p className="text-sm text-muted mt-2 whitespace-pre-wrap">{r.release_notes}</p>}
              </div>
            ))}
            {(!releases || releases.length === 0) && <div className="text-sm text-muted py-8 text-center">No hay releases publicadas para esta app.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
