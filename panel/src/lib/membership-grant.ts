import { logMembershipEvent } from "@/lib/membership-events";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86400000;

export type ManualGrantInput = {
  userId: string;
  days?: number;
  expiresAt?: string | null;
  planCode?: string | null;
  planId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  sourceAction: string;
  amount?: number | null;
  currency?: string | null;
  billingType?: string | null;
  paymentMethod?: string | null;
  paymentType?: "none" | "one_time" | "recurring" | "manual";
  note?: string | null;
  eventType?: string;
};

export async function resolveAppPlan(admin: any, preferredCode?: string | null, preferredId?: string | null, member?: any) {
  const { data, error } = await admin
    .from("app_plans")
    .select("id,code,name,price,max_devices,duration_days,is_active,sort_order,online_booking_enabled")
    .order("is_active", { ascending: false })
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  const plans = (data || []) as any[];
  const match = (value: string | null | undefined) => {
    const key = String(value || "").trim().toLowerCase();
    if (!key) return null;
    return plans.find((p) => String(p.id).toLowerCase() === key || String(p.code || "").toLowerCase() === key) || null;
  };
  return (
    match(preferredId) ||
    match(preferredCode) ||
    match(member?.plan_id) ||
    match(member?.plan_code) ||
    match(member?.plan_type) ||
    plans.find((p) => String(p.code || "").toLowerCase() === "estudio" && p.is_active) ||
    plans.find((p) => p.is_active && p.online_booking_enabled) ||
    plans.find((p) => p.is_active) ||
    plans[0] ||
    null
  );
}

export async function syncGlobalTrialConfig(admin: any, daysInput: number) {
  const days = Math.max(0, Math.min(365, Math.floor(Number(daysInput) || 0)));
  const { error: cfgErr } = await admin.from("panel_membership_config").upsert({ id: 1, trial_days: days }, { onConflict: "id" });
  if (cfgErr) throw new Error(cfgErr.message);
  const { data: apps, error: appsErr } = await admin.from("apps").select("id").order("created_at", { ascending: true }).limit(1);
  if (appsErr) throw new Error(appsErr.message);
  const app = (apps || [])[0];
  if (app?.id) {
    const { error } = await admin
      .from("apps")
      .update({ free_trial_enabled: days > 0, free_trial_days: days, updated_at: new Date().toISOString() })
      .eq("id", app.id);
    if (error) throw new Error(error.message);
  }
  return days;
}

export async function grantMembershipDays(admin: any, input: ManualGrantInput) {
  const userId = String(input.userId || "").trim();
  if (!UUID_RE.test(userId)) throw new Error("Usuario inválido");
  const now = new Date();
  const nowIso = now.toISOString();

  const { data: member, error: memErr } = await admin
    .from("app_memberships")
    .select("id,user_id,email,status,plan_type,plan_code,plan_id,plan_name,max_devices,expires_at,trial_ends_at,paid_at,billing_type,auto_renews,amount_paid,currency")
    .eq("user_id", userId)
    .maybeSingle();
  if (memErr) throw new Error(memErr.message);

  const plan = await resolveAppPlan(admin, input.planCode, input.planId, member);
  if (!plan) throw new Error("No hay planes configurados en app_plans (SSOT)");

  const baseMs = member?.expires_at && new Date(member.expires_at).getTime() > now.getTime()
    ? new Date(member.expires_at).getTime()
    : now.getTime();

  let expiresAt: string;
  let days: number;
  if (input.expiresAt) {
    const custom = new Date(input.expiresAt);
    if (!Number.isFinite(custom.getTime()) || custom.getTime() <= now.getTime()) {
      throw new Error("La fecha personalizada debe ser futura");
    }
    expiresAt = custom.toISOString();
    days = Math.max(1, Math.ceil((custom.getTime() - baseMs) / DAY_MS));
  } else {
    days = Math.floor(Number(input.days || 0));
    if (!Number.isFinite(days) || days <= 0 || days > 36500) throw new Error("Días inválidos");
    expiresAt = new Date(baseMs + days * DAY_MS).toISOString();
  }

  const patch: any = {
    status: "active",
    expires_at: expiresAt,
    plan_id: plan.id,
    plan_code: plan.code,
    plan_name: plan.name,
    max_devices: Math.max(1, Number(plan.max_devices || 1)),
    trial_ends_at: null,
    paid_at: member?.paid_at || nowIso,
    updated_at: nowIso,
  };
  if (input.billingType) patch.billing_type = input.billingType;
  if (input.amount !== undefined && input.amount !== null) patch.amount_paid = input.amount;
  if (input.currency) patch.currency = input.currency;

  if (member?.id) {
    const { error } = await admin.from("app_memberships").update(patch).eq("user_id", userId);
    if (error) throw new Error(error.message);
  } else {
    const { data: prof } = await admin.from("panel_profiles").select("email").eq("id", userId).maybeSingle();
    const { error } = await admin.from("app_memberships").insert({
      user_id: userId,
      email: member?.email || prof?.email || "",
      ...patch,
    });
    if (error) throw new Error(error.message);
  }

  const profilePatch: any = { access_status: "active_paid", subscription_end: expiresAt, updated_at: nowIso };
  if (input.paymentType) profilePatch.payment_type = input.paymentType;
  const { error: profErr } = await admin.from("panel_profiles").update(profilePatch).eq("id", userId);
  if (profErr) throw new Error(profErr.message);

  const previousStatus = String(member?.status || "none");
  const note = input.note || `Extensión manual: +${days} días → activo (${plan.name})`;
  await logMembershipEvent({
    userId,
    email: member?.email,
    eventType: input.eventType || "manual_days_extended",
    status: "active",
    planCode: plan.code,
    planName: plan.name,
    billingType: input.billingType || member?.billing_type || null,
    amount: input.amount ?? null,
    currency: input.currency || member?.currency || null,
    source: "admin",
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail,
    note,
    metadata: {
      days,
      expires_at: expiresAt,
      previous_status: previousStatus,
      previous_expires_at: member?.expires_at || null,
      plan_id: plan.id,
      plan_code: plan.code,
      source_action: input.sourceAction,
      payment_method: input.paymentMethod || null,
    },
  });

  return { days, expiresAt, plan, previousStatus, status: "active" as const };
}
