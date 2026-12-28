import Link from "next/link";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";
import { createAdminClient } from "@/lib/supabase/admin";

async function guard() {
  const state = await getAccessState();
  const preview = await getPreviewMode();
  const dev = state.profile?.role === "developer" && preview !== "user";
  return { dev };
}

export default async function VersionsPage() {
  const { dev } = await guard();
  if (!dev) return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;
  const admin = createAdminClient();
  const [{ data: apps }, { data: releases }, { data: syncRuns }] = await Promise.all([
    admin.from("apps").select("id,name,platform,created_at").order("created_at", { ascending: false }).limit(20),
    admin.from("app_releases").select("id,app_id,version,apk_url,file_size,checksum,is_active,force_update,published_at,created_at").order("created_at", { ascending: false }).limit(20),
    admin.from("integration_sync_runs").select("id,platforms,status,reason,created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  const modules = [
    { name: "Dashboard operativo", dev: true, user: true, note: "Usuarios ven estado básico; dev ve métricas y controles." },
    { name: "Versiones y Entornos", dev: true, user: false, note: "Solo desarrollador." },
    { name: "Versiones APK", dev: true, user: false, note: "Publicación y force update." },
    { name: "Control PC / Voz", dev: true, user: false, note: "Incluye dictado/órdenes y control remoto." },
    { name: "Asistente IA / Diagnóstico", dev: true, user: false, note: "Análisis y mejora continua." },
    { name: "Membresías y Pagos", dev: true, user: false, note: "Configuración y control de acceso." },
    { name: "Planes", dev: true, user: false, note: "ABM de planes y prueba gratis." },
    { name: "Monetización", dev: true, user: false, note: "Sponsor, referidos y comisiones." },
    { name: "Mi membresía / Paywall", dev: false, user: true, note: "Pago y estado de suscripción." },
    { name: "Detalle de dispositivo / datos", dev: true, user: false, note: "Logs, crashes, comandos, bloqueo." },
  ];
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Versiones y Entornos de App</h1>
        <p className="text-sm text-muted">Estado de módulos por entorno. Usá &quot;Vista previa&quot; en la barra lateral para simular el modo usuario.</p>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <EnvCard title="Modo Desarrollador" desc="Acceso total a herramientas, diagnóstico, datos y configuración." badge="DEV" />
        <EnvCard title="Modo Usuario Final" desc="Interfaz operativa limpia, sin herramientas de desarrollo ni administración interna." badge="USER" />
      </div>
      <div className="card p-4 overflow-auto">
        <div className="font-medium mb-3">Módulos por entorno</div>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Módulo</th><th className="text-left py-2 pr-3">Desarrollador</th><th className="text-left py-2 pr-3">Usuario final</th><th className="text-left py-2">Nota</th></tr>
          </thead>
          <tbody>
            {modules.map(m => (
              <tr key={m.name} className="border-b border-white/5">
                <td className="py-2 pr-3 font-medium">{m.name}</td>
                <td className="py-2 pr-3">{m.dev ? <span className="text-emerald-300">Activo</span> : <span className="text-muted">No</span>}</td>
                <td className="py-2 pr-3">{m.user ? <span className="text-emerald-300">Activo</span> : <span className="text-muted">Oculto/Bloqueado</span>}</td>
                <td className="py-2 text-muted">{m.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="card p-4">
          <div className="font-medium mb-3">Apps registradas</div>
          <div className="space-y-2 text-sm">
            {(apps || []).map((a: any) => <div key={a.id} className="flex items-center justify-between border-b border-white/5 py-2"><span>{a.name}</span><span className="text-muted text-xs">{a.platform}</span></div>)}
            {(!apps || apps.length === 0) && <div className="text-muted">Sin apps.</div>}
          </div>
        </div>
        <div className="card p-4">
          <div className="font-medium mb-3">Releases recientes</div>
          <div className="space-y-2 text-sm">
            {(releases || []).map((r: any) => (
              <div key={r.id} className="flex items-center justify-between gap-3 border-b border-white/5 py-2">
                <span>v{r.version} {r.force_update ? <span className="text-amber-300 text-xs">(force)</span> : null}</span>
                <span className="flex items-center gap-3 text-xs text-muted">
                  {r.file_size ? `${(Number(r.file_size) / 1024 / 1024).toFixed(1)} MB` : ""}
                  <span>{r.is_active ? "activa" : "inactiva"}</span>
                  {r.apk_url ? <a className="text-accent hover:underline" href={r.apk_url} download>APK</a> : null}
                </span>
              </div>
            ))}
            {(!releases || releases.length === 0) && <div className="text-muted">Sin releases.</div>}
          </div>
        </div>
      </div>
      <div className="card p-4">
        <div className="font-medium mb-3">Sincronizaciones de plataformas</div>
        <div className="space-y-2 text-sm">
          {(syncRuns || []).map((r: any) => (
            <div key={r.id} className="flex items-center justify-between gap-3 border-b border-white/5 py-2">
              <span className="text-xs text-muted">{(r.platforms || []).join(", ") || "todas"} · {r.reason || "manual"}</span>
              <span className="text-xs">{r.status}</span>
            </div>
          ))}
          {(!syncRuns || syncRuns.length === 0) && <div className="text-muted">Sin sincronizaciones registradas.</div>}
        </div>
      </div>
      <div className="card p-4 text-sm text-muted">
        Atajos: <Link className="text-accent hover:underline" href="/dashboard/planes">Planes</Link> · <Link className="text-accent hover:underline" href="/dashboard/monetization">Monetización</Link> · <Link className="text-accent hover:underline" href="/dashboard/releases">Subir APK</Link> · <Link className="text-accent hover:underline" href="/dashboard/memberships">Membresías y Pagos</Link>
      </div>
    </div>
  );
}

function EnvCard({ title, desc, badge }: { title: string; desc: string; badge: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs text-accent mb-2">{badge}</div>
      <div className="font-semibold">{title}</div>
      <p className="text-sm text-muted mt-2">{desc}</p>
    </div>
  );
}
