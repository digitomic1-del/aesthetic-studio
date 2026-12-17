import { requireDeveloper } from "@/lib/auth-profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateAppSecurityConfigAction } from "@/lib/security-actions";

export default async function SecurityPage() {
  await requireDeveloper();
  const admin = createAdminClient();
  const [{ data: cfg }, { data: logs }] = await Promise.all([
    admin.from("app_security_config").select("*").eq("id", 1).maybeSingle(),
    admin.from("panel_security_audit_logs").select("id,created_at,source,route,method,ip,reason,severity,email,metadata").order("created_at", { ascending: false }).limit(100),
  ]);
  const c = cfg || { min_supported_version: "1.0.0", kill_switch_enabled: false, kill_switch_message: "Servicio temporalmente bloqueado por seguridad." };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Seguridad y Kill-Switch</h1>
        <p className="text-sm text-muted">Control remoto de versiones mínimas, bloqueo de emergencia y auditoría de intentos sospechosos.</p>
      </div>

      <div className="card p-5">
        <div className="font-medium mb-4">Control remoto (Aesthetic Studio / APK)</div>
        <form action={updateAppSecurityConfigAction} className="grid md:grid-cols-2 gap-4 items-end">
          <label className="block">
            <div className="label">Versión mínima oficial autorizada</div>
            <input name="min_supported_version" defaultValue={String(c.min_supported_version || "1.0.0")} className="input" placeholder="1.3.0" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted pb-2">
            <input type="checkbox" name="kill_switch_enabled" defaultChecked={Boolean(c.kill_switch_enabled)} />
            Activar bloqueo de emergencia global (Kill-Switch)
          </label>
          <label className="block md:col-span-2">
            <div className="label">Mensaje de bloqueo</div>
            <input name="kill_switch_message" defaultValue={String(c.kill_switch_message || "")} className="input" />
          </label>
          <div className="md:col-span-2"><button className="btn-primary">Guardar configuración de seguridad</button></div>
        </form>
        <p className="text-xs text-muted mt-3">Al subir la versión mínima, conexiones de apps inferiores quedan bloqueadas. Kill-switch bloquea telemetría/operación remota hasta desactivarlo.</p>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Security Audit Logs (últimos 100)</div>
        <table className="w-full text-sm min-w-[980px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Severidad</th><th className="text-left py-2 pr-3">Motivo</th><th className="text-left py-2 pr-3">Ruta</th><th className="text-left py-2 pr-3">IP</th><th className="text-left py-2 pr-3">Usuario</th><th className="text-left py-2">Detalle</th></tr>
          </thead>
          <tbody>
            {(logs || []).map((l: any) => (
              <tr key={l.id} className="border-b border-white/5 align-top">
                <td className="py-2 pr-3 text-muted whitespace-nowrap">{new Date(l.created_at).toLocaleString("es-AR")}</td>
                <td className="py-2 pr-3"><span className={`badge ${l.severity === "critical" ? "border-red-500/30 text-red-300" : l.severity === "warn" ? "border-amber-500/30 text-amber-300" : "border-emerald-500/30 text-emerald-300"}`}>{l.severity}</span></td>
                <td className="py-2 pr-3">{l.reason}</td>
                <td className="py-2 pr-3 text-muted text-xs">{l.method || ""} {l.route || ""}</td>
                <td className="py-2 pr-3 text-muted text-xs">{l.ip || "-"}</td>
                <td className="py-2 pr-3 text-muted text-xs">{l.email || "-"}</td>
                <td className="py-2 text-muted text-xs max-w-[360px] truncate" title={JSON.stringify(l.metadata || {})}>{JSON.stringify(l.metadata || {})}</td>
              </tr>
            ))}
            {(!logs || logs.length === 0) && <tr><td colSpan={7} className="py-6 text-muted">Sin eventos registrados.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
