"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, AlertTriangle, CalendarClock, CheckCircle2, Clock3, Download, Gift, Laptop,
  MessageCircle, MonitorSmartphone, MousePointerClick, Receipt, Search, Settings2,
  ShieldCheck, Smartphone, SlidersHorizontal, Users, Wallet, X, Zap,
} from "lucide-react";
import {
  extendMembershipDaysAction, freeOverrideAction, recordManualPaymentAction,
  suspendMembershipAction, unlinkAppDeviceAction,
} from "@/lib/v14-actions";
import {
  changeMembershipPlanAction, reactivateMembershipAction, resetMembershipDaysAction,
} from "@/lib/app-membership-admin";

export type MemberHealth = {
  booking: boolean;
  mp: boolean;
  recent: boolean;
  phone: string | null;
  last_activity: string | null;
};
export type MemberRow = {
  user_id: string; email: string; status: string; plan_code: string | null; plan_type: string | null;
  amount_paid: number | null; expires_at: string | null; auto_renews: boolean | null; referral_code: string | null;
  health?: MemberHealth | null;
};
export type DeviceRow = { id: string; user_id: string; device_id: string; device_kind: string; label: string | null; platform: string | null; last_seen_at: string | null };
export type PlanOption = { id: string; code: string; name: string; price: number; currency: string; duration_days: number; max_devices: number };
export type Kpis = {
  revenue: number; active: number; trial: number; pendingExpired: number; mobile: number; pc: number;
  manualRevenue?: number; totalRevenue?: number; dueSoon?: number; inactiveStudios?: number; sponsorClicks?: number;
};
export type ManualPaymentRow = {
  id: string; user_id: string; plan_code: string; days_granted: number; amount_ars: number;
  payment_method: string; notes: string | null; created_at: string;
};
export type AuditRow = {
  id: string; admin_user_id: string; target_user_id: string | null; action_type: string;
  details: Record<string, unknown> | null; created_at: string;
};

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "-";
  try { return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }); }
  catch { return iso; }
}

function statusTag(status: string, isExpired: boolean) {
  const s = status === "trial" && isExpired ? "expired" : status;
  if (s === "active" || s === "active_paid") return { label: "Activo", cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" };
  if (s === "trial") return { label: "Prueba gratis", cls: "border-sky-500/30 bg-sky-500/10 text-sky-300" };
  if (s === "free_override") return { label: "Cortesía", cls: "border-violet-500/30 bg-violet-500/10 text-violet-300" };
  if (s === "pending_payment") return { label: "Pendiente", cls: "border-amber-500/30 bg-amber-500/10 text-amber-300" };
  return { label: s === "disabled" ? "Suspendido" : "Vencido", cls: "border-rose-500/30 bg-rose-500/10 text-rose-300" };
}

function csvCell(v: unknown) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const content = [headers.join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(","))].join("\r\n");
  const blob = new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function whatsappMessage(m: MemberRow, nowIso: string) {
  const name = (m.email || "").split("@")[0] || "Hola";
  const exp = m.expires_at ? fmtDate(m.expires_at) : null;
  if (m.status === "pending_payment" || m.status === "expired" || (m.expires_at && m.expires_at < nowIso)) {
    return `¡Hola ${name}! Tu acceso al estudio está pendiente o vencido${exp ? ` (vencía el ${exp})` : ""}. Si ya hiciste el pago o querés activar tu prueba, avisame y lo resolvemos ahora.`;
  }
  if (m.status === "active" || m.status === "active_paid") {
    return `¡Hola ${name}! Tu membresía está activa${exp ? ` hasta el ${exp}` : ""}. Si necesitás ayuda con tu agenda o el link de turnos, escribime por acá.`;
  }
  return `¡Hola ${name}! Te escribo del estudio para coordinar el acceso y la configuración de tu app.`;
}

