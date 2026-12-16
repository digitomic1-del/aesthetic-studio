import { getVisibleApps } from "@/lib/app-data";
import { publishReleaseAction, toggleReleaseActiveAction } from "@/lib/actions";
import { fmtDate } from "@/lib/utils";

export default async function ReleasesPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const sp = await searchParams;
  const { apps, supabase } = await getVisibleApps();
  const appId = sp.app || apps?.[0]?.id || null;
  const { data: releases } = appId ? await supabase.from("app_releases").select("*").eq("app_id", appId).order("created_at", { ascending: false }) : { data: [] as any[] };
  return (
    <div className="p-6 space-y-6">
      <div><h1 className="text-2xl font-semibold">Versiones / APK</h1><p className="text-sm text-muted">Publicá releases y marcá force update.</p></div>
      {!appId && <div className="card p-8 text-muted">Registrá una app primero.</div>}
      {appId && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="card p-4">
            <div className="font-medium mb-3">Publicar nueva versión</div>
            <form action={publishReleaseAction} className="space-y-3">
              <input type="hidden" name="app_id" value={appId} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Versión</label><input name="version" className="input" placeholder="1.2.0" required /></div>
                <div><label className="label">Build number</label><input name="build_number" className="input" placeholder="12" /></div>
              </div>
              <div><label className="label">URL APK (Storage/S3)</label><input name="apk_url" className="input" placeholder="https://..." /></div>
              <div><label className="label">Min. versión soportada</label><input name="min_supported_version" className="input" placeholder="1.0.0" /></div>
              <div><label className="label">Notas</label><textarea name="release_notes" className="input min-h-[100px]" placeholder="- Fix crash..." /></div>
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="force_update" /> Forzar actualización</label>
              <button className="btn-primary">Publicar</button>
            </form>
          </div>
          <div className="card p-4">
            <div className="font-medium mb-3">Historial</div>
            <div className="space-y-2">
              {(releases || []).map((r: any) => (
                <div key={r.id} className="border rounded-xl p-3 bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium">v{r.version} {r.force_update && <span className="badge ml-2 border-red-500/30 text-red-300">force</span>} {r.is_active && <span className="badge ml-2 border-emerald-500/30 text-emerald-300">activa</span>}</div>
                      <div className="text-xs text-muted">{fmtDate(r.published_at || r.created_at)} · min {r.min_supported_version || "-"}</div>
                    </div>
                    <form action={toggleReleaseActiveAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "false" : "true"} /><button className="btn-ghost text-xs">{r.is_active ? "Desactivar" : "Activar"}</button></form>
                  </div>
                  {r.release_notes && <div className="text-xs text-muted mt-2 whitespace-pre-wrap">{r.release_notes}</div>}
                  {r.apk_url && <a className="text-xs text-accent mt-2 inline-block hover:underline" href={r.apk_url} target="_blank">Descargar APK</a>}
                </div>
              ))}
              {(!releases || releases.length === 0) && <div className="text-sm text-muted py-6 text-center">Sin releases.</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
