"use server";

import { revalidatePath } from "next/cache";
import { logMembershipEvent } from "@/lib/membership-events";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { getAppIdsForOwner, getPrimaryApp } from "@/lib/primary-app";

async function ensureDev() {
  const state = await requireDeveloper();
  if (!state.profile) throw new Error("No autenticado");
  return state as typeof state & { profile: NonNullable<typeof state.profile> };
}

function firstApp(rows: any[] | null) {
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

function normalizeUrl(value: string) {
  const raw = value.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol)) return null;
    return u.toString().slice(0, 500);
  } catch {
    return null;
  }
}

async function writeAuditLog(adminId: string, targetUserId: string | null, actionType: string, details: Record<string, unknown>) {
  try {
    const admin = createAdminClient();
    await admin.from("admin_audit_logs").insert({
      admin_user_id: adminId,
      target_user_id: targetUserId,
      action_type: actionType,
      details,
    });
  } catch (e) {
    console.warn("[audit] no se pudo registrar", actionType, e);
  }
}

export async function recordManualPaymentAction(formData: FormData) {
  const state = await ensureDev();
  const adminId = state.profile.id;
  const userId = String(formData.get("user_id") || "").trim();
  const planCode = String(formData.get("plan_code") || "manual").trim().slice(0, 40) || "manual";
  const days = Math.floor(Number(formData.get("days") || 30));
  const amount = Number(formData.get("amount_ars") || 0);
  const method = String(formData.get("payment_method") || "").trim();
  const notes = String(formData.get("notes") || "").trim().slice(0, 400) || null;
  if (!userId) throw new Error("Usuario requerido");
  if (!Number.isFinite(days) || days < 1 || days > 3650) throw new Error("Días inválidos");
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Monto inválido");
  if (!["transferencia", "efectivo", "cortesia"].includes(method)) throw new Error("Medio de pago inválido");

  const admin = createAdminClient();
  const { data: member } = await admin.from("app_memberships").select("expires_at,status").eq("user_id", userId).maybeSingle();
  const now = new Date();
  const base = (member as any)?.expires_at && new Date((member as any).expires_at).getTime() > now.getTime() ? new Date((member as any).expires_at) : now;
  const expiresAt = new Date(base.getTime() + days * 86400000).toISOString();

  const { error: payErr } = await admin.from("manual_subscription_payments").insert({
    user_id: userId,
    plan_code: planCode,
    days_granted: days,
    amount_ars: amount,
    payment_method: method,
    notes,
    recorded_by: adminId,
  });
  if (payErr) throw new Error(payErr.message);

  const { error: memErr } = await admin.from("app_memberships").update({
    status: "active",
    expires_at: expiresAt,
    paid_at: now.toISOString(),
    updated_at: now.toISOString(),
  }).eq("user_id", userId);
  if (memErr) throw new Error(memErr.message);

  await admin.from("panel_profiles").update({
    access_status: "active_paid",
    payment_type: "manual",
    subscription_end: expiresAt,
    updated_at: now.toISOString(),
  }).eq("id", userId);

  await writeAuditLog(adminId, userId, "manual_payment", { plan_code: planCode, days_granted: days, amount_ars: amount, payment_method: method, expires_at: expiresAt });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function resetSponsorClicksAction() {
  const state = await ensureDev();
  const admin = createAdminClient();
  const { data: app, error } = await admin.from("apps").select("id").order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!app?.id) throw new Error("No hay app configurada");
  const { error: updErr } = await admin.from("apps").update({ sponsor_clicks: 0, updated_at: new Date().toISOString() }).eq("id", app.id);
  if (updErr) throw new Error(updErr.message);
  await writeAuditLog(state.profile.id, null, "reset_sponsor_clicks", { app_id: app.id });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/monetization");
}