export default function CommandCenter({
  members, devices, kpis, nowIso, plans = [], auditLogs = [], manualPayments = [], sponsorClicks = 0,
}: {
  members: MemberRow[]; devices: DeviceRow[]; kpis: Kpis; nowIso: string; plans?: PlanOption[];
  auditLogs?: AuditRow[]; manualPayments?: ManualPaymentRow[]; sponsorClicks?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "trial" | "pending" | "expired" | "free_override" | "risk">("all");
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [drawerUser, setDrawerUser] = useState<MemberRow | null>(null);
  const [payTarget, setPayTarget] = useState<MemberRow | null>(null);
  const [customDays, setCustomDays] = useState("30");
  const [customDate, setCustomDate] = useState("");
  const [changePlan, setChangePlan] = useState("");
  const [changePlanDays, setChangePlanDays] = useState("30");
  const [payDays, setPayDays] = useState("30");
  const [payAmount, setPayAmount] = useState("0");
  const [payMethod, setPayMethod] = useState<"transferencia" | "efectivo" | "cortesia">("transferencia");
  const [payPlan, setPayPlan] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [view, setView] = useState<"members" | "payments" | "audit">("members");

  const defaultPlan = useMemo(() => plans.find((p) => p.code === "estudio") || plans[0] || null, [plans]);
  const planByCode = useMemo(() => new Map(plans.map((p) => [p.code, p])), [plans]);

  const run = (action: () => Promise<void>, okText: string) => {
    setNotice(null);
    startTransition(async () => {
      try { await action(); setNotice({ text: okText, ok: true }); router.refresh(); }
      catch (e: any) { setNotice({ text: e?.message || "No se pudo completar la acción.", ok: false }); }
    });
  };

  const isRisk = useCallback((m: MemberRow) => {
    const h = m.health;
    const expired = Boolean(m.expires_at && m.expires_at < nowIso);
    const dueSoon = Boolean(m.expires_at && m.expires_at >= nowIso && new Date(m.expires_at).getTime() - new Date(nowIso).getTime() <= 3 * 86400000);
    return expired || m.status === "pending_payment" || m.status === "disabled" || dueSoon || (h ? !h.recent || !h.booking || !h.mp : false);
  }, [nowIso]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => {
      const tag = statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso)).label.toLowerCase();
      const byState = filter === "all"
        || (filter === "risk" && isRisk(m))
        || (filter === "active" && (m.status === "active" || m.status === "active_paid"))
        || (filter === "trial" && m.status === "trial")
        || (filter === "pending" && m.status === "pending_payment")
        || (filter === "free_override" && m.status === "free_override")
        || (filter === "expired" && (m.status === "expired" || m.status === "disabled" || (m.expires_at ? m.expires_at < nowIso : false)));
      const byQuery = !q || (m.email || "").toLowerCase().includes(q) || (m.plan_code || "").toLowerCase().includes(q) || (m.referral_code || "").toLowerCase().includes(q) || tag.includes(q);
      return byState && byQuery;
    });
  }, [members, query, filter, nowIso, isRisk]);

  const riskCount = useMemo(() => members.filter(isRisk).length, [members, isRisk]);
  const mpRevenue = kpis.revenue || 0;
  const manualRevenue = kpis.manualRevenue ?? 0;
  const totalRevenue = kpis.totalRevenue ?? mpRevenue + manualRevenue;
  const clicks = kpis.sponsorClicks ?? sponsorClicks;

  const cards = [
    { label: "Ingresos totales", value: `$${Math.round(totalRevenue).toLocaleString("es-AR")}`, icon: <Wallet size={15} />, tone: "text-emerald-300" },
    { label: "MP / Manual", value: `${Math.round(mpRevenue).toLocaleString("es-AR")} / ${Math.round(manualRevenue).toLocaleString("es-AR")}`, icon: <Receipt size={15} />, tone: "text-blue-300" },
    { label: "Activos", value: kpis.active, icon: <Users size={15} />, tone: "text-emerald-300" },
    { label: "En prueba", value: kpis.trial, icon: <Gift size={15} />, tone: "text-sky-300" },
    { label: "Vencen en 3d", value: kpis.dueSoon ?? 0, icon: <Clock3 size={15} />, tone: "text-amber-300" },
    { label: "En riesgo", value: riskCount, icon: <AlertTriangle size={15} />, tone: "text-rose-300" },
    { label: "Inactivos 7d", value: kpis.inactiveStudios ?? 0, icon: <Activity size={15} />, tone: "text-amber-300" },
    { label: "Equipos", value: `${kpis.mobile} cel · ${kpis.pc} PC`, icon: <MonitorSmartphone size={15} />, tone: "text-blue-300" },
    { label: "Clics sponsor", value: clicks, icon: <MousePointerClick size={15} />, tone: "text-violet-300" },
  ];

  const filters = [
    { key: "all", label: "Todos", count: members.length },
    { key: "risk", label: "En riesgo", count: riskCount },
    { key: "active", label: "Activos", count: members.filter((m) => m.status === "active" || m.status === "active_paid").length },
    { key: "pending", label: "Pendientes", count: members.filter((m) => m.status === "pending_payment").length },
    { key: "expired", label: "Vencidos", count: members.filter((m) => m.status === "expired" || m.status === "disabled").length },
    { key: "free_override", label: "Cortesía", count: members.filter((m) => m.status === "free_override").length },
  ] as const;

  const exportMembers = () => downloadCsv("command_center_suscriptores.csv", filtered.map((m) => ({
    usuario: m.email, estado: statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso)).label,
    plan: m.plan_code || m.plan_type || "", vence: fmtDate(m.expires_at),
    link_turnos: m.health?.booking ? "activo" : "sin link",
    mercado_pago: m.health?.mp ? "vinculado" : "sin OAuth",
    actividad_reciente: m.health?.recent ? "si" : "no",
    whatsapp: m.health?.phone || "",
  })));
  const exportPayments = () => downloadCsv("command_center_cobros.csv", manualPayments.map((p) => ({
    fecha: fmtDate(p.created_at), usuario: p.user_id, plan: p.plan_code, dias: p.days_granted,
    monto_ars: p.amount_ars, medio: p.payment_method, notas: p.notes || "",
  })));

  const openDrawer = (m: MemberRow) => {
    setDrawerUser(m);
    const p = planByCode.get(m.plan_code || "") || defaultPlan;
    setCustomDays(String(p?.duration_days || 30));
    setCustomDate("");
    setChangePlan(p?.code || "");
    setChangePlanDays(String(p?.duration_days || 30));
  };

  const openPayment = (m: MemberRow) => {
    const p = planByCode.get(m.plan_code || "") || defaultPlan;
    setPayTarget(m);
    setPayPlan(p?.code || "");
    setPayDays(String(p?.duration_days || 30));
    setPayAmount(String(p?.price || 0));
    setPayMethod("transferencia");
    setPayNotes("");
  };

  const handlePlanSelect = (code: string) => {
    setPayPlan(code);
    const p = planByCode.get(code);
    if (p) { setPayDays(String(p.duration_days)); setPayAmount(String(p.price)); }
  };

  const extend = (m: MemberRow, days: number, planCode?: string) => {
    const f = new FormData();
    f.set("user_id", m.user_id);
    f.set("days", String(days));
    if (planCode) f.set("plan_code", planCode);
    run(() => extendMembershipDaysAction(f), `+${days} días acreditados → activo (${m.email || m.user_id.slice(0, 8)}).`);
  };

  const setCustomExpiry = (m: MemberRow) => {
    if (!customDate) return;
    const f = new FormData();
    f.set("user_id", m.user_id);
    f.set("expires_at", customDate);
    run(() => extendMembershipDaysAction(f), `Vencimiento actualizado al ${fmtDate(customDate)} → activo.`);
  };

  const applyPlanChange = (m: MemberRow) => {
    if (!changePlan) return;
    const f = new FormData();
    f.set("user_id", m.user_id);
    f.set("plan_code", changePlan);
    f.set("days", changePlanDays);
    run(() => changeMembershipPlanAction(f), `Plan actualizado a ${planByCode.get(changePlan)?.name || changePlan} → activo.`);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="card card-hover p-4 flex items-center gap-3">
            <div className="kpi-icon" style={{ background: "var(--accent-soft)" }}><span className={c.tone}>{c.icon}</span></div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-muted truncate">{c.label}</div>
              <div className={`text-lg font-semibold tabular-nums mt-0.5 ${c.tone}`}>{c.value}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap gap-1.5">
            <button className={`tab-pill ${view === "members" ? "tab-pill-active" : ""}`} onClick={() => setView("members")}><Users size={13} className="inline mr-1.5" />Suscriptores</button>
            <button className={`tab-pill ${view === "payments" ? "tab-pill-active" : ""}`} onClick={() => setView("payments")}><Receipt size={13} className="inline mr-1.5" />Cobros manuales <span className="tabular-nums opacity-70">({manualPayments.length})</span></button>
            <button className={`tab-pill ${view === "audit" ? "tab-pill-active" : ""}`} onClick={() => setView("audit")}><ShieldCheck size={13} className="inline mr-1.5" />Auditoría <span className="tabular-nums opacity-70">({auditLogs.length})</span></button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary text-xs py-1.5" onClick={exportMembers}><Download size={13} /> CSV suscriptores</button>
            {view === "payments" ? <button className="btn-secondary text-xs py-1.5" onClick={exportPayments}><Download size={13} /> CSV cobros</button> : null}
          </div>
        </div>

        {notice ? (
          <div className={`mx-5 mt-4 rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${notice.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-rose-500/30 bg-rose-500/10 text-rose-300"}`} role="status">
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} aria-label="Cerrar aviso"><X size={14} /></button>
          </div>
        ) : null}

        {view === "members" ? (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search size={15} className="absolute left-3 top-2.5 text-muted" />
                <input className="input pl-9" placeholder="Buscar email, plan, referral o estado..." value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {filters.map((f) => (
                  <button key={f.key} className={`tab-pill ${filter === f.key ? "tab-pill-active" : ""}`} onClick={() => setFilter(f.key)}>
                    {f.label} <span className="tabular-nums opacity-70">({f.count})</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-auto rounded-xl border" style={{ borderColor: "var(--border)" }}>
              <table className="table-modern min-w-[1080px]">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Salud</th>
                    <th>Estado</th>
                    <th>Plan</th>
                    <th>Vence</th>
                    <th>Equipos</th>
                    <th>WhatsApp</th>
                    <th className="text-right">Gestión</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => {
                    const tag = statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso));
                    const devs = devices.filter((d) => d.user_id === m.user_id);
                    const h = m.health;
                    const phone = h?.phone ? h.phone.replace(/\D/g, "") : "";
                    const waHref = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage(m, nowIso))}` : null;
                    const daysLeft = m.expires_at ? Math.ceil((new Date(m.expires_at).getTime() - new Date(nowIso).getTime()) / 86400000) : null;
                    return (
                      <tr key={m.user_id}>
                        <td>
                          <div className="font-medium">{m.email || m.user_id.slice(0, 8)}</div>
                          <div className="text-[11px] text-muted mono">{m.user_id.slice(0, 8)}{m.referral_code ? ` · ref ${m.referral_code}` : ""}</div>
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5" title="Link turnos / Mercado Pago / Actividad 7d">
                            <Dot ok={h?.booking} label="Link de turnos activo" />
                            <Dot ok={h?.mp} label="Mercado Pago OAuth vinculado" />
                            <Dot ok={h?.recent} label="Actividad en los últimos 7 días" />
                          </div>
                          <div className="text-[10px] text-muted mt-1">{h?.last_activity ? `Activo: ${fmtDate(h.last_activity)}` : "Sin actividad"}</div>
                        </td>
                        <td>
                          <span className={`badge ${tag.cls}`}>{tag.label}</span>
                          {m.auto_renews ? <div className="text-[10px] text-emerald-300 mt-1">débito activo</div> : null}
                        </td>
                        <td className="text-muted">
                          <div className="capitalize">{planByCode.get(m.plan_code || "")?.name || m.plan_code || m.plan_type || "-"}</div>
                          {m.amount_paid ? <div className="text-xs tabular-nums">${Number(m.amount_paid).toLocaleString("es-AR")}</div> : null}
                        </td>
                        <td className="text-muted whitespace-nowrap tabular-nums">
                          {fmtDate(m.expires_at)}
                          {daysLeft !== null ? <div className={`text-[11px] ${daysLeft < 0 ? "text-rose-300" : daysLeft <= 3 ? "text-amber-300" : "text-muted"}`}>{daysLeft >= 0 ? `${daysLeft}d restantes` : `vencido hace ${Math.abs(daysLeft)}d`}</div> : null}
                        </td>
                        <td>
                          <button className="btn-ghost text-xs py-1 px-2 tabular-nums" onClick={() => openDrawer(m)}>
                            <Smartphone size={14} /> {devs.length}
                          </button>
                        </td>
                        <td>
                          {waHref ? <a className="btn-ghost text-xs py-1 px-2 text-emerald-300" href={waHref} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Escribir</a> : <span className="text-[11px] text-muted">Sin teléfono</span>}
                        </td>
                        <td className="text-right">
                          <button className="btn-secondary text-xs py-1.5" disabled={pending} onClick={() => openDrawer(m)}><SlidersHorizontal size={13} /> Gestionar</button>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 ? <tr><td colSpan={8} className="py-10 text-center text-muted">Sin usuarios para este filtro.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {view === "payments" ? (
          <div className="p-5 overflow-auto">
            <table className="table-modern min-w-[760px]">
              <thead>
                <tr><th>Fecha</th><th>Usuario</th><th>Plan</th><th>Días</th><th>Monto ARS</th><th>Medio</th><th>Notas</th></tr>
              </thead>
              <tbody>
                {manualPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="text-muted whitespace-nowrap">{fmtDate(p.created_at)}</td>
                    <td className="mono text-xs">{p.user_id.slice(0, 8)}</td>
                    <td className="text-muted capitalize">{planByCode.get(p.plan_code)?.name || p.plan_code}</td>
                    <td className="text-muted tabular-nums">{p.days_granted}</td>
                    <td className="text-emerald-300 tabular-nums">${Number(p.amount_ars).toLocaleString("es-AR")}</td>
                    <td className="text-muted capitalize">{p.payment_method}</td>
                    <td className="text-muted">{p.notes || "-"}</td>
                  </tr>
                ))}
                {manualPayments.length === 0 ? <tr><td colSpan={7} className="py-10 text-center text-muted">Sin cobros manuales registrados.</td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}

        {view === "audit" ? (
          <div className="p-5 overflow-auto">
            <table className="table-modern min-w-[720px]">
              <thead>
                <tr><th>Fecha</th><th>Acción</th><th>Administrador</th><th>Destino</th><th>Detalles</th></tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="text-muted whitespace-nowrap">{fmtDate(l.created_at)}</td>
                    <td><span className="badge border-accent/30 text-accent">{l.action_type}</span></td>
                    <td className="text-muted mono text-xs">{l.admin_user_id.slice(0, 8)}</td>
                    <td className="text-muted mono text-xs">{l.target_user_id ? l.target_user_id.slice(0, 8) : "-"}</td>
                    <td className="text-muted text-xs break-all">{l.details ? JSON.stringify(l.details) : "-"}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 ? <tr><td colSpan={5} className="py-10 text-center text-muted">Sin eventos de auditoría.</td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {drawerUser ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setDrawerUser(null)} />
          <aside className="relative w-full sm:w-[440px] h-full border-l p-5 sm:p-6 overflow-auto shadow-2xl animate-[modalIn_180ms_ease-out]" style={{ background: "var(--card)", borderColor: "var(--border)" }}>
            <div className="flex items-start justify-between gap-3 pb-4 border-b" style={{ borderColor: "var(--border)" }}>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">Gestión de membresía</div>
                <h3 className="font-semibold text-lg truncate mt-0.5">{drawerUser.email || drawerUser.user_id.slice(0, 8)}</h3>
                <div className="text-[11px] text-muted mono">{drawerUser.user_id}</div>
              </div>
              <button className="btn-ghost p-1.5" onClick={() => setDrawerUser(null)} aria-label="Cerrar"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-2 gap-3 py-4">
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--card2)" }}>
                <div className="text-[10px] uppercase tracking-wider text-muted">Estado</div>
                <div className="mt-1"><span className={`badge ${statusTag(drawerUser.status, Boolean(drawerUser.expires_at && drawerUser.expires_at < nowIso)).cls}`}>{statusTag(drawerUser.status, Boolean(drawerUser.expires_at && drawerUser.expires_at < nowIso)).label}</span></div>
              </div>
              <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)", background: "var(--card2)" }}>
                <div className="text-[10px] uppercase tracking-wider text-muted">Vencimiento</div>
                <div className="text-sm font-semibold tabular-nums mt-1">{fmtDate(drawerUser.expires_at)}</div>
              </div>
            </div>

            <div className="space-y-5">
              <section className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Zap size={14} /> Extender días (activa acceso)</div>
                <div className="flex flex-wrap gap-2">
                  {[7, 15, 30].map((d) => (
                    <button key={d} className="btn-secondary text-xs py-1.5" disabled={pending} onClick={() => extend(drawerUser, d)}>+{d} días</button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input className="input tabular-nums" type="number" min="1" max="3650" value={customDays} onChange={(e) => setCustomDays(e.target.value)} aria-label="Días personalizados" />
                  <button className="btn-primary text-xs shrink-0" disabled={pending || !Number(customDays)} onClick={() => extend(drawerUser, Number(customDays))}>+X días</button>
                </div>
                <div className="flex gap-2">
                  <input className="input text-xs" type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)} aria-label="Fecha límite personalizada" />
                  <button className="btn-secondary text-xs shrink-0" disabled={pending || !customDate} onClick={() => setCustomExpiry(drawerUser)}><CalendarClock size={13} /> Fijar vence</button>
                </div>
              </section>

              <section className="space-y-2.5 pt-4 border-t" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Settings2 size={14} /> Plan y reactivación</div>
                <select className="input" value={changePlan} onChange={(e) => {
                  setChangePlan(e.target.value);
                  const p = planByCode.get(e.target.value);
                  if (p) setChangePlanDays(String(p.duration_days));
                }}>
                  {plans.map((p) => <option key={p.id} value={p.code}>{p.name} · ${Number(p.price).toLocaleString("es-AR")} / {p.duration_days}d</option>)}
                </select>
                <div className="flex gap-2">
                  <input className="input tabular-nums" type="number" min="1" value={changePlanDays} onChange={(e) => setChangePlanDays(e.target.value)} aria-label="Días al cambiar plan" />
                  <button className="btn-secondary text-xs shrink-0" disabled={pending || !changePlan || !Number(changePlanDays)} onClick={() => applyPlanChange(drawerUser)}>Cambiar plan</button>
                </div>
                <button className="btn-secondary text-xs w-full" disabled={pending} onClick={() => {
                  const f = new FormData(); f.set("user_id", drawerUser.user_id);
                  run(() => reactivateMembershipAction(f), "Membresía reactivada con plan vigente.");
                }}>Reactivar con vigencia actual o plan SSOT</button>
              </section>

              <section className="space-y-2.5 pt-4 border-t" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted"><Receipt size={14} /> Cobro y estados</div>
                <button className="btn-primary text-xs w-full" disabled={pending} onClick={() => openPayment(drawerUser)}>Registrar cobro manual</button>
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-secondary text-xs text-violet-300" disabled={pending} onClick={() => {
                    const f = new FormData(); f.set("user_id", drawerUser.user_id);
                    run(() => freeOverrideAction(f), "Cortesía activada.");
                  }}><Gift size={13} /> Cortesía</button>
                  <button className="btn-secondary text-xs text-amber-300" disabled={pending} onClick={() => {
                    const f = new FormData(); f.set("user_id", drawerUser.user_id);
                    run(() => resetMembershipDaysAction(f), "Días reiniciados — bloqueado hasta nuevo pago.");
                  }}>Reiniciar días</button>
                  <button className="btn-danger text-xs col-span-2" disabled={pending} onClick={() => {
                    const f = new FormData(); f.set("user_id", drawerUser.user_id);
                    run(() => suspendMembershipAction(f), "Acceso suspendido.");
                  }}>Suspender acceso</button>
                </div>
              </section>

              <section className="space-y-2.5 pt-4 border-t" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-muted">
                  <span className="flex items-center gap-2"><Smartphone size={14} /> Equipos vinculados</span>
                  <span className="tabular-nums">{devices.filter((d) => d.user_id === drawerUser.user_id).length}</span>
                </div>
                {devices.filter((d) => d.user_id === drawerUser.user_id).map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs" style={{ borderColor: "var(--border)", background: "var(--card2)" }}>
                    <div className="flex items-center gap-2 truncate">
                      {d.device_kind === "pc" ? <Laptop size={14} /> : <Smartphone size={14} />}
                      <span className="truncate">{d.label || d.platform || d.device_id.slice(0, 12)}</span>
                    </div>
                    <button className="text-rose-300 hover:underline shrink-0" disabled={pending} onClick={() => {
                      const f = new FormData(); f.set("id", d.id);
                      run(() => unlinkAppDeviceAction(f), "Dispositivo desvinculado.");
                    }}>Quitar</button>
                  </div>
                ))}
                {devices.filter((d) => d.user_id === drawerUser.user_id).length === 0 ? <div className="text-xs text-muted">Sin dispositivos vinculados.</div> : null}
              </section>
            </div>
          </aside>
        </div>
      ) : null}

      {payTarget ? (
        <div className="modal-backdrop">
          <div className="modal-panel space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">Registrar cobro manual</div>
                <h3 className="font-semibold text-lg">{payTarget.email || payTarget.user_id.slice(0, 8)}</h3>
              </div>
              <button className="btn-ghost p-1.5" onClick={() => setPayTarget(null)} aria-label="Cerrar"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><div className="label">Días a acreditar</div><input className="input tabular-nums" type="number" min="1" max="3650" value={payDays} onChange={(e) => setPayDays(e.target.value)} /></label>
              <label className="block"><div className="label">Monto (ARS)</div><input className="input tabular-nums" type="number" min="0" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><div className="label">Medio de pago</div><select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="cortesia">Cortesía</option></select></label>
              <label className="block"><div className="label">Plan (SSOT)</div><select className="input" value={payPlan} onChange={(e) => handlePlanSelect(e.target.value)}>{plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}</select></label>
            </div>
            <label className="block"><div className="label">Notas (opcional)</div><input className="input" placeholder="Referencia, comprobante, observación..." value={payNotes} onChange={(e) => setPayNotes(e.target.value)} /></label>
            <div className="flex gap-2 justify-end pt-2">
              <button className="btn-ghost" onClick={() => setPayTarget(null)}>Cancelar</button>
              <button className="btn-primary" disabled={pending} onClick={() => {
                const f = new FormData();
                f.set("user_id", payTarget.user_id);
                f.set("plan_code", payPlan);
                f.set("days", payDays);
                f.set("amount_ars", payMethod === "cortesia" ? "0" : payAmount);
                f.set("payment_method", payMethod);
                f.set("notes", payNotes);
                run(async () => { await recordManualPaymentAction(f); setPayTarget(null); }, "Cobro registrado y días acreditados → activo.");
              }}>{pending ? "Guardando..." : "Confirmar cobro"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Dot({ ok, label }: { ok?: boolean; label: string }) {
  return <span title={label} className={`inline-flex h-4 w-4 items-center justify-center rounded-full ${ok ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>{ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}</span>;
}
