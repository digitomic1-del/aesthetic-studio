import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile } from "@/lib/auth-profile";
import { saveTrialConfigAction } from "@/lib/v14-actions";
import PlansManager from "./PlansManager";

export const dynamic = "force-dynamic";

export default async function PlanesPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (!profile || profile.role !== "developer") redirect("/dashboard/billing");
  const admin = createAdminClient();
  let plans: any[] = [];
  let apps: any = null;
  let cfg: any = null;
  let summaries: Record<string, any> = {};
  try {
    const res = await Promise.all([
      admin.from("app_plans").select("*").order("sort_order", { ascending: true }),
      admin.from("apps").select("free_trial_enabled,free_trial_days").order("created_at", { ascending: true }).limit(1).maybeSingle(),
      admin.from("panel_membership_config").select("trial_days").eq("id", 1).maybeSingle(),
    ]);
    plans = (res[0] as any).data || [];
    apps = (res[1] as any).data || null;
    cfg = (res[2] as any).data || null;

    if (plans.length) {
      const results = await Promise.all(
        plans.map((p: any) => admin.rpc("plan_linked_summary", { p_plan_id: p.id, p_plan_code: p.code }))
      );
      const nextSummaries: Record<string, any> = {};
      results.forEach((r: any, idx: number) => {
        if (r && !r.error && r.data) {
          nextSummaries[String(plans[idx].id)] = r.data;
        } else if (r?.error) {
          console.warn("[planes] plan_linked_summary error for", plans[idx]?.code, r.error.message);
        }
      });
      summaries = nextSummaries;
    }
  } catch (e) {
    console.error("[planes] load error", e);
  }
  const trialEnabled = Boolean((apps as any)?.free_trial_enabled);
  const trialDays = Number((apps as any)?.free_trial_days ?? (cfg as any)?.trial_days ?? 0);

  return (
    <div className="p-6 space-y-6">
      <div>
        <div className="text-xs uppercase tracking-widest text-accent font-semibold">Catálogo comercial</div>
        <h1 className="text-2xl font-semibold mt-1">Planes, Módulos & Prueba Gratis</h1>
        <p className="text-sm text-muted">Fuente única de verdad (SSOT) en app_plans: switches de módulos, límites, precios, borrado seguro y archivo.</p>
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

      <PlansManager plans={plans} summaries={summaries} />
    </div>
  );
}
