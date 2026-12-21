"use server";

﻿import { createAdminClient } from "@/lib/supabase/admin";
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
  const userId = String(formData.get("user_id") || "");
  const status = String(formData.get("status") || "") as AppMembershipStatus;
  if (!userId) return;
  const allowed = ["pending_payment", "active", "expired", "disabled", "free_override"];
  if (!allowed.includes(status)) throw new Error("Estado invalido");
  const patch: any = { status, updated_at: new Date().toISOString() };
  if (status === "active" || status === "free_override") {
    if (!formData.get("keep_expires")) {
      const days = Number(formData.get("days") || 30);
      patch.expires_at = new Date(Date.now() + Math.max(1, days) * 86400000).toISOString();
      patch.paid_at = new Date().toISOString();
    }
  }
  if (status === "pending_payment" || status === "expired" || status === "disabled") {
    if (status !== "disabled") patch.expires_at = status === "expired" ? new Date().toISOString() : null;
  }
  const { error } = await admin.from("app_memberships").update(patch).eq("user_id", userId);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/memberships");
}
