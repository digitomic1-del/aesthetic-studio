import { } from "@/lib/supabase/admin";

export type Fase2Capabilities = {
  max_staff: number;
  max_branches: number;
  max_services: number;
  max_monthly_jobs: number;
  advanced_reports: boolean;
  ad_free: boolean;
  online_booking: boolean;
  staff_roles_enabled: boolean;
  technical_sheets_enabled: boolean;
  digital_consents_enabled: boolean;
  gift_cards_enabled: boolean;
  session_packages_enabled: boolean;
  stock_alerts_enabled: boolean;
  ai_assistant_enabled: boolean;
  referrals_enabled: boolean;
  staff_roles_available: boolean;
  plan_code: string | null;
  plan_name: string | null;
};

export type Fase2Sponsors = {
  enabled: boolean;
  show_ads: boolean;
  show_in_supplies: boolean;
  title: string;
  rubro: string;
  cta_type: string;
  cta_text: string;
  url: string;
  show_in_booking: boolean;
  providers: {
    id: string;
    name: string;
    rubro: string;
    description: string;
    phone: string;
    whatsapp_url: string;
    web_url: string;
  }[];
};

export type Fase2Referrals = {
  enabled: boolean;
  code: string;
  reward_days: number;
  share_text: string;
  require_first_payment: boolean;
  invited: number;
  rewarded: number;
  days_earned: number;
};

export type Fase2Payload = {
  capabilities: Fase2Capabilities;
  sponsors: Fase2Sponsors;
  referrals: Fase2Referrals;
  retention: {
    days_left: number;
    expiry_warning_days: number;
    renewal_failed: boolean;
    service_min_days: number;
    service_max_days: number;
    service_message_template: string;
    onboarding_enabled: boolean;
  };
  onboarding: {
    step_services: boolean;
    step_schedule: boolean;
    step_booking_link: boolean;
    dismissed: boolean;
    completed: boolean;
  };
};

const DEFAULT_CAPS: Fase2Capabilities = {
  max_staff: 1,
  max_branches: 1,
  max_services: 20,
  max_monthly_jobs: 0,
  advanced_reports: false,
  ad_free: false,
  online_booking: false,
  staff_roles_enabled: false,
  technical_sheets_enabled: true,
  digital_consents_enabled: false,
  gift_cards_enabled: false,
  session_packages_enabled: false,
  stock_alerts_enabled: false,
  ai_assistant_enabled: false,
  referrals_enabled: true,
  staff_roles_available: false,
  plan_code: null,
  plan_name: null,
};

export function normalizeReferralCode(raw: unknown): string {
  return String(raw || "").trim().toUpperCase().slice(0, 32);
}

export function resolveCapabilities(plan: any): Fase2Capabilities {
  if (!plan) return { ...DEFAULT_CAPS };
  const maxStaff = Math.max(1, Number(plan.max_staff ?? 1) || 1);
  const staffRolesEnabled = Boolean(plan.staff_roles_enabled);
  return {
    max_staff: maxStaff,
    max_branches: Math.max(1, Number(plan.max_branches ?? 1) || 1),
    max_services: Math.max(0, Number(plan.max_services ?? 20) || 0),
    max_monthly_jobs: Math.max(0, Number(plan.max_monthly_jobs ?? 0) || 0),
    advanced_reports: Boolean(plan.advanced_reports),
    ad_free: Boolean(plan.ad_free),
    online_booking: Boolean(plan.online_booking_enabled),
    staff_roles_enabled: staffRolesEnabled,
    technical_sheets_enabled: Boolean(plan.technical_sheets_enabled ?? true),
    digital_consents_enabled: Boolean(plan.digital_consents_enabled),
    gift_cards_enabled: Boolean(plan.gift_cards_enabled),
    session_packages_enabled: Boolean(plan.session_packages_enabled),
    stock_alerts_enabled: Boolean(plan.stock_alerts_enabled),
    ai_assistant_enabled: Boolean(plan.ai_assistant_enabled),
    referrals_enabled: Boolean(plan.referrals_enabled ?? true),
    staff_roles_available: staffRolesEnabled || maxStaff > 1,
    plan_code: plan.code || null,
    plan_name: plan.name || null,
  };
}

