import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile } from "@/lib/auth-profile";
import SponsorEditor from "./SponsorEditor";
import SponsorClicksCard from "./SponsorClicksCard";

export const dynamic = "force-dynamic";

export default async function MonetizationPage() {
  const { user, profile } = await getMyProfile();
  if (!user) redirect("/login");
  if (!profile || profile.role !== "developer") redirect("/dashboard/billing");
  const admin = createAdminClient();
  let apps: any = null;
  try {
    const res = await admin.from("apps").select("*").order("created_at", { ascending: true }).limit(1).maybeSingle();
    apps = (res as any)?.data || null;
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
      <SponsorClicksCard clicks={Number(a.sponsor_clicks || 0)} />
      <div className="card p-6">
        <SponsorEditor initial={initial} />
      </div>
    </div>
  );
}
