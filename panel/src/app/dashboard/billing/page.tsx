import { getAccessState, getMembershipConfig, formatARS, fmtDateShort } from "@/lib/auth-profile";
import { createAdminClient } from "@/lib/supabase/admin";

async function getAppCommandSummary() {
  try {
    const admin = createAdminClient();
    const [{ count: usersCount }, { data: paid }, { data: active }] = await Promise.all([
      admin.from("panel_profiles").select("id", { count: "exact", head: true }),
      admin.from("panel_payment_logs").select("amount,currency,status").eq("status", "approved").limit(500),
      admin.from("panel_profiles").select("id,access_status,subscription_end").in("access_status", ["active_paid", "trial", "free_override"]).limit(500),
    ]);
    const revenue = (paid || []).reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
    return { usersCount: usersCount || 0, revenue, activeCount: (active || []).length };
  } catch { return { usersCount: 0, revenue: 0, activeCount: 0 }; }
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ status?: string; reason?: string }> }) {
  const sp = await searchParams;
  const state = await getAccessState();
  const cfg = state.config || await getMembershipConfig();
  const p = state.profile;
  const isDev = p?.role === "developer";

  if (!isDev) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="card p-8 mt-8">
          <h1 className="text-2xl font-semibold">Acceso restringido</h1>
          <p className="text-muted mt-3">AppCommand Center es privado del propietario. Si sos usuario de Aesthetic Studio, usá la app/sitio de Aesthetic Studio.</p>
        </div>
      </div>
    );
  }

  const s = await getAppCommandSummary();
  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Membresía / Control (Propietario)</h1>
        <p className="text-sm text-muted">AppCommand Center es privado. Desde aquí controlás el modelo de membresía que se aplica a Aesthetic Studio.</p>
      </div>
      {sp.status === "cancelled_subscription" && <div className="card p-4 border-emerald-500/30 bg-emerald-500/10 text-sm">Suscripción cancelada (si aplicaba).</div>}
      {sp.status === "error" && <div className="card p-4 border-red-500/30 bg-red-500/10 text-sm">Error: {sp.reason || "desconocido"}</div>}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="card p-5"><div className="text-sm text-muted">Usuarios (panel)</div><div className="text-2xl font-semibold mt-1">{s.usersCount}</div></div>
        <div className="card p-5"><div className="text-sm text-muted">Accesos activos/trial/cortesía</div><div className="text-2xl font-semibold mt-1">{s.activeCount}</div></div>
        <div className="card p-5"><div className="text-sm text-muted">Ingresos aprobados (log)</div><div className="text-2xl font-semibold mt-1">{formatARS(s.revenue)} ARS</div></div>
      </div>
      <div className="card p-5 space-y-2">
        <div className="font-medium">Configuración actual</div>
        <div className="text-sm text-muted">Precios y duración: se definen por plan en <a className="text-accent hover:underline" href="/dashboard/planes">Planes</a> (fuente única).</div>
        <div className="text-sm text-muted">Moneda base: <span className="text-text">{cfg.currency}</span> · Ciclo: {cfg.billing_cycle_days} días · Prueba gratis: {Number(cfg.trial_days || 0)} días</div>
        <div className="text-sm text-muted">Pago único: {cfg.allow_one_time_payment ? "sí" : "no"} · Débito automático: {cfg.allow_recurring_subscription ? "sí" : "no"}</div>
        <div className="text-sm text-muted">Tu cuenta: <span className="text-text">{p?.email}</span> ({p?.role}) - acceso {p?.access_status} · vence {fmtDateShort(p?.subscription_end)}</div>
        <a className="btn-primary inline-flex mt-2" href="/dashboard/memberships">Abrir Gestión de Membresías y Pagos</a>
      </div>
      <div className="card p-5">
        <div className="font-medium">Aplicación a Aesthetic Studio</div>
        <p className="text-sm text-muted mt-2">Este panel controla prueba gratis, vigencias, habilitación/bloqueo y estado de pagos. Los precios/cobros se toman de los Planes configurados.</p>
      </div>
    </div>
  );
}
