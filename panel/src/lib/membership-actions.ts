"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper, setPreviewMode } from "@/lib/auth-profile";

export async function setPreviewModeAction(formData: FormData) {
  await requireDeveloper();
  const mode = String(formData.get("mode") || "developer") === "user" ? "user" : "developer";
  await setPreviewMode(mode);
  revalidatePath("/dashboard");
}

export async function saveMembershipConfigAction(formData: FormData) {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const price = Math.max(0, Number(formData.get("price") || 0));
  const currency = String(formData.get("currency") || "ARS").slice(0, 8) || "ARS";
  const billing_cycle_days = Math.max(1, Number(formData.get("billing_cycle_days") || 30));
  const trial_days = Math.max(0, Number(formData.get("trial_days") || 7));
  const allow_one_time_payment = formData.get("allow_one_time_payment") === "on";
  const allow_recurring_subscription = formData.get("allow_recurring_subscription") === "on";
  const { error } = await admin.from("panel_membership_config").upsert({
    id: 1, price, currency, billing_cycle_days, trial_days, allow_one_time_payment, allow_recurring_subscription, updated_by: state.profile?.id || null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memberships");
}

export async function updateUserAccessAction(formData: FormData) {
  await requireDeveloper();
  const admin = createAdminClient();
  const userId = String(formData.get("user_id") || "");
  if (!userId) return;
  const patch: any = { updated_at: new Date().toISOString() };
  const role = formData.get("role");
  const access_status = formData.get("access_status");
  const payment_type = formData.get("payment_type");
  const extend_days = Number(formData.get("extend_days") || 0);
  if (role) patch.role = String(role);
  if (access_status) patch.access_status = String(access_status);
  if (payment_type) patch.payment_type = String(payment_type);
  if (extend_days > 0) {
    const { data } = await admin.from("panel_profiles").select("subscription_end").eq("id", userId).maybeSingle();
    const base = data?.subscription_end && new Date(data.subscription_end).getTime() > Date.now() ? new Date(data.subscription_end) : new Date();
    patch.subscription_end = new Date(base.getTime() + extend_days * 86400000).toISOString();
    if (!access_status) patch.access_status = "active_paid";
  }
  const { error } = await admin.from("panel_profiles").update(patch).eq("id", userId);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memberships");
}
