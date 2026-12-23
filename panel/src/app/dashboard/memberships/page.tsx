import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper, formatARS, fmtDateShort } from "@/lib/auth-profile";
import { saveMembershipConfigAction, updateUserAccessAction } from "@/lib/membership-actions";
import { setAppMembershipStatusAction } from "@/lib/app-membership-admin";
import ResetMembershipDaysButton from "./ResetMembershipDaysButton";

export default async function MembershipsPage() {
  await requireDeveloper();
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const admin = createAdminClient();
  let config: any = null;
  let users: any[] = [];
  let payments: any[] = [];
  let appMembers: any[] = [];
  try {
    const res = await Promise.all([
      admin.from("panel_membership_config").select("*").eq("id", 1).maybeSingle(),
      admin.from("panel_profiles").select("id,email,role,access_status,payment_type,subscription_end,created_at").order("created_at", { ascending: false }).limit(200),
      admin.from("panel_payment_logs").select("*").order("created_at", { ascending: false }).limit(100),
      admin.from("app_memberships").select("id,user_id,email,status,plan_type,amount_paid,currency,mp_payment_id,mp_preapproval_id,paid_at,expires_at,updated_at,created_at").order("updated_at", { ascending: false }).limit(500),
    ]);
    config = (res[0] as any).data || null;
    users = (res[1] as any).data || [];
    payments = (res[2] as any).data || [];
    appMembers = (res[3] as any).data || [];
  } catch (e) { console.error("[memberships] load error", e); }
  const cfg = {
    price: Number(config?.price ?? 15000),
    currency: config?.currency ?? "ARS",
    billing_cycle_days: Number(config?.billing_cycle_days ?? 30),
    trial_days: Number(config?.trial_days ?? 7),
    allow_one_time_payment: config?.allow_one_time_payment ?? true,
    allow_recurring_subscription: config?.allow_recurring_subscription ?? true,
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Membresias y Pagos</h1>
        <p className="text-sm text-muted">Configuracion global, control de acceso de la app y registro de pagos.</p>
      </div>

      <div className="card p-5">
        <div className="font-medium mb-4">Configurar Precio de Membresia</div>
        <form action={saveMembershipConfigAction} className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 items-end">
          <Field label="Precio mensual (ARS)"><input name="price" type="number" step="0.01" min="0" defaultValue={cfg.price} className="input" /></Field>
          <Field label="Moneda"><input name="currency" defaultValue={cfg.currency} className="input" /></Field>
          <Field label="Ciclo de facturacion (dias)"><input name="billing_cycle_days" type="number" min="1" defaultValue={cfg.billing_cycle_days} className="input" /></Field>
          <Field label="Prueba gratis (dias)"><input name="trial_days" type="number" min="0" defaultValue={cfg.trial_days} className="input" /></Field>
          <label className="flex items-center gap-2 text-sm text-muted pb-2"><input type="checkbox" name="allow_one_time_payment" defaultChecked={cfg.allow_one_time_payment} />Permitir pago unico</label>
          <label className="flex items-center gap-2 text-sm text-muted pb-2"><input type="checkbox" name="allow_recurring_subscription" defaultChecked={cfg.allow_recurring_subscription} />Permitir debito automatico</label>
          <div className="md:col-span-2 xl:col-span-3"><button className="btn-primary">Guardar configuracion</button></div>
        </form>
        <p className="text-xs text-muted mt-3">Valor actual: {formatARS(cfg.price)} {cfg.currency} / {cfg.billing_cycle_days} dias. El checkout y webhook usan este valor/ciclo.</p>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Usuarios de la App (membresia)</div>
        <table className="w-full text-sm min-w-[1100px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Email</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Monto</th><th className="text-left py-2 pr-3">Pago MP</th><th className="text-left py-2 pr-3">Vence</th><th className="text-left py-2">Acciones</th></tr>
          </thead>
          <tbody>
            {(appMembers || []).map((u: any) => {
              const end = u.expires_at ? new Date(u.expires_at).getTime() : null;
              const days = end ? Math.ceil((end - now) / 86400000) : null;
              return (
              <tr key={u.user_id} className="border-b border-white/5 align-top">
                <td className="py-2 pr-3"><div className="font-medium">{u.email || u.user_id.slice(0, 8)}</div><div className="text-[11px] text-muted">{u.user_id.slice(0, 8)}...</div></td>
                <td className="py-2 pr-3"><StatusBadge status={u.status} end={u.expires_at} now={now} /></td>
                <td className="py-2 pr-3 text-muted">{u.amount_paid ? `$${formatARS(Number(u.amount_paid))}` : "-"}</td>
                <td className="py-2 pr-3 text-muted text-xs">{u.mp_payment_id || u.mp_preapproval_id || "-"}</td>
                <td className="py-2 pr-3 text-muted">{fmtDateShort(u.expires_at)}{days !== null ? <span className={days < 0 ? "text-red-300" : "text-amber-300"}> ({days}d)</span> : ""}</td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="active" /><input type="hidden" name="days" value={String(cfg.billing_cycle_days)} /><button className="btn-ghost text-xs">Activar</button></form>
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="free_override" /><input type="hidden" name="days" value="36500" /><button className="btn-ghost text-xs">Free override</button></form>
                    <ResetMembershipDaysButton userId={u.user_id} />
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="pending_payment" /><button className="btn-ghost text-xs">Pendiente</button></form>
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="disabled" /><button className="btn-ghost text-xs text-red-300">Inhabilitar</button></form>
                  </div>
                </td>
              </tr>
            );})}
            {(!appMembers || appMembers.length === 0) && <tr><td colSpan={6} className="py-6 text-muted">Sin usuarios de app todavia. Se crean al registrarse/login.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Control Manual de Acceso por Usuario (panel)</div>
        <table className="w-full text-sm min-w-[980px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Email</th><th className="text-left py-2 pr-3">Rol</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Pago</th><th className="text-left py-2 pr-3">Vence / dias</th><th className="text-left py-2">Acciones</th></tr>
          </thead>
          <tbody>
            {(users || []).map((u: any) => {
              const end = u.subscription_end ? new Date(u.subscription_end).getTime() : null;
              const days = end ? Math.ceil((end - now) / 86400000) : null;
              return (
              <tr key={u.id} className="border-b border-white/5 align-top">
                <td className="py-2 pr-3"><div className="font-medium">{u.email || u.id.slice(0, 8)}</div><div className="text-[11px] text-muted">{u.id.slice(0, 8)}...</div></td>
                <td className="py-2 pr-3">{u.role}</td>
                <td className="py-2 pr-3"><StatusBadge status={u.access_status} end={u.subscription_end} now={now} /></td>
                <td className="py-2 pr-3 text-muted">{u.payment_type}</td>
                <td className="py-2 pr-3 text-muted">{fmtDateShort(u.subscription_end)}{days !== null ? <span className={days < 0 ? "text-red-300" : "text-amber-300"}> ({days}d)</span> : ""}</td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="active_paid" /><input type="hidden" name="extend_days" value="30" /><button className="btn-ghost text-xs">Habilitar membresia</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="free_override" /><input type="hidden" name="payment_type" value="manual" /><button className="btn-ghost text-xs">Uso sin membresia</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="disabled" /><button className="btn-ghost text-xs text-red-300">Inhabilitar app</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="extend_days" value="30" /><button className="btn-ghost text-xs">+30 dias</button></form>
                  </div>
                </td>
              </tr>
            );})}
            {(!users || users.length === 0) && <tr><td colSpan={6} className="py-6 text-muted">Sin usuarios.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Registro de Pagos y Vigencias</div>
        <table className="w-full text-sm min-w-[860px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Usuario</th><th className="text-left py-2 pr-3">Tipo</th><th className="text-left py-2 pr-3">Monto</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Valido hasta</th><th className="text-left py-2">ID MP</th></tr>
          </thead>
          <tbody>
            {(payments || []).map((p: any) => (
              <tr key={p.id} className="border-b border-white/5">
                <td className="py-2 pr-3 text-muted">{fmtDateShort(p.payment_date || p.created_at)}</td>
                <td className="py-2 pr-3">{p.user_email || "-"}</td>
                <td className="py-2 pr-3 text-muted">{p.payment_type}</td>
                <td className="py-2 pr-3">{formatARS(Number(p.amount || 0))} {p.currency || "ARS"}</td>
                <td className="py-2 pr-3"><PayStatus status={p.status} /></td>
                <td className="py-2 pr-3 text-muted">{fmtDateShort(p.valid_until)}</td>
                <td className="py-2 text-muted text-xs">{p.mp_transaction_id}</td>
              </tr>
            ))}
            {(!payments || payments.length === 0) && <tr><td colSpan={7} className="py-6 text-muted">Sin pagos registrados.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><div className="label">{label}</div>{children}</label>;
}

function StatusBadge({ status, end, now }: { status: string; end: string | null; now: number }) {
  const expired = end ? new Date(end).getTime() < now : false;
  const s = status === "trial" && expired ? "expired" : status;
  const cls = s === "active_paid" || s === "active" || s === "free_override" ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10"
    : s === "trial" || s === "pending_payment" ? "border-amber-500/30 text-amber-300 bg-amber-500/10"
    : "border-red-500/30 text-red-300 bg-red-500/10";
  const label = s === "active_paid" || s === "active" ? "Activo" : s === "free_override" ? "Cortesia" : s === "trial" ? "En Prueba" : s === "pending_payment" ? "Pendiente" : s === "disabled" ? "Bloqueado" : "Vencido";
  return <span className={`badge ${cls}`}>{label}</span>;
}

function PayStatus({ status }: { status: string }) {
  const cls = status === "approved" ? "border-emerald-500/30 text-emerald-300" : status === "pending" ? "border-amber-500/30 text-amber-300" : "border-red-500/30 text-red-300";
  return <span className={`badge ${cls}`}>{status}</span>;
}
