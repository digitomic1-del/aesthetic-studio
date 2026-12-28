import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper, formatARS, fmtDateShort } from "@/lib/auth-profile";
import { saveMembershipConfigAction, updateUserAccessAction } from "@/lib/membership-actions";
import { setAppMembershipStatusAction } from "@/lib/app-membership-admin";
import ResetMembershipDaysButton from "./ResetMembershipDaysButton";
import CommandCenter from "../CommandCenter";

export default async function MembershipsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = (await searchParams) || {};
  const q = String(sp.q || "").trim().toLowerCase();
  const typeFilter = String(sp.type || "").trim();
  const sourceFilter = String(sp.source || "").trim();
  await requireDeveloper();
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const admin = createAdminClient();
  let config: any = null;
  let users: any[] = [];
  let payments: any[] = [];
  let appMembers: any[] = [];
  let ccDevices: any[] = [];
  let ccProfiles: any[] = [];
  let ccBooking: any[] = [];
  let ccRequests: any[] = [];
  let ccCatalog: any[] = [];
  let ccAudit: any[] = [];
  let ccManualPayments: any[] = [];
  let ccApp: any = null;
  let membershipEventsRes: any = { data: [], error: null };
  try {
    const pick = (r: PromiseSettledResult<any>, fallback: any) => r.status === "fulfilled" ? ((r.value as any)?.data ?? fallback) : fallback;
    const res = await Promise.allSettled([
      admin.from("panel_membership_config").select("*").eq("id", 1).maybeSingle(),
      admin.from("panel_profiles").select("id,email,role,access_status,payment_type,subscription_end,created_at").order("created_at", { ascending: false }).limit(200),
      admin.from("panel_payment_logs").select("*").order("created_at", { ascending: false }).limit(100),
      admin.from("app_memberships").select("id,user_id,email,status,plan_type,amount_paid,currency,mp_payment_id,mp_preapproval_id,paid_at,expires_at,updated_at,created_at,plan_code,plan_name,billing_type").order("updated_at", { ascending: false }).limit(500),
      admin.from("app_devices").select("id,user_id,device_id,device_kind,label,platform,last_seen_at").order("last_seen_at", { ascending: false }).limit(500),
      admin.from("profiles").select("id,slug,phone,created_at").limit(500),
      admin.from("booking_settings").select("owner,public_slug,mp_access_token,mp_user_id,updated_at").limit(500),
      admin.from("appointment_requests").select("owner,created_at").order("created_at", { ascending: false }).limit(500),
      admin.from("catalog_items").select("owner,created_at").order("created_at", { ascending: false }).limit(500),
      admin.from("admin_audit_logs").select("*").order("created_at", { ascending: false }).limit(100),
      admin.from("manual_subscription_payments").select("*").order("created_at", { ascending: false }).limit(200),
      admin.from("apps").select("id,sponsor_clicks").order("created_at", { ascending: true }).limit(1).maybeSingle(),
      admin.from("app_membership_events").select("*").order("created_at", { ascending: false }).limit(200),
    ]);
    config = pick(res[0], null);
    users = pick(res[1], []);
    payments = pick(res[2], []);
    appMembers = pick(res[3], []);
    ccDevices = pick(res[4], []);
    ccProfiles = pick(res[5], []);
    ccBooking = pick(res[6], []);
    ccRequests = pick(res[7], []);
    ccCatalog = pick(res[8], []);
    ccAudit = pick(res[9], []);
    ccManualPayments = pick(res[10], []);
    ccApp = pick(res[11], null);
    const r12 = res[12];
    membershipEventsRes = r12.status === "fulfilled" ? (r12.value as any) : { data: [], error: (r12 as any).reason };
  } catch (e) { console.error("[memberships] load error", e); }
  const cfg = {
    currency: config?.currency ?? "ARS",
    billing_cycle_days: Number(config?.billing_cycle_days ?? 30),
    trial_days: Number(config?.trial_days ?? 0),
    allow_one_time_payment: config?.allow_one_time_payment ?? true,
    allow_recurring_subscription: config?.allow_recurring_subscription ?? true,
  };

  const sevenDaysAgo = now - 7 * 86400000;
  const profileById = new Map<string, any>(ccProfiles.map((p: any) => [p.id, p]));
  const bookingByOwner = new Map<string, any>(ccBooking.map((b: any) => [b.owner, b]));
  const lastActivity = new Map<string, number>();
  const trackActivity = (owner: string, iso: string | null) => {
    if (!owner || !iso) return;
    const t = new Date(iso).getTime();
    if (Number.isFinite(t) && t > (lastActivity.get(owner) ?? 0)) lastActivity.set(owner, t);
  };
  for (const r of ccRequests) trackActivity(r.owner, r.created_at);
  for (const c of ccCatalog) trackActivity(c.owner, c.created_at);
  for (const b of ccBooking) trackActivity(b.owner, b.updated_at);
  for (const d of ccDevices) trackActivity(d.user_id, d.last_seen_at);
  for (const p of ccProfiles) trackActivity(p.id, p.created_at);

  const membershipEventsAll = ((membershipEventsRes?.data || []) as any[]).filter((e: any) => {
    if (typeFilter && String(e.event_type || "") !== typeFilter) return false;
    if (sourceFilter && String(e.source || "") !== sourceFilter) return false;
    if (q) {
      const hay = [e.email, e.user_id, e.event_type, e.plan_code, e.plan_name, e.note, e.status, e.source].map((x: any) => String(x || "").toLowerCase()).join(" ");
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const membershipEvents = membershipEventsAll.slice(0, 100);
  const eventTypes = Array.from(new Set(((membershipEventsRes?.data || []) as any[]).map((e: any) => String(e.event_type || "")).filter(Boolean))).sort();

  const ccMembers = appMembers.map((m: any) => {
    const prof = profileById.get(m.user_id);
    const bs = bookingByOwner.get(m.user_id);
    const act = lastActivity.get(m.user_id) ?? 0;
    return {
      user_id: m.user_id,
      email: m.email || "",
      status: m.status,
      plan_code: (m as any).plan_code || m.plan_type || null,
      plan_type: m.plan_type,
      amount_paid: m.amount_paid ? Number(m.amount_paid) : null,
      expires_at: m.expires_at,
      auto_renews: Boolean((m as any).auto_renews),
      referral_code: (m as any).referral_code || null,
      health: {
        booking: Boolean(prof?.slug || bs?.public_slug),
        mp: Boolean(bs?.mp_access_token || bs?.mp_user_id),
        recent: act >= sevenDaysAgo,
        phone: prof?.phone || null,
        last_activity: act ? new Date(act).toISOString() : null,
      },
    };
  });
  const ccKpis = {
    revenue: appMembers.filter((m: any) => ["active", "free_override"].includes(m.status) && Number(m.amount_paid || 0) > 0)
      .reduce((a: number, m: any) => a + Number(m.amount_paid || 0), 0),
    manualRevenue: ccManualPayments.reduce((a: number, p: any) => a + Number(p.amount_ars || 0), 0),
    totalRevenue: appMembers.filter((m: any) => ["active", "free_override"].includes(m.status) && Number(m.amount_paid || 0) > 0)
      .reduce((a: number, m: any) => a + Number(m.amount_paid || 0), 0)
      + ccManualPayments.reduce((a: number, p: any) => a + Number(p.amount_ars || 0), 0),
    active: appMembers.filter((m: any) => ["active", "free_override"].includes(m.status) && (!m.expires_at || new Date(m.expires_at).getTime() > now)).length,
    trial: appMembers.filter((m: any) => (m.status === "trial" || m.status === "pending_payment") && (m as any).trial_ends_at && new Date((m as any).trial_ends_at).getTime() > now).length,
    pendingExpired: appMembers.filter((m: any) => m.status === "pending_payment" || m.status === "expired" || m.status === "disabled" || (m.expires_at && new Date(m.expires_at).getTime() < now)).length,
    dueSoon: appMembers.filter((m: any) => m.expires_at && new Date(m.expires_at).getTime() > now && new Date(m.expires_at).getTime() <= now + 3 * 86400000).length,
    inactiveStudios: ccProfiles.filter((p: any) => new Date(p.created_at).getTime() < sevenDaysAgo && (lastActivity.get(p.id) ?? 0) < sevenDaysAgo).length,
    mobile: ccDevices.filter((d: any) => d.device_kind !== "pc").length,
    pc: ccDevices.filter((d: any) => d.device_kind === "pc").length,
    sponsorClicks: Number(ccApp?.sponsor_clicks || 0),
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Membresías y Pagos</h1>
        <p className="text-sm text-muted">Configuración global, control de acceso de la app y registro de pagos.</p>
      </div>

      <CommandCenter
        members={ccMembers}
        devices={ccDevices}
        kpis={ccKpis}
        nowIso={new Date(now).toISOString()}
        auditLogs={ccAudit}
        manualPayments={ccManualPayments}
        sponsorClicks={Number(ccApp?.sponsor_clicks || 0)}
      />

            <div className="card p-5">
        <div className="font-medium mb-4">Configuración global de membresía</div>
        <form action={saveMembershipConfigAction} className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 items-end">
          <Field label="Moneda base"><input name="currency" defaultValue={cfg.currency} className="input" /></Field>
          <Field label="Ciclo de facturación (días)"><input name="billing_cycle_days" type="number" min="1" defaultValue={cfg.billing_cycle_days} className="input" /></Field>
          <Field label="Prueba gratis (días)"><input name="trial_days" type="number" min="0" defaultValue={cfg.trial_days} className="input" /></Field>
          <label className="flex items-center gap-2 text-sm text-muted pb-2"><input type="checkbox" name="allow_one_time_payment" defaultChecked={cfg.allow_one_time_payment} />Permitir pago único</label>
          <label className="flex items-center gap-2 text-sm text-muted pb-2"><input type="checkbox" name="allow_recurring_subscription" defaultChecked={cfg.allow_recurring_subscription} />Permitir débito automático</label>
          <div className="md:col-span-2 xl:col-span-3"><button className="btn-primary">Guardar configuración</button></div>
        </form>
        <p className="text-xs text-muted mt-3">Los precios y duración se definen por plan en <a className="text-accent hover:underline" href="/dashboard/planes">Planes</a> (fuente única). Aquí solo se controla la configuración global y la prueba gratis.</p>
      </div>
<div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Usuarios de la App (membresía)</div>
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
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="active" /><input type="hidden" name="days" value={String(cfg.billing_cycle_days)} /><button className="btn-ghost text-xs">Activar (0 días)</button></form>
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="free_override" /><input type="hidden" name="days" value="36500" /><button className="btn-ghost text-xs">Free override</button></form>
                    <ResetMembershipDaysButton userId={u.user_id} />
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="pending_payment" /><button className="btn-ghost text-xs">Pendiente</button></form>
                    <form action={setAppMembershipStatusAction}><input type="hidden" name="user_id" value={u.user_id} /><input type="hidden" name="status" value="disabled" /><button className="btn-ghost text-xs text-red-300">Inhabilitar</button></form>
                  </div>
                </td>
              </tr>
            );})}
            {(!appMembers || appMembers.length === 0) && <tr><td colSpan={6} className="py-6 text-muted">Sin usuarios de la app todavía. Se crean al registrarse o iniciar sesión.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Control Manual de Acceso por Usuario (panel)</div>
        <table className="w-full text-sm min-w-[980px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Email</th><th className="text-left py-2 pr-3">Rol</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Pago</th><th className="text-left py-2 pr-3">Vence / días</th><th className="text-left py-2">Acciones</th></tr>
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
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="active_paid" /><input type="hidden" name="extend_days" value="30" /><button className="btn-ghost text-xs">Activar 0 días (pagar)</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="free_override" /><input type="hidden" name="payment_type" value="manual" /><button className="btn-ghost text-xs">Uso sin membresía</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="access_status" value="disabled" /><button className="btn-ghost text-xs text-red-300">Inhabilitar app</button></form>
                    <form action={updateUserAccessAction}><input type="hidden" name="user_id" value={u.id} /><input type="hidden" name="extend_days" value="30" /><button className="btn-ghost text-xs">+30 días</button></form>
                  </div>
                </td>
              </tr>
            );})}
            {(!users || users.length === 0) && <tr><td colSpan={6} className="py-6 text-muted">Sin usuarios.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between mb-4">
          <div>
            <div className="font-medium">Historial de Actividad de Membresías</div>
            <div className="text-xs text-muted mt-1">Altas, trial, activaciones/reset admin, pagos MP y cambios de plan.</div>
          </div>
          <form className="flex flex-wrap gap-2 text-xs">
            <input name="q" defaultValue={q} placeholder="Buscar email / user / nota" className="input !py-2 !text-xs min-w-[220px]" />
            <select name="type" defaultValue={typeFilter} className="input !py-2 !text-xs">
              <option value="">Todos los eventos</option>
              {eventTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select name="source" defaultValue={sourceFilter} className="input !py-2 !text-xs">
              <option value="">Todas las fuentes</option>
              <option value="mp_webhook">mp_webhook</option>
              <option value="app_access">app_access</option>
              <option value="admin">admin</option>
              <option value="app_checkout">app_checkout</option>
              <option value="system">system</option>
            </select>
            <button className="btn-secondary !py-2 !text-xs" type="submit">Filtrar</button>
            <a className="btn-secondary !py-2 !text-xs" href="/dashboard/memberships">Limpiar</a>
          </form>
        </div>
        <table className="w-full text-sm min-w-[1180px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Evento</th><th className="text-left py-2 pr-3">Email</th><th className="text-left py-2 pr-3">Plan</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Monto</th><th className="text-left py-2 pr-3">Fuente</th><th className="text-left py-2">Detalle</th></tr>
          </thead>
          <tbody>
            {membershipEvents.map((e: any) => (
              <tr key={e.id} className="border-b border-white/5">
                <td className="py-2 pr-3 text-muted whitespace-nowrap">{fmtDateShort(e.created_at)}</td>
                <td className="py-2 pr-3"><span className="badge">{e.event_type}</span></td>
                <td className="py-2 pr-3"><div>{e.email || "-"}</div><div className="text-[11px] text-muted">{e.user_id || ""}</div></td>
                <td className="py-2 pr-3 text-muted">{e.plan_name || e.plan_code || "-"}{e.billing_type ? <div className="text-[11px] text-muted">{e.billing_type}</div> : null}</td>
                <td className="py-2 pr-3 text-muted">{e.status || "-"}</td>
                <td className="py-2 pr-3 text-muted">{e.amount != null ? `${formatARS(Number(e.amount))} ${e.currency || "ARS"}` : "-"}</td>
                <td className="py-2 pr-3 text-muted">{e.source || "-"}</td>
                <td className="py-2 text-muted max-w-[360px]"><div className="truncate" title={e.note || ""}>{e.note || "-"}</div>{e.actor_email ? <div className="text-[11px] text-muted">por {e.actor_email}</div> : null}</td>
              </tr>
            ))}
            {!membershipEvents.length && <tr><td colSpan={8} className="py-6 text-muted">Sin eventos {membershipEventsRes?.error ? "(tabla app_membership_events no disponible o sin migrar)" : "para los filtros seleccionados"}.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card p-5 overflow-auto">
        <div className="font-medium mb-4">Registro de Pagos y Vigencias</div>
        <table className="w-full text-sm min-w-[860px]">
          <thead className="text-xs text-muted border-b">
            <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Usuario</th><th className="text-left py-2 pr-3">Tipo</th><th className="text-left py-2 pr-3">Monto</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2 pr-3">Válido hasta</th><th className="text-left py-2">ID MP</th></tr>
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
  const label = s === "active_paid" || s === "active" ? "Activo" : s === "free_override" ? "Cortesía" : s === "trial" ? "En Prueba" : s === "pending_payment" ? "Pendiente" : s === "disabled" ? "Bloqueado" : "Vencido";
  return <span className={`badge ${cls}`}>{label}</span>;
}

function PayStatus({ status }: { status: string }) {
  const cls = status === "approved" ? "border-emerald-500/30 text-emerald-300" : status === "pending" ? "border-amber-500/30 text-amber-300" : "border-red-500/30 text-red-300";
  return <span className={`badge ${cls}`}>{status}</span>;
}


