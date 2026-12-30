"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { revalidatePath } from "next/cache";
import { logMembershipEvent } from "@/lib/membership-events";
import { grantMembershipDays, resolveAppPlan } from "@/lib/membership-grant";

export type AppMembershipStatus = "pending_payment" | "active" | "expired" | "disabled" | "free_override";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listAppMemberships() {
  await requireDeveloper();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("app_memberships")
    .select("id,user_id,email,status,plan_type,amount_paid,currency,mp_payment_id,mp_preapproval_id,paid_at,expires_at,updated_at,created_at")
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return data || [];
}

export async function setAppMembershipStatusAction(formData: FormData) {
  const state = await requireDeveloper();
  const actor = state.profile;
  if (!actor) throw new Error("No autenticado");
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  const status = String(formData.get("status") || "") as AppMembershipStatus;
  if (!userId) throw new Error("Usuario requerido");
  const allowed = ["pending_payment", "active", "expired", "disabled", "free_override"];
  if (!allowed.includes(status)) throw new Error("Estado inválido");

  const nowIso = new Date().toISOString();
  const { data: prev } = await admin.from("app_memberships").select("email,plan_code,plan_name,billing_type,status,expires_at,plan_id").eq("user_id", userId).maybeSingle();
  const daysRaw = formData.get("days");
  const days = daysRaw === null || String(daysRaw) === "" ? 0 : Number(daysRaw);

  if (status === "active" && Number.isFinite(days) && days > 0) {
    await grantMembershipDays(admin, {
      userId,
      days,
      planCode: String(formData.get("plan_code") || "").trim() || null,
      actorUserId: actor.id,
      actorEmail: actor.email,
      sourceAction: "admin_activate_plan",
      note: `Activación manual con plan: +${days} días → activo`,
    });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/memberships");
    return;
  }

  const patch: any = { status, updated_at: nowIso };

  if (status === "active") {
    patch.status = "pending_payment";
    patch.expires_at = null;
    patch.trial_ends_at = null;
    patch.next_billing_at = null;
    patch.auto_renews = false;
  } else if (status === "free_override") {
    if (Number.isFinite(days) && days > 0) {
      const plan = await resolveAppPlan(admin, String(formData.get("plan_code") || "").trim() || null, null, prev);
      patch.expires_at = new Date(Date.now() + Math.max(1, days) * 86400000).toISOString();
      patch.paid_at = nowIso;
      if (plan) {
        patch.plan_id = plan.id;
        patch.plan_code = plan.code;
        patch.plan_name = plan.name;
        patch.max_devices = Math.max(1, Number(plan.max_devices || 1));
      }
    } else {
      patch.expires_at = null;
    }
  } else if (status === "pending_payment" || status === "expired" || status === "disabled") {
    patch.expires_at = status === "expired" ? nowIso : null;
    if (status === "pending_payment") {
      patch.trial_ends_at = null;
      patch.next_billing_at = null;
      patch.auto_renews = false;
    }
  }

  const { error } = await admin.from("app_memberships").update(patch).eq("user_id", userId);
  if (error) throw new Error(error.message);

  const profilePatch: any = { updated_at: nowIso };
  if (patch.status === "pending_payment") { profilePatch.access_status = "pending_payment"; profilePatch.subscription_end = null; }
  if (patch.status === "disabled") { profilePatch.access_status = "disabled"; profilePatch.subscription_end = null; }
  if (patch.status === "expired") { profilePatch.access_status = "expired"; profilePatch.subscription_end = nowIso; }
  if (patch.status === "free_override") {
    profilePatch.access_status = "free_override";
    profilePatch.subscription_end = patch.expires_at || null;
  }
  if (Object.keys(profilePatch).length > 1) {
    await admin.from("panel_profiles").update(profilePatch).eq("id", userId);
  }

  const eventType = status === "active" ? "admin_activated" : status === "free_override" ? "admin_free_override" : status === "disabled" ? "admin_suspended" : status === "pending_payment" ? "admin_reset_days" : "admin_status_changed";
  await logMembershipEvent({ userId, email: prev?.email, eventType, status: patch.status, planCode: patch.plan_code || prev?.plan_code, planName: patch.plan_name || prev?.plan_name, billingType: prev?.billing_type, source: "admin", actorUserId: actor.id, actorEmail: actor.email, note: `Acción admin: ${status}`, metadata: { requested_status: status, previous_status: prev?.status || null, expires_at: patch.expires_at ?? null } });

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function resetMembershipDaysAction(formData: FormData) {
  const state = await requireDeveloper();
  const actor = state.profile;
  if (!actor) throw new Error("No autenticado");
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  if (!userId) throw new Error("Usuario requerido");
  if (!UUID_RE.test(userId)) throw new Error("Usuario inválido");

  const { data: appRow, error: appErr } = await admin
    .from("apps")
    .select("id,owner_id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (appErr) throw new Error(appErr.message);
  if (!appRow?.owner_id || appRow.owner_id !== actor.id) {
    throw new Error("No autorizado");
  }

  const { data: before } = await admin
    .from("app_memberships")
    .select("email,plan_code,plan_name,billing_type,status,expires_at")
    .eq("user_id", userId)
    .maybeSingle();

  const { data, error } = await admin.rpc("admin_reset_membership_days", { p_user_id: userId });
  if (error) throw new Error(error.message);
  const result = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; reason?: string; membership_id?: string; profile_updated?: boolean } | null;
  if (!result?.ok) {
    throw new Error(result?.reason === "membership_not_found" ? "Membresía no encontrada" : (result?.reason || "No se pudo reiniciar la membresía"));
  }

  const { error: auditErr } = await admin.from("admin_audit_logs").insert({
    admin_user_id: actor.id,
    target_user_id: userId,
    action_type: "reset_membership_days",
    details: {
      membership_id: result.membership_id || null,
      days: 0,
      previous_status: before?.status || null,
      previous_expires_at: before?.expires_at || null,
      profile_updated: Boolean(result.profile_updated),
    },
  });
  if (auditErr) console.warn("[audit] no se pudo registrar reset_membership_days", auditErr.message);

  await logMembershipEvent({
    userId,
    email: before?.email,
    eventType: "admin_reset_days",
    status: "pending_payment",
    planCode: before?.plan_code,
    planName: before?.plan_name,
    billingType: before?.billing_type,
    source: "admin",
    actorUserId: actor.id,
    actorEmail: actor.email,
    note: "Acceso a 0 días / pending_payment (debe pagar)",
    metadata: {
      days: 0,
      membership_id: result.membership_id || null,
      previous_status: before?.status || null,
      previous_expires_at: before?.expires_at || null,
      profile_updated: Boolean(result.profile_updated),
    },
  });

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function changeMembershipPlanAction(formData: FormData) {
  const state = await requireDeveloper();
  const actor = state.profile;
  if (!actor) throw new Error("No autenticado");
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  const planCode = String(formData.get("plan_code") || "").trim();
  const daysRaw = formData.get("days");
  const days = daysRaw === null || String(daysRaw) === "" ? null : Number(daysRaw);
  if (!UUID_RE.test(userId)) throw new Error("Usuario inválido");
  if (!planCode) throw new Error("Plan requerido");

  if (days !== null && Number.isFinite(days) && days > 0) {
    await grantMembershipDays(admin, {
      userId,
      days,
      planCode,
      actorUserId: actor.id,
      actorEmail: actor.email,
      sourceAction: "admin_change_plan",
      note: `Cambio de plan a ${planCode} +${days} días → activo`,
    });
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/memberships");
    return;
  }

  const { data: before } = await admin.from("app_memberships").select("email,status,plan_code,plan_name,plan_id,expires_at,billing_type").eq("user_id", userId).maybeSingle();
  const plan = await resolveAppPlan(admin, planCode, null, before);
  if (!plan) throw new Error("Plan no encontrado en app_plans (SSOT)");
  const { error } = await admin.from("app_memberships").update({
    plan_id: plan.id,
    plan_code: plan.code,
    plan_name: plan.name,
    max_devices: Math.max(1, Number(plan.max_devices || 1)),
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
  if (error) throw new Error(error.message);
  await admin.from("admin_audit_logs").insert({
    admin_user_id: actor.id,
    target_user_id: userId,
    action_type: "change_membership_plan",
    details: { from_plan_code: before?.plan_code || null, to_plan_code: plan.code, to_plan_id: plan.id },
  });
  await logMembershipEvent({
    userId,
    email: before?.email,
    eventType: "admin_plan_changed",
    status: before?.status || null,
    planCode: plan.code,
    planName: plan.name,
    billingType: before?.billing_type || null,
    source: "admin",
    actorUserId: actor.id,
    actorEmail: actor.email,
    note: `Plan cambiado a ${plan.name}`,
    metadata: { previous_plan_code: before?.plan_code || null, previous_plan_name: before?.plan_name || null, plan_id: plan.id, plan_code: plan.code },
  });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function reactivateMembershipAction(formData: FormData) {
  const state = await requireDeveloper();
  const actor = state.profile;
  if (!actor) throw new Error("No autenticado");
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  if (!UUID_RE.test(userId)) throw new Error("Usuario inválido");

  const { data: before } = await admin.from("app_memberships").select("email,status,plan_code,plan_id,plan_type,expires_at,billing_type").eq("user_id", userId).maybeSingle();
  const plan = await resolveAppPlan(admin, null, null, before);
  if (!plan) throw new Error("No hay planes configurados en app_plans (SSOT)");
  const now = Date.now();
  const hasFuture = Boolean(before?.expires_at && new Date(before.expires_at).getTime() > now);
  const days = Math.max(1, Number(plan.duration_days || 30));

  await grantMembershipDays(admin, {
    userId,
    days,
    expiresAt: hasFuture ? before?.expires_at : null,
    planCode: plan.code,
    actorUserId: actor.id,
    actorEmail: actor.email,
    sourceAction: "admin_reactivate",
    note: hasFuture
      ? `Reactivación manual conservando vencimiento → activo (${plan.name})`
      : `Reactivación manual: +${days} días → activo (${plan.name})`,
  });
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}
