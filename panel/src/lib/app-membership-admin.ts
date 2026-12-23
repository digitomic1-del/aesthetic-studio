"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { revalidatePath } from "next/cache";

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
  const patch: any = { status, updated_at: new Date().toISOString() };
  if (status === "active" || status === "free_override") {
    if (!formData.get("keep_expires")) {
      const days = Number(formData.get("days") || 30);
      patch.expires_at = new Date(Date.now() + Math.max(1, days) * 86400000).toISOString();
      patch.paid_at = new Date().toISOString();
    }
  }
  if (status === "pending_payment" || status === "expired" || status === "disabled") {
    patch.expires_at = status === "expired" ? new Date().toISOString() : null;
  }
  const { error } = await admin.from("app_memberships").update(patch).eq("user_id", userId);
  if (error) throw new Error(error.message);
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
