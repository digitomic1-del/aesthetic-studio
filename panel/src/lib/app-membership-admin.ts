"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { revalidatePath } from "next/cache";
import { logMembershipEvent } from "@/lib/membership-events";

export type AppMembershipStatus = "pending_payment" | "active" | "expired" | "disabled" | "free_override";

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
  await requireDeveloper();
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  const status = String(formData.get("status") || "") as AppMembershipStatus;
  if (!userId) throw new Error("Usuario requerido");
  const allowed = ["pending_payment", "active", "expired", "disabled", "free_override"];
  if (!allowed.includes(status)) throw new Error("Estado inválido");

  const nowIso = new Date().toISOString();
  const patch: any = { status, updated_at: nowIso };

  if (status === "active") {
    // Regla de negocio: "activar" desde admin = habilitado para elegir plan/pagar, con 0 días de acceso.
    // El acceso real se concede solo por webhook de pago confirmado o acciones manuales explícitas de extensión/cobro.
    patch.status = "pending_payment";
    patch.expires_at = null;
    patch.trial_ends_at = null;
    patch.next_billing_at = null;
    patch.auto_renews = false;
  } else if (status === "free_override") {
    const daysRaw = formData.get("days");
    const days = daysRaw === null || String(daysRaw) === "" ? 0 : Number(daysRaw);
    if (Number.isFinite(days) && days > 0) {
      patch.expires_at = new Date(Date.now() + Math.max(1, days) * 86400000).toISOString();
      patch.paid_at = nowIso;
    } else {
      // 0 días => sin acceso hasta pago/gestión explícita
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

  const { data: prev } = await admin.from("app_memberships").select("email,plan_code,plan_name,billing_type,status,expires_at").eq("user_id", userId).maybeSingle();
  const { error } = await admin.from("app_memberships").update(patch).eq("user_id", userId);
  if (error) throw new Error(error.message);

  // Mantener panel_profiles alineado para vistas legacy/panel.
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

  const actor = (await requireDeveloper()).profile;
  const eventType = status === "active" ? "admin_activated" : status === "free_override" ? "admin_free_override" : status === "disabled" ? "admin_suspended" : status === "pending_payment" ? "admin_reset_days" : "admin_status_changed";
  await logMembershipEvent({ userId, email: prev?.email, eventType, status: patch.status, planCode: prev?.plan_code, planName: prev?.plan_name, billingType: prev?.billing_type, source: "admin", actorUserId: actor?.id, actorEmail: actor?.email, note: `Acción admin: ${status}`, metadata: { requested_status: status, previous_status: prev?.status || null, expires_at: patch.expires_at ?? null } });

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

export async function resetMembershipDaysAction(formData: FormData) {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "").trim();
  if (!userId) throw new Error("Usuario requerido");

  const { data: appRow, error: appErr } = await admin
    .from("apps")
    .select("id,owner_id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (appErr) throw new Error(appErr.message);
  if (!appRow?.owner_id || appRow.owner_id !== state.profile?.id) {
    throw new Error("No autorizado");
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await admin
    .from("app_memberships")
    .update({
      status: "pending_payment",
      expires_at: null,
      trial_ends_at: null,
      next_billing_at: null,
      auto_renews: false,
      updated_at: nowIso,
    })
    .eq("user_id", userId)
    .select("user_id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!updated?.user_id) throw new Error("Membresía no encontrada");

  await admin
    .from("panel_profiles")
    .update({ access_status: "pending_payment", subscription_end: null, updated_at: nowIso })
    .eq("id", userId);

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/memberships");
}

