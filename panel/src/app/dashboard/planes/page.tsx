import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile, formatARS } from "@/lib/auth-profile";
import { deleteAppPlanAction, saveAppPlanAction, saveTrialConfigAction } from "@/lib/v14-actions";

export const dynamic = "force-dynamic";

export default async function PlanesPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (!profile || profile.role !== "developer") redirect("/dashboard/billing");
  const admin = createAdminClient();
  let plans: any[] = [];
  let apps: any = null;
  let cfg: any = null;
  try {
    const res = await Promise.all([
      admin.from("app_plans").select("*").order("sort_order", { ascending: true }),
      admin.from("apps").select("free_trial_enabled,free_trial_days").order("created_at", { ascending: true }).limit(1).maybeSingle(),
      admin.from("panel_membership_config").select("trial_days").eq("id", 1).maybeSingle(),
    ]);
    plans = (res[0] as any).data || [];
    apps = (res[1] as any).data || null;
    cfg = (res[2] as any).data || null;
  } catch (e) { console.error("[planes] load error", e); }
  const trialEnabled = Boolean((apps as any)?.free_trial_enabled);
  const trialDays = Number((apps as any)?.free_trial_days ?? (cfg as any)?.trial_days ?? 0);

  return (
    <div className="p-6 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-widest text-accent font-semibold">Catálogo comercial</div>
        <h1 className="text-2xl font-semibold mt-1">Planes & Prueba Gratis</h1>
        <p className="text-sm text-muted">Definí la prueba global y los planes visibles en la app y la página de descarga.</p>
      </div>

      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">Prueba gratis global</h2>
        <form action={saveTrialConfigAction} className="flex flex-wrap items-end gap-5">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="free_trial_enabled" defaultChecked={trialEnabled} className="h-4 w-4 accent-blue-500" />
            Activar prueba gratis para cuentas nuevas
          </label>
          <label className="block">
            <div className="label">Días de prueba</div>
            <input className="input w-32" type="number" min="0" max="365" name="free_trial_days" defaultValue={trialDays} />
          </label>
          <button className="btn-primary">Guardar prueba</button>
        </form>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">Planes activos ({(plans || []).length})</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {(plans || []).map((plan: any) => (
            <form key={plan.id} action={saveAppPlanAction} className="rounded-xl border border-white/10 p-4 space-y-3 bg-white/[0.02]">
              <input type="hidden" name="id" value={plan.id} />
              <div className="flex items-center justify-between gap-2">
                <span className="badge border-accent/30 bg-accent/10 text-accent">{plan.code}</span>
                <label className="text-xs text-muted flex items-center gap-1"><input type="checkbox" name="is_active" defaultChecked={plan.is_active !== false} /> Activo</label>
              </div>
              <label className="block"><div className="label">Nombre</div><input className="input" name="name" defaultValue={plan.name} required /></label>
              <label className="block"><div className="label">Código</div><input className="input" name="code" defaultValue={plan.code} required /></label>
              <label className="block"><div className="label">Precio (ARS)</div><input className="input" type="number" min="0" step="0.01" name="price" defaultValue={Number(plan.price || 0)} /></label>
              <label className="block"><div className="label">Máximo de dispositivos</div><input className="input" type="number" min="1" name="max_devices" defaultValue={Number(plan.max_devices || 1)} /></label>
              <label className="block"><div className="label">Orden</div><input className="input" type="number" name="sort_order" defaultValue={Number(plan.sort_order || 0)} /></label>
              <label className="block"><div className="label">Duración (días)</div><input className="input" type="number" min="1" max="3650" name="duration_days" defaultValue={Number((plan as any).duration_days || 30)} /></label>
              <label className="block"><div className="label">Período de facturación</div>
                <select className="input" name="billing_period" defaultValue={(plan as any).billing_period || "monthly"}>
                  <option value="one_time">Pago único</option>
                  <option value="daily">Diario</option>
                  <option value="weekly">Semanal</option>
                  <option value="monthly">Mensual</option>
                  <option value="quarterly">Trimestral</option>
                  <option value="semiannual">Semestral</option>
                  <option value="annual">Anual</option>
                  <option value="lifetime">De por vida</option>
                </select>
              </label>
              <label className="block"><div className="label">Etiqueta / badge</div><input className="input" name="badge" defaultValue={(plan as any).badge || ""} placeholder="Más elegido" /></label>
              <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="is_featured" defaultChecked={!!(plan as any).is_featured} /> Plan destacado</label>
              <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="online_booking_enabled" defaultChecked={!!plan.online_booking_enabled} /> Incluye agenda online</label>
              <label className="block"><div className="label">Beneficios (uno por línea)</div><textarea className="input text-xs min-h-[70px]" name="features" defaultValue={Array.isArray(plan.features) ? plan.features.join("\n") : ""} /></label>
              <div className="text-xs text-muted">{formatARS(Number(plan.price || 0))} ARS / {(plan as any).billing_period || "monthly"}</div>
              <button className="btn-primary w-full justify-center">Guardar plan</button>
              <button formAction={deleteAppPlanAction} className="btn-danger w-full justify-center text-xs">Eliminar plan</button>
            </form>
          ))}
        </div>

        <form action={saveAppPlanAction} className="rounded-xl border border-dashed border-white/20 p-4 space-y-3">
          <div className="font-medium text-sm">Nuevo plan</div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block"><div className="label">Código</div><input className="input" name="code" placeholder="premium" required /></label>
            <label className="block"><div className="label">Nombre</div><input className="input" name="name" placeholder="Premium" required /></label>
            <label className="block"><div className="label">Precio (ARS)</div><input className="input" type="number" min="0" name="price" defaultValue={30000} /></label>
            <label className="block"><div className="label">Dispositivos</div><input className="input" type="number" min="1" name="max_devices" defaultValue={2} /></label>
            <label className="block"><div className="label">Orden</div><input className="input" type="number" name="sort_order" defaultValue={40} /></label>
            <label className="block"><div className="label">Duración (días)</div><input className="input" type="number" min="1" max="3650" name="duration_days" defaultValue={30} /></label>
            <label className="block"><div className="label">Período</div>
              <select className="input" name="billing_period" defaultValue="monthly">
                <option value="one_time">Pago único</option>
                <option value="daily">Diario</option>
                <option value="weekly">Semanal</option>
                <option value="monthly">Mensual</option>
                <option value="quarterly">Trimestral</option>
                <option value="semiannual">Semestral</option>
                <option value="annual">Anual</option>
                <option value="lifetime">De por vida</option>
              </select>
            </label>
            <label className="block"><div className="label">Badge</div><input className="input" name="badge" placeholder="Más elegido" /></label>
            <label className="flex items-end gap-2 text-xs text-muted pb-2"><input type="checkbox" name="is_active" defaultChecked /> Activo <input type="checkbox" name="is_featured" /> Destacado <input type="checkbox" name="online_booking_enabled" defaultChecked /> Agenda online</label>
          </div>
          <button className="btn-primary">Crear plan</button>
        </form>
      </section>
    </div>
  );
}
