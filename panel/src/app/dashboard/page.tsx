import Link from "next/link";
import { getVisibleApps } from "@/lib/app-data";
import { createAppAction, saveRemoteConfigAction, sendMessageAction } from "@/lib/actions";
import { cn, isOnline, timeAgo } from "@/lib/utils";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";
import { AlertTriangle, CircleDot, Plus, Radio, Send, Settings2, Smartphone, Users, Wrench } from "lucide-react";

type Search = { app?: string; tab?: string };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  let sp: Search = {};
  try {
    sp = await searchParams;
  } catch {}

  let apps: any[] = [];
  let user: any = null;
  let supabase: any = null;
  try {
    const res = await getVisibleApps();
    apps = res.apps || [];
    user = res.user || null;
    supabase = res.supabase;
  } catch (e) {
    console.error("[DashboardPage] getVisibleApps error:", e);
  }

  let access: any = { profile: { role: "developer" }, ok: true };
  try {
    access = await getAccessState();
  } catch (e) {
    console.error("[DashboardPage] getAccessState error:", e);
  }

  let preview = "developer";
  try {
    preview = await getPreviewMode();
  } catch {}

  const isDev = access?.profile?.role === "developer" && preview !== "user";
  const selectedAppId = sp.app || apps?.[0]?.id || null;
  const selectedApp = apps?.find((a: any) => a.id === selectedAppId) || null;
  const tab = isDev && sp.tab === "developers" ? "developers" : "users";

  let devices: any[] = []; let crashes: any[] = []; let config: any = null; let recentSessions: any[] = [];
  if (selectedAppId && supabase) {
    try {
      const [d, c, rc, s] = await Promise.all([
        supabase.from("devices").select("*").eq("app_id", selectedAppId).order("last_seen_at", { ascending: false }).limit(200),
        isDev ? supabase.from("crash_logs").select("*").eq("app_id", selectedAppId).order("created_at", { ascending: false }).limit(20) : Promise.resolve({ data: [] as any[] }),
        isDev ? supabase.from("remote_configs").select("*").eq("app_id", selectedAppId).maybeSingle() : Promise.resolve({ data: null as any }),
        isDev ? supabase.from("sessions").select("id,started_at,duration_seconds,screen,app_version").eq("app_id", selectedAppId).order("started_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] as any[] }),
      ]);
      devices = d.data || []; crashes = c.data || []; config = rc.data; recentSessions = s.data || [];
    } catch (e) {
      console.error("[DashboardPage] supabase query error:", e);
    }
  }

  const online = devices.filter(d => isOnline(d.last_seen_at));
  const devs = devices.filter(d => d.role === "developer");
  const usersList = devices.filter(d => d.role !== "developer");
  const shown = tab === "developers" ? devs : usersList;
  const blocked = devices.filter(d => d.is_blocked).length;
  const unresolvedCrashes = crashes.filter(c => !c.resolved).length;
  const avgSession = recentSessions.length ? Math.round(recentSessions.reduce((a, s) => a + (s.duration_seconds || 0), 0) / recentSessions.length) : 0;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted">{isDev ? "Telemetría en vivo y control remoto" : "Estado y acceso de tus aplicaciones"}{selectedApp ? ` · ${selectedApp.name}` : ""}</p>
        </div>
        {isDev && (
          <form action={createAppAction} className="card p-3 flex items-end gap-2 flex-wrap">
            <div>
              <label className="label">Nueva app</label>
              <input name="name" className="input w-48" placeholder="Nombre de la app" required />
            </div>
            <div>
              <label className="label">Plataforma</label>
              <select name="platform" className="input w-36"><option value="android">Android</option><option value="ios">iOS</option><option value="multiplatform">Multiplataforma</option></select>
            </div>
            <button className="btn-primary"><Plus size={15} />Registrar app</button>
          </form>
        )}
      </div>

      {!selectedApp && (
        <div className="card p-10 text-center text-muted">
          <Smartphone className="mx-auto mb-3 opacity-50" />
          <p className="font-medium text-text">{isDev ? "Registrá tu primera app" : "No hay aplicaciones disponibles"}</p>
          <p className="text-sm mt-1">{isDev ? <>Al crearla se genera una <code>API_KEY</code> para integrar el SDK.</> : "Cuando haya una app disponible para tu cuenta, aparecerá aquí."}</p>
          {user?.email && <p className="text-xs mt-3">Sesión: {user.email}</p>}
        </div>
      )}

      {selectedApp && (
        <>
          {isDev && (
            <div className="card p-4 flex flex-wrap gap-4 items-center justify-between">
              <div className="flex flex-wrap gap-4 items-center">
                <div><div className="text-xs text-muted">APP_ID</div><code className="text-xs bg-white/5 px-2 py-1 rounded">{selectedApp.id}</code></div>
                <div><div className="text-xs text-muted">API_KEY</div><code className="text-xs bg-white/5 px-2 py-1 rounded break-all">{selectedApp.api_key}</code></div>
              </div>
              <div className="text-xs text-muted">Usá estos valores en el SDK del cliente.</div>
            </div>
          )}

          <div className={cn("grid grid-cols-2 md:grid-cols-3 gap-3", isDev ? "xl:grid-cols-6" : "xl:grid-cols-3")}>
            <Stat icon={<Smartphone size={16} />} label="Dispositivos" value={devices.length} />
            <Stat icon={<CircleDot size={16} className="text-ok" />} label="En línea" value={online.length} tone="ok" />
            <Stat icon={<Users size={16} />} label="Usuarios" value={usersList.length} />
            {isDev && <Stat icon={<Wrench size={16} />} label="Desarrolladores" value={devs.length} />}
            {isDev && <Stat icon={<AlertTriangle size={16} className="text-warn" />} label="Crashes abiertos" value={unresolvedCrashes} tone={unresolvedCrashes ? "warn" : undefined} />}
            {isDev && <Stat icon={<Radio size={16} />} label="Sesión prom." value={`${avgSession}s`} />}
          </div>

          <div className={cn("grid gap-6", isDev ? "xl:grid-cols-3" : "grid-cols-1")}>
            <div className={cn("card p-4", isDev ? "xl:col-span-2" : "")}> 
              <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
                <div className="flex gap-2">
                  <Tab href={`/dashboard?app=${selectedAppId}&tab=users`} active={tab === "users"} label={`Usuarios (${usersList.length})`} />
                  {isDev && <Tab href={`/dashboard?app=${selectedAppId}&tab=developers`} active={tab === "developers"} label={`Desarrolladores (${devs.length})`} />}
                </div>
                {isDev && <div className="text-xs text-muted">{blocked} bloqueado(s)</div>}
              </div>
              <div className="overflow-auto">
                <table className="w-full text-sm">
                  <thead className="text-muted text-xs">
                    <tr className="border-b">
                      <th className="text-left py-2 pr-3">Dispositivo</th>
                      <th className="text-left py-2 pr-3">Etiqueta</th>
                      <th className="text-left py-2 pr-3">Versión</th>
                      <th className="text-left py-2 pr-3">Última vez</th>
                      <th className="text-left py-2 pr-3">Estado</th>
                      {isDev && <th className="text-left py-2">Pantalla</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(d => {
                      const on = isOnline(d.last_seen_at);
                      return (
                        <tr key={d.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                          <td className="py-2 pr-3">
                            {isDev ? <Link href={`/dashboard/devices/${d.id}`} className="hover:underline font-medium">{d.brand || "Android"} {d.model || d.device_id.slice(0, 10)}</Link> : <span className="font-medium">{d.brand || "Android"} {d.model || d.device_id.slice(0, 10)}</span>}
                            <div className="text-[11px] text-muted">{d.os_version ? `Android ${d.os_version}` : ""} {isDev ? d.device_id.slice(0, 12) : ""}</div>
                          </td>
                          <td className="py-2 pr-3 text-muted">{d.label || "-"}</td>
                          <td className="py-2 pr-3 text-muted">{d.app_version || "-"}</td>
                          <td className="py-2 pr-3 text-muted">{timeAgo(d.last_seen_at)}</td>
                          <td className="py-2 pr-3">
                            <span className={cn("badge", on ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : "border-white/10 text-muted")}>{on ? "En línea" : "Offline"}</span>
                            {isDev && d.is_blocked && <span className="badge ml-1 border-red-500/30 text-red-300 bg-red-500/10">Bloqueado</span>}
                          </td>
                          {isDev && <td className="py-2 text-muted truncate max-w-[180px]">{d.screen || "-"}</td>}
                        </tr>
                      );
                    })}
                    {shown.length === 0 && <tr><td colSpan={isDev ? 6 : 5} className="py-8 text-center text-muted">Sin dispositivos en esta categoría.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            {isDev && (
              <div className="space-y-6">
                <div className="card p-4">
                  <div className="flex items-center gap-2 font-medium mb-3"><Settings2 size={16} className="text-accent" />Remote Config (JSON)</div>
                  <form action={saveRemoteConfigAction} className="space-y-3">
                    <input type="hidden" name="app_id" value={selectedAppId!} />
                    <textarea name="config" className="input font-mono text-xs min-h-[160px]" defaultValue={JSON.stringify(config?.config || { welcome_message: "Hola", feature_flags: {} }, null, 2)} />
                    <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="maintenance_mode" defaultChecked={!!config?.maintenance_mode} /> Modo mantenimiento</label>
                    <button className="btn-primary w-full justify-center">Guardar config</button>
                  </form>
                </div>

                <div className="card p-4">
                  <div className="flex items-center gap-2 font-medium mb-3"><Send size={16} className="text-accent" />Mensaje in-app</div>
                  <form action={sendMessageAction} className="space-y-3">
                    <input type="hidden" name="app_id" value={selectedAppId!} />
                    <div>
                      <label className="label">Destino (device row id, vacío = broadcast)</label>
                      <input name="device_row_id" className="input" placeholder="(todos)" />
                    </div>
                    <input name="title" className="input" placeholder="Título" defaultValue="Mensaje" />
                    <textarea name="body" className="input min-h-[80px]" placeholder="Mensaje para mostrar en la app..." required />
                    <button className="btn-primary w-full justify-center">Enviar</button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {isDev && (
            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="font-medium flex items-center gap-2"><AlertTriangle size={16} className="text-warn" />Crashes recientes</div>
                <Link href="/dashboard/assistant" className="text-sm text-accent hover:underline">Analizar con IA →</Link>
              </div>
              <div className="space-y-2">
                {crashes.slice(0, 8).map(c => (
                  <div key={c.id} className="rounded-xl border bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-medium truncate">{c.message}</div>
                      <div className="text-[11px] text-muted shrink-0">{timeAgo(c.created_at)} · v{c.app_version || "?"}</div>
                    </div>
                    <div className="text-xs text-muted mt-1 truncate">{c.stacktrace?.split("\n")[0] || c.screen || "-"}</div>
                  </div>
                ))}
                {crashes.length === 0 && <div className="text-sm text-muted py-4 text-center">Sin crashes reportados.</div>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string | number; tone?: "ok" | "warn" }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-muted text-xs mb-2">{icon}{label}</div>
      <div className={cn("text-2xl font-semibold", tone === "ok" && "text-emerald-300", tone === "warn" && "text-amber-300")}>{value}</div>
    </div>
  );
}
function Tab({ href, active, label }: { href: string; active: boolean; label: string }) {
  return <Link href={href} className={cn("px-3 py-1.5 rounded-lg text-sm border", active ? "bg-accent/15 text-accent border-accent/30" : "text-muted hover:text-text")}>{label}</Link>;
}
