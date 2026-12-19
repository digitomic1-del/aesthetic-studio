import Link from "next/link";
import ReleaseUploader from "./ReleaseUploader";
import ReleaseRealtimeCards from "./ReleaseRealtimeCards";
import { getVisibleApps } from "@/lib/app-data";
import { publishReleaseAction, toggleReleaseActiveAction } from "@/lib/actions";
import { fmtDate } from "@/lib/utils";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";

export default async function ReleasesPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const sp = await searchParams;
  const access = await getAccessState();
  const preview = await getPreviewMode();
  const isDev = access.profile?.role === "developer" && preview !== "user";
  if (!isDev) return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;
  const { apps, supabase } = await getVisibleApps();
  const appId = sp.app || apps?.[0]?.id || null;
  const appIds = (apps || []).map((a: any) => a.id);
  const [releasesRes, latestRes] = appId
    ? await Promise.all([
        supabase.from("app_releases").select("*").eq("app_id", appId).order("updated_at", { ascending: false }).order("created_at", { ascending: false }),
        appIds.length ? supabase.from("app_releases").select("id,app_id,environment,version,apk_url,build_number,is_active,force_update,published_at,created_at,updated_at,release_notes,changelog,runtime_fingerprint,ota_update_id,release_type").in("app_id", appIds).order("updated_at", { ascending: false }).order("created_at", { ascending: false }) : Promise.resolve({ data: [] as any[] }),
      ])
    : [{ data: [] as any[] }, appIds.length ? await supabase.from("app_releases").select("id,app_id,environment,version,apk_url,build_number,is_active,force_update,published_at,created_at,updated_at,release_notes,changelog,runtime_fingerprint,ota_update_id,release_type").in("app_id", appIds).order("updated_at", { ascending: false }).order("created_at", { ascending: false }) : { data: [] as any[] }];
  const releases = (releasesRes as any).data || [];
  const latestRows = (latestRes as any).data || [];
  const latestByApp: Record<string, any> = {};
  for (const r of latestRows) {
    if (!r?.app_id || latestByApp[r.app_id]) continue;
    latestByApp[r.app_id] = r;
  }
  return (
    <div className="p-6 space-y-6">
      <div><h1 className="text-2xl font-semibold">Versiones / APK</h1><p className="text-sm text-muted">Apps registradas y APK descargable por versión.</p></div>

      <div className="card p-4">
        <div className="font-medium mb-3">Apps</div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
          {(apps || []).map((a: any) => {
            const r = latestByApp[a.id];
            const active = a.id === appId;
            return (
              <div key={a.id} className={`border rounded-xl p-4 bg-white/[0.02] ${active ? 'border-accent/50' : 'border-white/10'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">{a.name}</div>
                    <div className="text-xs text-muted">{a.platform}{a.package_name ? ` · ${a.package_name}` : ''}</div>
                    <div className="text-xs text-muted mt-1">Última: {r ? `v${r.version}${r.build_number ? ` (${r.build_number})` : ''}` : 'sin release'}</div>
                  </div>
                  <Link className="btn-ghost text-xs" href={`/dashboard/releases?app=${a.id}`}>{active ? 'Seleccionada' : 'Ver'}</Link>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {r?.apk_url ? <a className="btn-primary text-xs" href={r.apk_url} target="_blank" rel="noreferrer" download>Descargar APK</a> : <span className="text-xs text-muted">Sin APK cargada</span>}
                  {r?.is_active ? <span className="badge border-emerald-500/30 text-emerald-300">activa</span> : null}
                </div>
              </div>
            );
          })}
          {(!apps || apps.length === 0) && <div className="text-muted">Sin apps registradas.</div>}
        </div>
      </div>

      {!appId && <div className="card p-8 text-muted">Registrá una app primero.</div>}
      {appId && (
        <div className="space-y-6">
          <ReleaseRealtimeCards appId={appId} initialReleases={releases as any[]} />

          <div className="grid lg:grid-cols-2 gap-6">
            <details className="card p-4">
              <summary className="cursor-pointer font-medium">Carga manual (fallback)</summary>
              <div className="mt-4 space-y-4">
                <div>
                  <div className="font-medium mb-3">Subir APK y publicar versión</div>
                  <ReleaseUploader apps={(apps || []).map((a: any) => ({ id: a.id, name: a.name, platform: a.platform }))} initialAppId={appId} />
                </div>
                <div>
                  <div className="font-medium mb-2">Publicar por URL externa</div>
                  <form action={publishReleaseAction} className="space-y-3">
                    <input type="hidden" name="app_id" value={appId} />
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="label">Versión</label><input name="version" className="input" placeholder="1.2.0" required /></div>
                      <div><label className="label">Build number</label><input name="build_number" className="input" placeholder="12" /></div>
                    </div>
                    <div><label className="label">URL APK</label><input name="apk_url" className="input" placeholder="https://..." /></div>
                    <div><label className="label">Min. versión soportada</label><input name="min_supported_version" className="input" placeholder="1.0.0" /></div>
                    <div><label className="label">Notas</label><textarea name="release_notes" className="input min-h-[80px]" placeholder="- Fix crash..." /></div>
                    <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="force_update" /> Forzar actualización</label>
                    <button className="btn-ghost">Publicar URL</button>
                  </form>
                </div>
              </div>
            </details>

            <div className="card p-4">
              <div className="font-medium mb-3">Historial</div>
              <div className="space-y-2">
                {(releases || []).map((r: any) => (
                  <div key={r.id} className="border rounded-xl p-3 bg-white/[0.02]">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium">v{r.version} {r.force_update && <span className="badge ml-2 border-red-500/30 text-red-300">force</span>} {r.is_active && <span className="badge ml-2 border-emerald-500/30 text-emerald-300">activa</span>} {r.environment && <span className="badge ml-2">{r.environment}</span>}</div>
                        <div className="text-xs text-muted">{fmtDate(r.published_at || r.updated_at || r.created_at)} · min {r.min_supported_version || "-"}</div>
                      </div>
                      <form action={toggleReleaseActiveAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="active" value={r.is_active ? "false" : "true"} /><button className="btn-ghost text-xs">{r.is_active ? "Desactivar" : "Activar"}</button></form>
                    </div>
                    {(r.changelog || r.release_notes) && <div className="text-xs text-muted mt-2 whitespace-pre-wrap">{r.changelog || r.release_notes}</div>}
                    {(r.file_size || r.checksum) && <div className="text-xs text-muted mt-2">{r.file_size ? `${(Number(r.file_size) / 1024 / 1024).toFixed(1)} MB` : ""}{r.checksum ? ` · sha256 ${String(r.checksum).slice(0, 12)}` : ""}</div>}
                    {r.apk_url && <a className="text-xs text-accent mt-2 inline-block hover:underline" href={r.apk_url} target="_blank" rel="noreferrer" download>Descargar APK</a>}
                  </div>
                ))}
                {(!releases || releases.length === 0) && <div className="text-sm text-muted py-6 text-center">Sin releases.</div>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
