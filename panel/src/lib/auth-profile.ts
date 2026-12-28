import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type Role = "developer" | "user";
export type AccessStatus = "trial" | "active_paid" | "free_override" | "disabled" | "pending_payment" | "expired";
export type PaymentType = "none" | "one_time" | "recurring" | "manual";

export type Profile = {
  id: string; email: string; full_name: string; role: Role; access_status: AccessStatus;
  payment_type: PaymentType; subscription_start: string | null; subscription_end: string | null;
  mp_payment_id: string | null; mp_preapproval_id: string | null; created_at: string;
};

export type MembershipConfig = {
  currency: string; billing_cycle_days: number; trial_days: number;
  allow_one_time_payment: boolean; allow_recurring_subscription: boolean;
};

export async function getMembershipConfig(): Promise<MembershipConfig> {
  const admin = createAdminClient();
  const { data } = await admin.from("panel_membership_config").select("*").eq("id", 1).maybeSingle();
  return {
    currency: data?.currency || "ARS",
    billing_cycle_days: Number(data?.billing_cycle_days ?? 30),
    trial_days: Number(data?.trial_days ?? 0),
    allow_one_time_payment: data?.allow_one_time_payment ?? true,
    allow_recurring_subscription: data?.allow_recurring_subscription ?? true,
  };
}

export async function getMyProfile(): Promise<{ user: any; profile: Profile | null }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null };
  const admin = createAdminClient();
  const { data } = await admin.from("panel_profiles").select("*").eq("id", user.id).maybeSingle();
  let profile = (data as Profile | null) ?? null;

  if (!profile) {
    // Bootstrap if SQL trigger wasn't installed yet.
    const cfg = await getMembershipConfig();
    const { count } = await admin.from("panel_profiles").select("id", { count: "exact", head: true }).eq("role", "developer");
    const isFirst = (count || 0) === 0;
    const now = new Date();
    const trialDays = Math.max(0, Number(cfg.trial_days ?? 0));
    const end = isFirst ? null : (trialDays > 0 ? new Date(now.getTime() + trialDays * 86400000).toISOString() : now.toISOString());
    const ins = {
      id: user.id,
      email: user.email || "",
      role: isFirst ? "developer" : "user",
      access_status: isFirst ? "free_override" : (trialDays > 0 ? "trial" : "disabled"),
      payment_type: isFirst ? "manual" : "none",
      subscription_start: now.toISOString(),
      subscription_end: end,
    };
    const { data: created } = await admin.from("panel_profiles").upsert(ins, { onConflict: "id" }).select("*").single();
    profile = (created as Profile) ?? null;
  }
  return { user, profile };
}

export type AccessState = {
  profile: Profile | null;
  config: MembershipConfig | null;
  ok: boolean;
  reason: "ok" | "trial" | "expired" | "disabled" | "no_profile";
  daysLeft: number;
  hoursLeft: number;
};

export function computeAccess(profile: Profile | null, cfg: MembershipConfig | null): AccessState {
  if (!profile) return { profile, config: cfg, ok: false, reason: "no_profile", daysLeft: 0, hoursLeft: 0 };
  const now = Date.now();
  const end = profile.subscription_end ? new Date(profile.subscription_end).getTime() : null;
  const msLeft = end ? end - now : Infinity;
  const hoursLeft = Math.max(0, Math.ceil(msLeft / 3600000));
  const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
  if (profile.role === "developer" || profile.access_status === "free_override") {
    return { profile, config: cfg, ok: true, reason: "ok", daysLeft, hoursLeft };
  }
  if (profile.access_status === "disabled") {
    return { profile, config: cfg, ok: false, reason: "disabled", daysLeft, hoursLeft };
  }
  if (profile.access_status === "pending_payment" || profile.access_status === "expired") {
    return { profile, config: cfg, ok: false, reason: "expired", daysLeft: 0, hoursLeft: 0 };
  }
  if (profile.access_status === "active_paid") {
    if (!end || msLeft > 0) return { profile, config: cfg, ok: true, reason: "ok", daysLeft, hoursLeft };
    return { profile, config: cfg, ok: false, reason: "expired", daysLeft: 0, hoursLeft: 0 };
  }
  // trial
  if (end && msLeft > 0) return { profile, config: cfg, ok: true, reason: "trial", daysLeft, hoursLeft };
  return { profile, config: cfg, ok: false, reason: "expired", daysLeft: 0, hoursLeft: 0 };
}

export async function getAccessState(): Promise<AccessState> {
  const [{ profile }, cfg] = await Promise.all([getMyProfile(), getMembershipConfig()]);
  return computeAccess(profile, cfg);
}

export async function requireDeveloper() {
  const state = await getAccessState();
  if (!state.profile) throw new Error("No autenticado");
  if (state.profile.role !== "developer") throw new Error("Solo desarrollador");
  return state;
}

export async function getPreviewMode(): Promise<"developer" | "user"> {
  const c = await cookies();
  return c.get("acc_preview_mode")?.value === "user" ? "user" : "developer";
}

export async function setPreviewMode(mode: "developer" | "user") {
  const c = await cookies();
  c.set("acc_preview_mode", mode, { path: "/", httpOnly: false, sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
}

export function formatARS(n: number) {
  return n.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function fmtDateShort(iso: string | null | undefined) {
  if (!iso) return "-";
  try { return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }); } catch { return iso; }
}
