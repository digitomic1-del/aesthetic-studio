import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile } from "@/lib/auth-profile";
import { getPrimaryApp } from "@/lib/primary-app";
import SponsorEditor from "./SponsorEditor";
import SponsorClicksCard from "./SponsorClicksCard";
import Fase1Console from "./Fase1Console";
import { expireAbandonedCheckoutsAction, saveAppCouponAction, toggleAppCouponAction } from "@/lib/coupon-actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MonetizationPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (!profile || profile.role !== "developer") redirect("/dashboard/billing");
  const admin = createAdminClient();
  let apps: any = null;
  let health: any = null;
  let stats: any = null;
  let coupons: any[] = [];
  let failures: any[] = [];
  try {
    const [primary, h, s, c, f] = await Promise.all([
      getPrimaryApp(admin),
      admin.rpc("get_fase1_health"),
      admin.rpc("get_fase1_commercial_stats"),
      admin.from("app_coupons").select("*").order("created_at", { ascending: false }).limit(100),
      admin.from("mp_webhook_failures").select("*").order("created_at", { ascending: false }).limit(100),
    ]);
    apps = primary;
    health = (h as any).data || null;
    stats = (s as any).data || null;
    coupons = (c as any).data || [];
    failures = (f as any).data || [];
  } catch (e) { console.error("[monetization] load error", e); }
  const a: any = apps || {};
  const initial = {
    sponsor_enabled: Boolean(a.sponsor_enabled),
    sponsor_show_in_app: Boolean(a.sponsor_show_in_app),
    sponsor_show_in_booking: Boolean(a.sponsor_show_in_booking),
    sponsor_title: String(a.sponsor_title || ""),
    sponsor_rubro: String(a.sponsor_rubro || ""),
    sponsor_cta_type: String(a.sponsor_cta_type || "catalogo"),
    sponsor_cta_text: String(a.sponsor_cta_text || ""),
    sponsor_url: String(a.sponsor_url || ""),
    referral_enabled: a.referral_enabled !== false,
    referral_reward_type: ((Number(a.referral_reward_percent || 0) > 0 && Number(a.referral_reward_days || 0) === 0) ? "percent" : "days") as "percent" | "days",
    referral_reward_value: String(Number(a.referral_reward_percent || 0) > 0 && Number(a.referral_reward_days || 0) === 0 ? Number(a.referral_reward_percent || 0) : Number(a.referral_reward_days || 0)),
    booking_fee_enabled: Boolean(a.booking_fee_enabled),
    booking_fee_percent: String(Number(a.booking_fee_percent || 0)),
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-widest text-accent font-semibold">Ingresos adicionales</div>
        <h1 className="text-2xl font-semibold mt-1">Monetización · Sponsors & Referidos</h1>
        <p className="text-sm text-muted">Espacio patrocinado exclusivo, recompensas por referidos y comisión opcional por seña.</p>
      </div>
      <section className="card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-semibold">Salud FASE 1 y métricas comerciales</h2>
            <p className="text-xs text-muted">Idempotencia MP, cupones, carritos abandonados, dispositivos y límites de acceso.</p>
          </div>
          {health ? <span className={`badge ${health.status === "healthy" ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : health.status === "kill_switch" ? "border-red-500/30 text-red-300 bg-red-500/10" : "border-amber-500/30 text-amber-300 bg-amber-500/10"}`}>{health.status}</span> : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Checkouts iniciados</div><div className="text-lg font-semibold">{Number(stats?.checkouts_initiated || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Carritos abandonados</div><div className="text-lg font-semibold">{Number(stats?.checkouts_abandoned || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Ingresos aprobados (ARS)</div><div className="text-lg font-semibold">{Number(stats?.revenue_approved || 0).toLocaleString("es-AR")}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Cupones usados</div><div className="text-lg font-semibold">{Number(stats?.coupons_uses || 0)} / {Number(stats?.coupons_count || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Webhooks procesados</div><div className="text-lg font-semibold">{Number(stats?.webhook_events_processed || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Duplicados bloqueados</div><div className="text-lg font-semibold">{Number(stats?.webhook_duplicates_blocked || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Webhooks con error</div><div className="text-lg font-semibold">{Number(stats?.webhook_failures_open || 0)}</div></div>
          <div className="rounded-xl border border-white/10 p-3"><div className="text-xs text-muted">Rate-limit 24h</div><div className="text-lg font-semibold">{Number(stats?.rate_limited_requests_24h || 0)}</div></div>
        </div>
        <form action={expireAbandonedCheckoutsAction}>
          <button className="btn-primary text-xs">Expirar carritos abandonados</button>
        </form>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">Cupones de descuento ({(coupons || []).length})</h2>
        <div className="overflow-auto">
          <table className="w-full text-sm min-w-[800px]">
            <thead className="text-xs text-muted border-b">
              <tr><th className="text-left py-2 pr-3">Código</th><th className="text-left py-2 pr-3">Tipo</th><th className="text-left py-2 pr-3">Valor</th><th className="text-left py-2 pr-3">Usos</th><th className="text-left py-2 pr-3">Plan</th><th className="text-left py-2 pr-3">Estado</th><th className="text-left py-2">Acción</th></tr>
            </thead>
            <tbody>
              {(coupons || []).map((cp: any) => (
                <tr key={cp.id} className="border-b border-white/5">
                  <td className="py-2 pr-3 font-mono">{cp.code}</td>
                  <td className="py-2 pr-3">{cp.discount_type}</td>
                  <td className="py-2 pr-3">{cp.discount_value}</td>
                  <td className="py-2 pr-3">{Number(cp.used_count || 0)}{cp.max_uses ? ` / ${cp.max_uses}` : ""}</td>
                  <td className="py-2 pr-3 text-muted">{cp.plan_code || "Todos"}</td>
                  <td className="py-2 pr-3"><span className={`badge ${cp.is_active ? "border-emerald-500/30 text-emerald-300" : "border-white/10 text-muted"}`}>{cp.is_active ? "Activo" : "Inactivo"}</span></td>
                  <td className="py-2">
                    <form action={toggleAppCouponAction}>
                      <input type="hidden" name="id" value={cp.id} />
                      <input type="hidden" name="is_active" value={cp.is_active ? "false" : "true"} />
                      <button className="btn-primary text-xs">{cp.is_active ? "Desactivar" : "Activar"}</button>
                    </form>
                  </td>
                </tr>
              ))}
              {(!coupons || coupons.length === 0) && <tr><td colSpan={7} className="py-6 text-muted">Sin cupones creados.</td></tr>}
            </tbody>
          </table>
        </div>
        <form action={saveAppCouponAction} className="grid gap-3 md:grid-cols-4 items-end">
          <label className="block"><div className="label">Código</div><input className="input" name="code" placeholder="BIENVENIDO10" required /></label>
          <label className="block"><div className="label">Tipo</div>
            <select className="input" name="discount_type">
              <option value="percent">Porcentaje (%)</option>
              <option value="fixed">Monto fijo (ARS)</option>
              <option value="bonus_days">Días extra</option>
            </select>
          </label>
          <label className="block"><div className="label">Valor</div><input className="input" type="number" min="1" name="discount_value" defaultValue={10} required /></label>
          <label className="block"><div className="label">Máx. usos (0 = ilimitado)</div><input className="input" type="number" min="0" name="max_uses" defaultValue={0} /></label>
          <label className="block"><div className="label">Plan (opcional)</div><input className="input" name="plan_code" placeholder="Todos" /></label>
          <label className="block"><div className="label">Vence (opcional)</div><input className="input" type="date" name="valid_until" /></label>
          <label className="flex items-center gap-2 text-xs text-muted pb-2"><input type="checkbox" name="is_active" defaultChecked /> Activo</label>
          <button className="btn-primary">Crear cupón</button>
        </form>
      </section>

      <Fase1Console failures={failures || []} />
      <SponsorClicksCard clicks={Number(a.sponsor_clicks || 0)} />
      <div className="card p-6">
        <SponsorEditor initial={initial} />
      </div>
    </div>
  );
}