export async function loadFase2Context(admin: any, userId: string, membership: any) {
  const [{ data: app }, { data: plans }, { data: providers }, { data: onboarding }, resolvedRes] = await Promise.all([
    admin.from("apps").select("*").order("created_at", { ascending: true }).limit(1).maybeSingle(),
    admin.from("app_plans").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
    admin.from("official_providers").select("*").eq("is_active", true).order("sort_order", { ascending: true }).order("name", { ascending: true }),
    admin.from("app_onboarding").select("*").eq("user_id", userId).maybeSingle(),
    admin.rpc("resolve_app_membership_plan", { p_user_id: userId }),
  ]);
  const cfg: any = app || {};
  const activePlans: any[] = plans || [];
  const basePlan = activePlans.find((p) => p.code === "inicial") || activePlans[0] || null;
  let plan: any = (resolvedRes as any)?.error ? null : ((resolvedRes as any)?.data || null);
  if (!plan) {
    plan = activePlans.find((p) => (membership?.plan_id && p.id === membership.plan_id) || (membership?.plan_code && p.code === membership.plan_code)) || null;
  }
  if (!plan && membership?.plan_code) {
    const { data } = await admin.from("app_plans").select("*").eq("code", membership.plan_code).maybeSingle();
    plan = data || null;
  }
  plan = plan || basePlan;
  const capabilities = resolveCapabilities(plan);
  const isTrial = membership?.status === "trial";
  const isBasePlan = !isTrial && !!basePlan && (plan?.id === basePlan.id || (!plan && !membership?.plan_code));
  const lowerTier = isTrial || isBasePlan;

  let referralCode = "";
  try {
    const { data, error } = await admin.rpc("ensure_app_referral_code", { p_user_id: userId });
    if (!error && typeof data === "string") referralCode = data;
    else if (error) console.warn("[fase2] ensure_app_referral_code failed", error.message);
  } catch (e: any) {
    console.warn("[fase2] ensure_app_referral_code unavailable", e?.message || e);
  }

  const { data: myReferrals } = await admin.from("app_referrals").select("status,reward_days").eq("referrer_user_id", userId);
  const referralsRows: any[] = myReferrals || [];
  const rewardedRows = referralsRows.filter((r) => r.status === "rewarded");

  const daysLeft = membership?.expires_at
    ? Math.max(0, Math.ceil((new Date(membership.expires_at).getTime() - Date.now()) / 86400000))
    : 0;

  const showAds = Boolean(
    cfg.sponsor_enabled && cfg.sponsor_show_in_app && !capabilities.ad_free && lowerTier
  );
  const showProviders = Boolean(
    cfg.official_providers_enabled && !capabilities.ad_free && (lowerTier || cfg.sponsor_show_in_supplies)
  );

  const payload: Fase2Payload = {
    capabilities,
    sponsors: {
      enabled: Boolean(cfg.sponsor_enabled),
      show_ads: showAds,
      show_in_supplies: showProviders,
      title: String(cfg.sponsor_title || ""),
      rubro: String(cfg.sponsor_rubro || ""),
      cta_type: String(cfg.sponsor_cta_type || "whatsapp"),
      cta_text: String(cfg.sponsor_cta_text || "Ver catálogo"),
      url: String(cfg.sponsor_url || ""),
      show_in_booking: Boolean(cfg.sponsor_show_in_booking),
      providers: showProviders
        ? (providers || []).map((p: any) => ({
            id: String(p.id),
            name: String(p.name || ""),
            rubro: String(p.rubro || ""),
            description: String(p.description || ""),
            phone: String(p.phone || ""),
            whatsapp_url: String(p.whatsapp_url || ""),
            web_url: String(p.web_url || ""),
          }))
        : [],
    },
    referrals: {
      enabled: Boolean(cfg.referral_enabled && Number(cfg.referral_reward_days || 0) > 0 && capabilities.referrals_enabled),
      code: referralCode,
      reward_days: Math.max(0, Math.floor(Number(cfg.referral_reward_days || 0))),
      share_text: String(cfg.referral_share_text || "Probá mi estudio con este código: {code} {link}"),
      require_first_payment: cfg.referral_require_first_payment !== false,
      invited: referralsRows.length,
      rewarded: rewardedRows.length,
      days_earned: rewardedRows.reduce((a, r) => a + Math.max(0, Number(r.reward_days || 0)), 0),
    },
    retention: {
      days_left: daysLeft,
      expiry_warning_days: Math.max(0, Math.min(60, Number(cfg.expiry_warning_days ?? 3))),
      renewal_failed: Boolean(membership?.renewal_failed_at),
      service_min_days: Math.max(1, Math.min(365, Number(cfg.service_min_days ?? 18))),
      service_max_days: Math.max(1, Math.min(365, Number(cfg.service_max_days ?? 21))),
      service_message_template: String(cfg.service_message_template || "¡Hola {cliente}! ¿Querés reservar tu próximo turno? {link}"),
      onboarding_enabled: cfg.onboarding_enabled !== false,
    },
    onboarding: {
      step_services: Boolean(onboarding?.step_services),
      step_schedule: Boolean(onboarding?.step_schedule),
      step_booking_link: Boolean(onboarding?.step_booking_link),
      dismissed: Boolean(onboarding?.dismissed),
      completed: Boolean(onboarding?.completed_at),
    },
  };

  return { cfg, plan, basePlan, capabilities, payload };
}

export async function checkPlanLimit(admin: any, userId: string, resource: string, used: number) {
  const allowedResources = [
    "staff", "branches", "services", "monthly_jobs", "advanced_reports",
    "online_booking", "staff_roles", "technical_sheets", "digital_consents",
    "gift_cards", "session_packages", "stock_alerts", "ai_assistant", "referrals",
  ];
  if (!allowedResources.includes(resource)) {
    return { allowed: false, reason: "unknown_resource", resource, limit: 0, used, plan_code: null, plan_name: null, ad_free: false };
  }
  const { data, error } = await admin.rpc("check_app_plan_limit", {
    p_user_id: userId,
    p_resource: resource,
    p_used: Math.max(0, Math.floor(Number(used) || 0)),
  });
  if (error) {
    console.error("[fase2] check_app_plan_limit rpc failed", error.message);
    throw new Error(error.message);
  }
  return (Array.isArray(data) ? data[0] : data) || { allowed: false, reason: "limit_check_failed", resource, limit: 0, used };
}
