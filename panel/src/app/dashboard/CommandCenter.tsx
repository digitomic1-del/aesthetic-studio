"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Laptop, Search, Smartphone, Users, Wallet, Gift, Clock3, MonitorSmartphone, X } from "lucide-react";
import { extendMembershipDaysAction, freeOverrideAction, resetMembershipDaysAction, suspendMembershipAction, unlinkAppDeviceAction } from "@/lib/v14-actions";

export type MemberRow = {
  user_id: string; email: string; status: string; plan_code: string | null; plan_type: string | null;
  amount_paid: number | null; expires_at: string | null; auto_renews: boolean | null; referral_code: string | null;
};
export type DeviceRow = { id: string; user_id: string; device_id: string; device_kind: string; label: string | null; platform: string | null; last_seen_at: string | null };
export type Kpis = { revenue: number; active: number; trial: number; pendingExpired: number; mobile: number; pc: number };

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

export default function CommandCenter({ members, devices, kpis, nowIso }: { members: MemberRow[]; devices: DeviceRow[]; kpis: Kpis; nowIso: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "trial" | "pending" | "expired" | "free_override">("all");
  const [openDevices, setOpenDevices] = useState<string | null>(null);
  const [customDays, setCustomDays] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  const run = (action: () => Promise<void>, okText: string) => {
    setNotice("");
    startTransition(async () => {
      try { await action(); setNotice(okText); router.refresh(); }
      catch (e: any) { setNotice(e?.message || "No se pudo completar la acción."); }
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => {
      const tag = statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso)).label.toLowerCase();
      const byState = filter === "all"
        || (filter === "active" && (m.status === "active" || m.status === "active_paid"))
        || (filter === "trial" && m.status === "trial")
        || (filter === "pending" && m.status === "pending_payment")
        || (filter === "free_override" && m.status === "free_override")
        || (filter === "expired" && (m.status === "expired" || m.status === "disabled" || (m.expires_at ? m.expires_at < nowIso : false)));
      const byQuery = !q || (m.email || "").toLowerCase().includes(q) || (m.plan_code || "").toLowerCase().includes(q) || (m.referral_code || "").toLowerCase().includes(q) || tag.includes(q);
      return byState && byQuery;
    });
  }, [members, query, filter, nowIso]);

  const cards = [
    { label: "Ingresos MP", value: `$${Math.round(kpis.revenue).toLocaleString("es-AR")}`, icon: <Wallet size={16} />, tone: "text-emerald-300" },
    { label: "Activos", value: kpis.active, icon: <Users size={16} />, tone: "text-emerald-300" },
    { label: "En prueba gratis", value: kpis.trial, icon: <Gift size={16} />, tone: "text-sky-300" },
    { label: "Pendientes / Vencidos", value: kpis.pendingExpired, icon: <Clock3 size={16} />, tone: "text-amber-300" },
    { label: "Dispositivos", value: `${kpis.mobile} cel · ${kpis.pc} PC`, icon: <MonitorSmartphone size={16} />, tone: "text-accent" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="card p-4">
            <div className="flex items-center gap-2 text-xs text-muted">{c.icon}{c.label}</div>
            <div className={`text-xl font-semibold mt-2 ${c.tone}`}>{c.value}</div>
          </div>
        ))}
      </div>

      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Usuarios y membresías</h2>
            <p className="text-xs text-muted">Gestión rápida de vigencias, cortesía, suspensión y dispositivos.</p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-2.5 text-muted" />
              <input className="input pl-8 w-56" placeholder="Buscar email, plan, referral..." value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value as any)}>
              <option value="all">Todos</option>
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
          <table className="w-full text-sm min-w-[1080px]">
            <thead className="text-xs text-muted border-b">
              <tr>
                <th className="text-left py-2 pr-3">Usuario</th>
                <th className="text-left py-2 pr-3">Estado</th>
                <th className="text-left py-2 pr-3">Plan / Modalidad</th>
                <th className="text-left py-2 pr-3">Vence</th>
                <th className="text-left py-2 pr-3">Dispositivos</th>
                <th className="text-left py-2">Acciones rápidas</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => {
                const tag = statusTag(m.status, Boolean(m.expires_at && m.expires_at < nowIso));
                const devs = devices.filter((d) => d.user_id === m.user_id);
                const days = customDays[m.user_id] || "";
                return (
                  <tr key={m.user_id} className="border-b border-white/5 align-top hover:bg-white/[0.02]">
                    <td className="py-3 pr-3">
                      <div className="font-medium">{m.email || m.user_id.slice(0, 8)}</div>
                      <div className="text-[11px] text-muted">{m.user_id.slice(0, 8)}{m.referral_code ? ` · ref ${m.referral_code}` : ""}</div>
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
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1.5 items-center">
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
                        }}>Free Override</button>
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
              {filtered.length === 0 ? <tr><td colSpan={6} className="py-8 text-center text-muted">Sin usuarios para este filtro.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
