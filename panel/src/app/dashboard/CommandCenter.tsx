"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Laptop, Search, Smartphone, Users, Wallet, Gift, Clock3, MonitorSmartphone, X, MessageCircle, Download, ShieldCheck, MousePointerClick, Receipt, AlertTriangle, CheckCircle2 } from "lucide-react";
import { extendMembershipDaysAction, freeOverrideAction, recordManualPaymentAction, suspendMembershipAction, unlinkAppDeviceAction } from "@/lib/v14-actions";
import { resetMembershipDaysAction } from "@/lib/app-membership-admin";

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
  return { label: s === "disabled" ? "Suspendido" : "Vencido", cls: "border-red-500/30 bg-red-500/10 text-red-300" };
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

export default function CommandCenter({ members, devices, kpis, nowIso, auditLogs = [], manualPayments = [], sponsorClicks = 0 }: {
  members: MemberRow[]; devices: DeviceRow[]; kpis: Kpis; nowIso: string;
  auditLogs?: AuditRow[]; manualPayments?: ManualPaymentRow[]; sponsorClicks?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "trial" | "pending" | "expired" | "free_override" | "risk">("all");
  const [openDevices, setOpenDevices] = useState<string | null>(null);
  const [customDays, setCustomDays] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [payTarget, setPayTarget] = useState<MemberRow | null>(null);
  const [payDays, setPayDays] = useState("30");
  const [payAmount, setPayAmount] = useState(String(kpis.totalRevenue ? Math.round(kpis.totalRevenue / Math.max(1, kpis.active)) : 16000));
  const [payMethod, setPayMethod] = useState<"transferencia" | "efectivo" | "cortesia">("transferencia");
  const [payPlan, setPayPlan] = useState("estudio");
  const [payNotes, setPayNotes] = useState("");
  const [view, setView] = useState<"members" | "payments" | "audit">("members");

  const run = (action: () => Promise<void>, okText: string) => {
    setNotice("");
    startTransition(async () => {
      try { await action(); setNotice(okText); router.refresh(); }
      catch (e: any) { setNotice(e?.message || "No se pudo completar la acción."); }
    });
  };

  const isRisk = (m: MemberRow) => {
    const h = m.health;
    const expired = Boolean(m.expires_at && m.expires_at < nowIso);
    const dueSoon = Boolean(m.expires_at && m.expires_at >= nowIso && new Date(m.expires_at).getTime() - new Date(nowIso).getTime() <= 3 * 86400000);
    return expired || m.status === "pending_payment" || m.status === "disabled" || dueSoon || (h ? !h.recent || !h.booking || !h.mp : false);
  };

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
  }, [members, query, filter, nowIso]);

  const riskCount = useMemo(() => members.filter(isRisk).length, [members, nowIso]);
  const mpRevenue = kpis.revenue || 0;
  const manualRevenue = kpis.manualRevenue ?? 0;
  const totalRevenue = kpis.totalRevenue ?? mpRevenue + manualRevenue;
  const clicks = kpis.sponsorClicks ?? sponsorClicks;

  const cards = [
    { label: "Ingresos totales", value: `$${Math.round(totalRevenue).toLocaleString("es-AR")}`, icon: <Wallet size={16} />, tone: "text-emerald-300" },
    { label: "MP / Manual", value: `${Math.round(mpRevenue).toLocaleString("es-AR")} / ${Math.round(manualRevenue).toLocaleString("es-AR")}`, icon: <Receipt size={16} />, tone: "text-accent" },
    { label: "Activos", value: kpis.active, icon: <Users size={16} />, tone: "text-emerald-300" },
    { label: "En prueba gratis", value: kpis.trial, icon: <Gift size={16} />, tone: "text-sky-300" },
    { label: "Por vencer (3d)", value: kpis.dueSoon ?? 0, icon: <Clock3 size={16} />, tone: "text-amber-300" },
    { label: "En riesgo", value: riskCount, icon: <AlertTriangle size={16} />, tone: "text-rose-300" },
    { label: "Estudios inactivos (7d)", value: kpis.inactiveStudios ?? 0, icon: <AlertTriangle size={16} />, tone: "text-amber-300" },
    { label: "Dispositivos", value: `${kpis.mobile} cel · ${kpis.pc} PC`, icon: <MonitorSmartphone size={16} />, tone: "text-accent" },
    { label: "Clics sponsor", value: clicks, icon: <MousePointerClick size={16} />, tone: "text-violet-300" },
  ];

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

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="card p-4">
            <div className="flex items-center gap-2 text-xs text-muted">{c.icon}{c.label}</div>
            <div className={`text-xl font-semibold mt-2 ${c.tone}`}>{c.value}</div>
          </div>
        ))}
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button className={`btn-ghost text-xs ${view === "members" ? "text-accent" : ""}`} onClick={() => setView("members")}><Users size={13} /> Suscriptores</button>
            <button className={`btn-ghost text-xs ${view === "payments" ? "text-accent" : ""}`} onClick={() => setView("payments")}><Receipt size={13} /> Cobros manuales ({manualPayments.length})</button>
            <button className={`btn-ghost text-xs ${view === "audit" ? "text-accent" : ""}`} onClick={() => setView("audit")}><ShieldCheck size={13} /> Auditoría ({auditLogs.length})</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost text-xs" onClick={exportMembers}><Download size={13} /> Exportar CSV</button>
            {view === "payments" ? <button className="btn-ghost text-xs" onClick={exportPayments}><Download size={13} /> CSV cobros</button> : null}
          </div>
        </div>

        {view === "members" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Usuarios y membresías</h2>
                <p className="text-xs text-muted">Semáforo de salud: link de turnos, Mercado Pago y actividad de los últimos 7 días.</p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-2.5 text-muted" />
                  <input className="input pl-8 w-56" placeholder="Buscar email, plan, referral..." value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value as any)}>
                  <option value="all">Todos</option>
                  <option value="risk">En riesgo / Inactivos ({riskCount})</option>
                  <option value="active">Activos</option>
                  <option value="trial">Prueba gratis</option>
                  <option value="pending">Pendientes</option>
                  <option value="expired">Vencidos / Suspendidos</option>
                  <option value="free_override">Cortesía</option>
                </select>
              </div>
            </div>

            {notice ? <div className="rounded-xl border border-accent/30 bg-accent/10 p-3 text-xs text-accent" role="status">{notice}</div> : null}

            <div className="overflow-auto">
              <table className="w-full text-sm min-w-[1320px]">
                <thead className="text-xs text-muted border-b">
                  <tr>
                    <th className="text-left py-2 pr-3">Usuario</th>
                    <th className="text-left py-2 pr-3">Salud</th>
                    <th className="text-left py-2 pr-3">Estado</th>
                    <th className="text-left py-2 pr-3">Plan / Modalidad</th>
                    <th className="text-left py-2 pr-3">Vence</th>
                    <th className="text-left py-2 pr-3">Dispositivos</th>
                    <th className="text-left py-2 pr-3">WhatsApp</th>
                    <th className="text-left py-2">Acciones rápidas</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((m) => {
                    const tag = statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso));
                    const devs = devices.filter((d) => d.user_id === m.user_id);
                    const days = customDays[m.user_id] || "";
                    const h = m.health;
                    const phone = h?.phone ? h.phone.replace(/\D/g, "") : "";
                    const waHref = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage(m, nowIso))}` : null;
                    return (
                      <tr key={m.user_id} className="border-b border-white/5 align-top hover:bg-white/[0.02]">
                        <td className="py-3 pr-3">
                          <div className="font-medium">{m.email || m.user_id.slice(0, 8)}</div>
                          <div className="text-[11px] text-muted">{m.user_id.slice(0, 8)}{m.referral_code ? ` · ref ${m.referral_code}` : ""}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-1.5" title="Link turnos / Mercado Pago / Actividad 7d">
                            <Dot ok={h?.booking} label="Link de turnos activo" />
                            <Dot ok={h?.mp} label="Mercado Pago OAuth vinculado" />
                            <Dot ok={h?.recent} label="Actividad en los últimos 7 días" />
                          </div>
                          <div className="text-[10px] text-muted mt-1">{h?.last_activity ? `Activo: ${fmtDate(h.last_activity)}` : "Sin actividad registrada"}</div>
                        </td>
                        <td className="py-3 pr-3"><span className={`badge ${tag.cls}`}>{tag.label}</span>{m.auto_renews ? <div className="text-[10px] text-emerald-300 mt-1">débito activo</div> : null}</td>
                        <td className="py-3 pr-3 text-muted">{(m.plan_code || m.plan_type || "-").toString()}{m.amount_paid ? <div className="text-xs">${Number(m.amount_paid).toLocaleString("es-AR")}</div> : null}</td>
                        <td className="py-3 pr-3 text-muted">{fmtDate(m.expires_at)}</td>
                        <td className="py-3 pr-3 relative">
                          <button className="btn-ghost text-xs py-1" onClick={() => setOpenDevices(openDevices === m.user_id ? null : m.user_id)}>
                            <Smartphone size={13} /> {devs.length}
                          </button>
                          {openDevices === m.user_id ? (
                            <div className="absolute left-0 top-full mt-1 z-30 w-72 rounded-xl border border-white/15 bg-[#131c2b] p-3 shadow-2xl space-y-2">
                              <div className="flex items-center justify-between text-xs text-muted"><span>Equipos vinculados</span><button onClick={() => setOpenDevices(null)} aria-label="Cerrar"><X size={13} /></button></div>
                              {devs.map((d) => (
                                <div key={d.id} className="flex items-center justify-between gap-2 text-xs border-t border-white/5 pt-2">
                                  <div className="flex items-center gap-1.5 truncate">{d.device_kind === "pc" ? <Laptop size={13} /> : <Smartphone size={13} />}<span className="truncate">{d.label || d.platform || d.device_id.slice(0, 10)}</span></div>
                                  <button className="text-red-300 hover:underline" disabled={pending} onClick={() => {
                                    const f = new FormData(); f.set("id", d.id);
                                    run(() => unlinkAppDeviceAction(f), "Dispositivo desvinculado.");
                                  }}>Quitar</button>
                                </div>
                              ))}
                              {devs.length === 0 ? <div className="text-xs text-muted">Sin dispositivos.</div> : null}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3">
                          {waHref ? <a className="btn-ghost text-xs py-1 text-emerald-300" href={waHref} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Escribir</a> : <span className="text-[11px] text-muted">Sin teléfono</span>}
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-1.5 items-center">
                            <button className="btn-primary text-xs py-1 px-2" disabled={pending} onClick={() => { setPayTarget(m); setPayNotes(""); }}><Receipt size={12} /> Cobro</button>
                            {[7, 15, 30].map((d) => (
                              <button key={d} className="btn-ghost text-xs py-1 px-2" disabled={pending} onClick={() => {
                                const f = new FormData(); f.set("user_id", m.user_id); f.set("days", String(d));
                                run(() => extendMembershipDaysAction(f), `+${d} días aplicados a ${m.email || m.user_id.slice(0, 8)}.`);
                              }}>+{d}d</button>
                            ))}
                            <input className="input w-14 text-xs py-1 px-2" type="number" min="1" placeholder="días" value={days} onChange={(e) => setCustomDays((p) => ({ ...p, [m.user_id]: e.target.value }))} />
                            <button className="btn-ghost text-xs py-1 px-2" disabled={pending || !Number(days)} onClick={() => {
                              const f = new FormData(); f.set("user_id", m.user_id); f.set("days", days);
                              run(() => extendMembershipDaysAction(f), `+${days} días aplicados.`);
                            }}>+X días</button>
                            <button className="btn-ghost text-xs py-1 px-2 text-violet-300" disabled={pending} onClick={() => {
                              const f = new FormData(); f.set("user_id", m.user_id);
                              run(() => freeOverrideAction(f), "Free override activado.");
                            }}>Cortesía</button>
                            <button className="btn-ghost text-xs py-1 px-2 text-amber-300" disabled={pending} onClick={() => {
                              const f = new FormData(); f.set("user_id", m.user_id);
                              run(() => resetMembershipDaysAction(f), "Días reiniciados — usuario bloqueado hasta nuevo pago.");
                            }}>{pending ? "Reiniciando..." : "Reiniciar días"}</button>
                            <button className="btn-danger text-xs py-1 px-2" disabled={pending} onClick={() => {
                              const f = new FormData(); f.set("user_id", m.user_id);
                              run(() => suspendMembershipAction(f), "Acceso suspendido.");
                            }}>Suspender</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 ? <tr><td colSpan={8} className="py-8 text-center text-muted">Sin usuarios para este filtro.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        {view === "payments" ? (
          <div className="overflow-auto">
            <table className="w-full text-sm min-w-[780px]">
              <thead className="text-xs text-muted border-b">
                <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Usuario</th><th className="text-left py-2 pr-3">Plan</th><th className="text-left py-2 pr-3">Días</th><th className="text-left py-2 pr-3">Monto ARS</th><th className="text-left py-2 pr-3">Medio</th><th className="text-left py-2">Notas</th></tr>
              </thead>
              <tbody>
                {manualPayments.map((p) => (
                  <tr key={p.id} className="border-b border-white/5">
                    <td className="py-2 pr-3 text-muted">{fmtDate(p.created_at)}</td>
                    <td className="py-2 pr-3">{p.user_id.slice(0, 8)}</td>
                    <td className="py-2 pr-3 text-muted">{p.plan_code}</td>
                    <td className="py-2 pr-3 text-muted">{p.days_granted}</td>
                    <td className="py-2 pr-3 text-emerald-300">${Number(p.amount_ars).toLocaleString("es-AR")}</td>
                    <td className="py-2 pr-3 text-muted">{p.payment_method}</td>
                    <td className="py-2 text-muted">{p.notes || "-"}</td>
                  </tr>
                ))}
                {manualPayments.length === 0 ? <tr><td colSpan={7} className="py-8 text-center text-muted">Sin cobros manuales registrados.</td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}

        {view === "audit" ? (
          <div className="overflow-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead className="text-xs text-muted border-b">
                <tr><th className="text-left py-2 pr-3">Fecha</th><th className="text-left py-2 pr-3">Acción</th><th className="text-left py-2 pr-3">Administrador</th><th className="text-left py-2 pr-3">Destino</th><th className="text-left py-2">Detalles</th></tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id} className="border-b border-white/5">
                    <td className="py-2 pr-3 text-muted">{fmtDate(l.created_at)}</td>
                    <td className="py-2 pr-3"><span className="badge border-accent/30 text-accent">{l.action_type}</span></td>
                    <td className="py-2 pr-3 text-muted">{l.admin_user_id.slice(0, 8)}</td>
                    <td className="py-2 pr-3 text-muted">{l.target_user_id ? l.target_user_id.slice(0, 8) : "-"}</td>
                    <td className="py-2 text-muted text-xs break-all">{l.details ? JSON.stringify(l.details) : "-"}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 ? <tr><td colSpan={5} className="py-8 text-center text-muted">Sin eventos de auditoría.</td></tr> : null}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {payTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="card p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Registrar cobro manual</h3>
              <button aria-label="Cerrar" onClick={() => setPayTarget(null)}><X size={16} /></button>
            </div>
            <p className="text-xs text-muted">{payTarget.email || payTarget.user_id.slice(0, 8)}</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><div className="label">Días a sumar</div><input className="input" type="number" min="1" max="3650" value={payDays} onChange={(e) => setPayDays(e.target.value)} /></label>
              <label className="block"><div className="label">Monto (ARS)</div><input className="input" type="number" min="0" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><div className="label">Medio de pago</div><select className="input" value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="cortesia">Cortesía</option></select></label>
              <label className="block"><div className="label">Plan</div><select className="input" value={payPlan} onChange={(e) => setPayPlan(e.target.value)}><option value="inicial">Inicial</option><option value="estudio">Estudio</option><option value="clinica">Clínica</option><option value="manual">Manual</option></select></label>
            </div>
            <label className="block"><div className="label">Notas (opcional)</div><input className="input" placeholder="Referencia, comprobante, observación..." value={payNotes} onChange={(e) => setPayNotes(e.target.value)} /></label>
            <div className="flex gap-2 justify-end">
              <button className="btn-ghost" onClick={() => setPayTarget(null)}>Cancelar</button>
              <button className="btn-primary" disabled={pending} onClick={() => {
                const f = new FormData();
                f.set("user_id", payTarget.user_id);
                f.set("plan_code", payPlan);
                f.set("days", payDays);
                f.set("amount_ars", payMethod === "cortesia" ? "0" : payAmount);
                f.set("payment_method", payMethod);
                f.set("notes", payNotes);
                run(async () => { await recordManualPaymentAction(f); setPayTarget(null); }, "Cobro registrado y días acreditados.");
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

