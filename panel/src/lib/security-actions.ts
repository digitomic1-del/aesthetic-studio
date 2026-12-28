"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { logSecurityEvent } from "@/lib/security";

export async function updateAppSecurityConfigAction(formData: FormData) {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const min_supported_version = String(formData.get("min_supported_version") || "1.0.0").trim() || "1.0.0";
  const kill_switch_enabled = formData.get("kill_switch_enabled") === "on";
  const kill_switch_message = String(formData.get("kill_switch_message") || "Servicio temporalmente bloqueado por seguridad.").slice(0, 300);
  const mandatory_min_version = String(formData.get("mandatory_min_version") || "").trim() || null;
  const mandatory_update_url = String(formData.get("mandatory_update_url") || "").trim() || null;
  const mandatory_update_message = String(formData.get("mandatory_update_message") || "").trim().slice(0, 300) || null;
  const offline_grace_hours = Math.max(0, Math.min(720, Math.floor(Number(formData.get("offline_grace_hours") || 72))));
  const rate_limit_access_per_min = Math.max(1, Math.min(1000, Math.floor(Number(formData.get("rate_limit_access_per_min") || 60))));
  const rate_limit_checkout_per_min = Math.max(1, Math.min(1000, Math.floor(Number(formData.get("rate_limit_checkout_per_min") || 10))));
  const webhook_retry_max = Math.max(0, Math.min(50, Math.floor(Number(formData.get("webhook_retry_max") || 5))));
  const { error } = await admin.from("app_security_config").upsert({
    id: 1,
    min_supported_version,
    kill_switch_enabled,
    kill_switch_message,
    mandatory_min_version,
    mandatory_update_url,
    mandatory_update_message,
    offline_grace_hours,
    rate_limit_access_per_min,
    rate_limit_checkout_per_min,
    webhook_retry_max,
    updated_at: new Date().toISOString(),
    updated_by: state.profile?.id || null,
  });
  if (error) throw new Error(error.message);
  await logSecurityEvent({ source: "panel", reason: "security_config_updated", severity: "info", userId: state.profile?.id, email: state.profile?.email, metadata: { min_supported_version, kill_switch_enabled, mandatory_min_version, offline_grace_hours } });
  revalidatePath("/dashboard/security");
}
