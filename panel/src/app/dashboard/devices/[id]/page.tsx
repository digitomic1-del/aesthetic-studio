import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveCrashAction, sendMessageAction, toggleBlockAction, updateDeviceAction } from "@/lib/actions";
import { fmtDate, isOnline, timeAgo } from "@/lib/utils";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";
import { ArrowLeft, Ban, Bug, CheckCircle2, MessageSquare, Save, Shield, Smartphone } from "lucide-react";

export default async function DeviceDetail({ params }: { params: Promise<{ id: string }> }) {
  const access = await getAccessState();
  const preview = await getPreviewMode();
  const isDev = access.profile?.role === "developer" && preview !== "user";
  if (!isDev) return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;

  const { id } = await params;
  const supabase = await createClient();
  const { data: device } = await supabase.from("devices").select("*, apps(name)").eq("id", id).single();
  if (!device) notFound();
  const [{ data: crashes }, { data: sessions }, { data: commands }] = await Promise.all([
    supabase.from("crash_logs").select("*").eq("device_row_id", id).order("created_at", { ascending: false }).limit(20),
    supabase.from("sessions").select("*").eq("device_row_id", id).order("started_at", { ascending: false }).limit(15),
    supabase.from("device_commands").select("*").or(`device_row_id.eq.${id},and(device_row_id.is.null,app_id.eq.${device.app_id})`).order("created_at", { ascending: false }).limit(10),
  ]);
  const online = isOnline(device.last_seen_at);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center gap-3">
        <Link href={`/dashboard?app=${device.app_id}`} className="btn-ghost"><ArrowLeft size={16} />Volver</Link>
        <div>
          <h1 className="text-2xl font-semibold">{device.brand} {device.model || "Dispositivo"}</h1>
          <p className="text-sm text-muted">{(device.apps as any)?.name} · {device.device_id}</p>
        </div>
        <div className="ml-auto flex gap-2">
          <span className={`badge ${online ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : "border-white/10 text-muted"}`}>{online ? "En línea" : "Offline"}</span>
          <span className={`badge ${device.role === "developer" ? "border-cyan-500/30 text-cyan-300 bg-cyan-500/10" : "border-white/10 text-muted"}`}>{device.role === "developer" ? "Desarrollador" : "Usuario"}</span>
          {device.is_blocked && <span className="badge border-red-500/30 text-red-300 bg-red-500/10">Bloqueado</span>}
        </div>
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
        <Info label="Versión app" value={device.app_version || "-"} />
        <Info label="Android" value={`${device.os_version || "-"} ${device.sdk_int ? `(SDK ${device.sdk_int})` : ""}`} />
        <Info label="Última conexión" value={timeAgo(device.last_seen_at)} sub={fmtDate(device.last_seen_at)} />
        <Info label="Instalado" value={fmtDate(device.installed_at)} sub={`Primera vez: ${fmtDate(device.first_seen_at)}`} />
      </div>

      <div className="grid xl:grid-cols-3 gap-6">
        <div className="space-y-6">
          <div className="card p-4">
            <div className="font-medium flex items-center gap-2 mb-3"><Smartphone size={16} className="text-accent" />Identidad / rol</div>
            <form action={updateDeviceAction} className="space-y-3">
              <input type="hidden" name="id" value={device.id} />
              <div>
                <label className="label">Etiqueta (ej. &quot;Cliente Juan - Sucursal Centro&quot;)</label>
                <input name="label" className="input" defaultValue={device.label || ""} />
              </div>
              <div>
                <label className="label">Rol</label>
                <select name="role" className="input" defaultValue={device.role}>
                  <option value="user">Usuario final</option>
                  <option value="developer">Desarrollador (debug)</option>
                </select>
                <p className="text-[11px] text-muted mt-1">El SDK no puede auto-promoverse a developer; solo el panel.</p>
              </div>
              <button className="btn-primary w-full justify-center"><Save size={15} />Guardar</button>
            </form>
          </div>

          <div className="card p-4">
            <div className="font-medium flex items-center gap-2 mb-3"><Ban size={16} className="text-red-300" />Kill Switch (bloqueo remoto)</div>
            <form action={toggleBlockAction} className="space-y-3">
              <input type="hidden" name="id" value={device.id} />
              <input type="hidden" name="blocked" value={device.is_blocked ? "false" : "true"} />
              <div>
                <label className="label">Mensaje de bloqueo</label>
                <textarea name="block_message" className="input min-h-[90px]" defaultValue={device.block_message || ""} />
              </div>
              <button className={device.is_blocked ? "btn-primary w-full justify-center" : "btn-danger w-full justify-center"}>
                {device.is_blocked ? <><CheckCircle2 size={15} />Desbloquear dispositivo</> : <><Ban size={15} />Bloquear dispositivo</>}
              </button>
              <p className="text-[11px] text-muted">La app muestra una pantalla ineludible con este mensaje al recibir el estado bloqueado.</p>
            </form>
          </div>

          <div className="card p-4">
            <div className="font-medium flex items-center gap-2 mb-3"><MessageSquare size={16} className="text-accent" />Enviar mensaje</div>
            <form action={sendMessageAction} className="space-y-3">
              <input type="hidden" name="app_id" value={device.app_id} />
              <input type="hidden" name="device_row_id" value={device.id} />
              <input name="title" className="input" placeholder="Título" defaultValue="Mensaje del equipo" />
              <textarea name="body" className="input min-h-[80px]" placeholder="Mensaje..." required />
              <button className="btn-primary w-full justify-center">Enviar a este dispositivo</button>
            </form>
          </div>
        </div>

        <div className="xl:col-span-2 space-y-6">
          <div className="card p-4">
            <div className="font-medium flex items-center gap-2 mb-3"><Bug size={16} className="text-warn" />Crashes / errores</div>
            <div className="space-y-2">
              {(crashes || []).map((c: any) => (
                <div key={c.id} className="rounded-xl border bg-white/[0.02] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`badge ${c.severity === 'fatal' || c.severity === 'error' ? 'border-red-500/30 text-red-300 bg-red-500/10' : 'border-amber-500/30 text-amber-300 bg-amber-500/10'}`}>{c.severity}</span>
                        <span className="text-sm font-medium truncate">{c.message}</span>
                      </div>
                      <div className="text-xs text-muted mt-1">{timeAgo(c.created_at)} · v{c.app_version || "?"} · {c.screen || "sin pantalla"}</div>
                    </div>
                    <form action={resolveCrashAction}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="resolved" value={c.resolved ? "false" : "true"} />
                      <button className="btn-ghost text-xs">{c.resolved ? "Reabrir" : "Resolver"}</button>
                    </form>
                  </div>
                  {c.stacktrace && <pre className="mt-2 text-[11px] text-muted overflow-auto max-h-40 whitespace-pre-wrap">{c.stacktrace}</pre>}
                </div>
              ))}
              {(!crashes || crashes.length === 0) && <div className="text-sm text-muted py-6 text-center">Sin crashes para este dispositivo.</div>}
            </div>
          </div>

          <div className="card p-4">
            <div className="font-medium flex items-center gap-2 mb-3"><Shield size={16} className="text-accent" />Sesiones recientes</div>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted"><tr className="border-b"><th className="text-left py-2 pr-3">Inicio</th><th className="text-left py-2 pr-3">Duración</th><th className="text-left py-2 pr-3">Pantalla</th><th className="text-left py-2">Versión</th></tr></thead>
                <tbody>
                  {(sessions || []).map((s: any) => (
                    <tr key={s.id} className="border-b border-white/5">
                      <td className="py-2 pr-3 text-muted">{fmtDate(s.started_at)}</td>
                      <td className="py-2 pr-3">{s.duration_seconds || 0}s</td>
                      <td className="py-2 pr-3 text-muted">{s.screen || "-"}</td>
                      <td className="py-2 text-muted">{s.app_version || "-"}</td>
                    </tr>
                  ))}
                  {(!sessions || sessions.length === 0) && <tr><td colSpan={4} className="py-6 text-center text-muted">Sin sesiones.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card p-4">
            <div className="font-medium mb-3">Comandos / mensajes recientes</div>
            <div className="space-y-2">
              {(commands || []).map((c: any) => (
                <div key={c.id} className="flex items-center justify-between gap-3 rounded-xl border bg-white/[0.02] px-3 py-2 text-sm">
                  <div><span className="text-muted mr-2">{c.command_type}</span>{c.title || c.body}</div>
                  <div className="text-xs text-muted">{c.status} · {timeAgo(c.created_at)}</div>
                </div>
              ))}
              {(!commands || commands.length === 0) && <div className="text-sm text-muted py-4 text-center">Sin comandos.</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="card p-4"><div className="text-xs text-muted mb-1">{label}</div><div className="font-medium">{value}</div>{sub && <div className="text-[11px] text-muted mt-1">{sub}</div>}</div>;
}