export async function extendMembershipDaysAction(formData: FormData) {
  const state = await ensureDev();
  const userId = String(formData.get("user_id") || "").trim();
  const days = Number(formData.get("days") || 0);
  if (!userId || !Number.isFinite(days) || days <= 0) throw new Error("Datos inválidos");
  const admin = createAdminClient();
  const { data: member } = await admin.from("app_memberships").select("expires_at,status").eq("user_id", userId).maybeSingle();
  const now = new Date();
  const base = (member as any)?.expires_at && new Date((member as any).expires_at).getTime() > now.getTime() ? new Date((member as any).expires_at) : now;
  const expiresAt = new Date(base.getTime() + days * 86400000).toISOString();
  const currentStatus = String((member as any)?.status || "");
  const nextStatus = currentStatus === "disabled" || currentStatus === "expired" || !member ? "active" : currentStatus;
  const { error } = await admin.from("app_memberships").update({
    status: nextStatus,
    expires_at: expiresAt,
    updated_at: now.toISOString(),
  }).eq("user_id", userId);
  if (error) throw new Error(error.message);
  await admin.from("panel_profiles").update({ access_status: "active_paid", subscription_end: expiresAt, updated_at: now.toISOString() }).eq("id", userId);
  await writeAuditLog(state.profile.id, userId, "extend_membership_days", { days, expires_at: expiresAt });
  const { data: m1 } = await admin.from("app_memberships").select("email,plan_code,plan_name,billing_type").eq("user_id", userId).maybeSingle();
  await logMembershipEvent({ userId, email: m1?.email, eventType: "admin_extended", status: nextStatus, planCode: m1?.plan_code, planName: m1?.plan_name, billingType: m1?.billing_type, source: "admin", actorUserId: state.profile.id, actorEmail: state.profile.email, note: "Extensión manual:  días", metadata: { days, expires_at: expiresAt } });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function freeOverrideAction(formData: FormData) {
  const state = await ensureDev();
  const userId = String(formData.get("user_id") || "").trim();
  if (!userId) throw new Error("Usuario requerido");
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await admin.from("app_memberships").update({ status: "free_override", auto_renews: false, updated_at: now }).eq("user_id", userId);
  if (error) throw new Error(error.message);
  await admin.from("panel_profiles").update({ access_status: "free_override", payment_type: "manual", updated_at: now }).eq("id", userId);
  await writeAuditLog(state.profile.id, userId, "free_override", {});
  const { data: m2 } = await admin.from("app_memberships").select("email,plan_code,plan_name").eq("user_id", userId).maybeSingle();
  await logMembershipEvent({ userId, email: m2?.email, eventType: "admin_free_override", status: "free_override", planCode: m2?.plan_code, planName: m2?.plan_name, source: "admin", actorUserId: state.profile.id, actorEmail: state.profile.email, note: "Override gratis aplicado por admin", metadata: {} });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function suspendMembershipAction(formData: FormData) {
  const state = await ensureDev();
  const userId = String(formData.get("user_id") || "").trim();
  if (!userId) throw new Error("Usuario requerido");
  const admin = createAdminClient();
  const { data: member } = await admin.from("app_memberships").select("mp_preapproval_id").eq("user_id", userId).maybeSingle();
  const now = new Date().toISOString();
  const { error } = await admin.from("app_memberships").update({ status: "disabled", auto_renews: false, updated_at: now }).eq("user_id", userId);
  if (error) throw new Error(error.message);
  await admin.from("panel_profiles").update({ access_status: "disabled", updated_at: now }).eq("id", userId);
  await writeAuditLog(state.profile.id, userId, "suspend_membership", { had_preapproval: Boolean(member?.mp_preapproval_id) });
  const { data: m3 } = await admin.from("app_memberships").select("email,plan_code,plan_name").eq("user_id", userId).maybeSingle();
  await logMembershipEvent({ userId, email: m3?.email, eventType: "admin_suspended", status: "disabled", planCode: m3?.plan_code, planName: m3?.plan_name, source: "admin", actorUserId: state.profile.id, actorEmail: state.profile.email, note: "Membresía suspendida por admin", metadata: { had_preapproval: Boolean(member?.mp_preapproval_id) } });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}


export async function unlinkAppDeviceAction(formData: FormData) {
  await ensureDev();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Dispositivo requerido");
  const admin = createAdminClient();
  const { error } = await admin.from("app_devices").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard");
}

export async function saveTrialConfigAction(formData: FormData) {
  await ensureDev();
  const enabled = formData.get("free_trial_enabled") === "on";
  const days = Math.max(0, Math.min(365, Math.floor(Number(formData.get("free_trial_days") || 0))));
  const admin = createAdminClient();
  const { data: apps } = await admin.from("apps").select("id").order("created_at", { ascending: true }).limit(1);
  const app = firstApp(apps as any[] | null);
  if (app?.id) {
    const { error } = await admin.from("apps").update({ free_trial_enabled: enabled, free_trial_days: days, updated_at: new Date().toISOString() }).eq("id", app.id);
    if (error) throw new Error(error.message);
  }
  await admin.from("panel_membership_config").upsert({ id: 1, trial_days: days }, { onConflict: "id" });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/planes");
  revalidatePath("/download");
}

export async function saveAppPlanAction(formData: FormData): Promise<{ ok: boolean }> {
  await ensureDev();
  const id = String(formData.get("id") || "").trim() || null;
  const code = String(formData.get("code") || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const name = String(formData.get("name") || "").trim();
  const price = Math.max(0, Number(formData.get("price") || 0));
  const maxDevices = Math.max(1, Math.floor(Number(formData.get("max_devices") || 1)));
  const maxStaff = Math.max(1, Math.min(500, Math.floor(Number(formData.get("max_staff") || 1))));
  const onlineBooking = formData.get("online_booking_enabled") === "on";
  const isActive = formData.get("is_active") === "on";
  const sortOrder = Math.floor(Number(formData.get("sort_order") || 0));
  const features = String(formData.get("features") || "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12);
  if (!code || name.length < 2) throw new Error("Código y nombre del plan son obligatorios");
  const admin = createAdminClient();
  const durationDays = Math.max(1, Math.min(3650, Math.floor(Number(formData.get("duration_days") || 30))));
  const billingPeriodRaw = String(formData.get("billing_period") || "").trim();
  const validPeriods = new Set(["one_time", "daily", "weekly", "monthly", "quarterly", "semiannual", "annual", "lifetime"]);
  const billingPeriod = validPeriods.has(billingPeriodRaw) ? billingPeriodRaw : "monthly";
  const isFeatured = formData.get("is_featured") === "on";
  const badge = String(formData.get("badge") || "").trim().slice(0, 40) || null;
  const row = {
    code,
    name,
    price,
    currency: "ARS",
    max_devices: maxDevices,
    max_staff: maxStaff,
    online_booking_enabled: onlineBooking,
    advanced_reports: formData.get("advanced_reports") === "on",
    ad_free: formData.get("ad_free") === "on",
    staff_roles_enabled: formData.get("staff_roles_enabled") === "on",
    technical_sheets_enabled: formData.get("technical_sheets_enabled") === "on",
    digital_consents_enabled: formData.get("digital_consents_enabled") === "on",
    gift_cards_enabled: formData.get("gift_cards_enabled") === "on",
    session_packages_enabled: formData.get("session_packages_enabled") === "on",
    stock_alerts_enabled: formData.get("stock_alerts_enabled") === "on",
    ai_assistant_enabled: formData.get("ai_assistant_enabled") === "on",
    referrals_enabled: formData.get("referrals_enabled") === "on",
    is_active: isActive,
    sort_order: sortOrder,
    duration_days: durationDays,
    billing_period: billingPeriod,
    is_featured: isFeatured,
    badge,
    features: features as any,
  };
  const { error } = id
    ? await admin.from("app_plans").update(row).eq("id", id)
    : await admin.from("app_plans").insert(row);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/planes");
  revalidatePath("/download");
  return { ok: true };
}

export type PlanDeleteResult = {
  ok: boolean;
  deleted?: boolean;
  blocked?: boolean;
  code?: string;
  message: string;
  summary?: any;
};

export async function deleteAppPlanAction(formData: FormData): Promise<PlanDeleteResult> {
  await ensureDev();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Plan requerido");
  const admin = createAdminClient();
  const { data: plan } = await admin.from("app_plans").select("id, code, name").eq("id", id).maybeSingle();
  if (!plan) return { ok: false, deleted: false, message: "El plan ya no existe." };

  const { data: summary, error: summaryError } = await admin.rpc("plan_linked_summary", {
    p_plan_id: plan.id,
    p_plan_code: plan.code,
  });
  const linkSummary: any = summary || null;
  const blockedByLinks = summaryError ? true : Boolean(linkSummary?.has_links);
  if (blockedByLinks) {
    const members = Number(linkSummary?.members ?? 0);
    const activeMembers = Number(linkSummary?.active_members ?? 0);
    const checkouts = Number(linkSummary?.checkout_attempts ?? 0);
    const historical = Number(linkSummary?.historical_events ?? 0) + Number(linkSummary?.manual_payments ?? 0);
    return {
      ok: false,
      deleted: false,
      blocked: true,
      code: "plan_has_users",
      summary: linkSummary,
      message: `Borrado físico bloqueado: "${plan.name}" tiene ${members} usuario(s)/membresía(s) vinculada(s) (${activeMembers} activa/s), ${checkouts} intento(s) de checkout y ${historical} registro(s) histórico(s). Para proteger sus accesos, historial y cobros, usá Archivar.`,
    };
  }

  const { error } = await admin.from("app_plans").delete().eq("id", id);
  if (error) {
    if (String((error as any).code || "") === "23503" || /plan_has_linked_records|foreign key|violates/i.test(error.message || "")) {
      return {
        ok: false,
        deleted: false,
        blocked: true,
        code: "plan_has_users",
        message: `Borrado físico bloqueado por la base de datos (FK ON DELETE RESTRICT): "${plan.name}" recibió vínculos asociados. Usá Archivar (is_active = false).`,
      };
    }
    throw new Error(error.message);
  }
  revalidatePath("/dashboard/planes");
  revalidatePath("/download");
  return { ok: true, deleted: true, message: `Plan "${plan.name}" eliminado físicamente (no tenía usuarios ni registros vinculados).` };
}

export async function archiveAppPlanAction(formData: FormData): Promise<{ ok: boolean; message: string }> {
  await ensureDev();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Plan requerido");
  const admin = createAdminClient();
  const { data, error } = await admin.from("app_plans").update({ is_active: false }).eq("id", id).select("name").maybeSingle();
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/planes");
  revalidatePath("/download");
  return {
    ok: true,
    message: `Plan "${data?.name || ""}" archivado (is_active = false): oculto en tienda/checkout para nuevos clientes; usuarios activos conservan permisos y renovaciones.`,
  };
}

export async function restoreAppPlanAction(formData: FormData): Promise<{ ok: boolean; message: string }> {
  await ensureDev();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Plan requerido");
  const admin = createAdminClient();
  const { data, error } = await admin.from("app_plans").update({ is_active: true }).eq("id", id).select("name").maybeSingle();
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/planes");
  revalidatePath("/download");
  return { ok: true, message: `Plan "${data?.name || ""}" reactivado (visible en tienda).` };
}

function clearBookingProfileCacheAll() {}

function normalizeSponsorUrl(raw: string) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  return `https://${v.replace(/^\/+/, "")}`;
}

export async function saveMonetizationAction(formData: FormData) {
  await ensureDev();
  const admin = createAdminClient();
  const app = await getPrimaryApp(admin);
  if (!app?.id) throw new Error("No hay app configurada");
  const targetIds = await getAppIdsForOwner(admin, app);
  const rewardType = String(formData.get("referral_reward_type") || "days").trim();
  const rewardDays = rewardType === "percent" ? 0 : Math.max(0, Math.floor(Number(formData.get("referral_reward_days") || 0)));
  const rewardPercent = rewardType === "percent" ? Math.max(0, Math.min(100, Number(formData.get("referral_reward_percent") || 0))) : 0;
  const sponsorUrl = normalizeSponsorUrl(String(formData.get("sponsor_url") || ""));
  const patch = {
    sponsor_enabled: formData.get("sponsor_enabled") === "on",
    sponsor_show_in_app: formData.get("sponsor_show_in_app") === "on",
    sponsor_show_in_booking: formData.get("sponsor_show_in_booking") === "on",
    sponsor_title: String(formData.get("sponsor_title") || "").trim().slice(0, 80),
    sponsor_rubro: String(formData.get("sponsor_rubro") || "").trim().slice(0, 80),
    sponsor_cta_type: String(formData.get("sponsor_cta_type") || "whatsapp").trim(),
    sponsor_cta_text: String(formData.get("sponsor_cta_text") || "Ver catálogo").trim().slice(0, 60),
    sponsor_url: sponsorUrl,
    referral_enabled: formData.get("referral_enabled") === "on",
    referral_reward_days: rewardDays,
    referral_reward_percent: rewardPercent,
    booking_fee_enabled: formData.get("booking_fee_enabled") === "on",
    booking_fee_percent: Math.max(0, Math.min(50, Number(formData.get("booking_fee_percent") || 0))),
    updated_at: new Date().toISOString(),
  };
  const { data: saved, error } = await admin.from("apps").update(patch).in("id", targetIds).select("id");
  if (error) throw new Error(error.message);
  const savedIds = new Set((saved || []).map((row: any) => String(row.id)));
  if (!savedIds.has(String(app.id))) throw new Error("No se pudo confirmar el guardado de monetización.");
  clearBookingProfileCacheAll();
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/monetization");
  revalidatePath("/download");
  revalidatePath("/reservar/[slug]");
}

