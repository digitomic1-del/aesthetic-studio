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
  const { error } = await admin.from("app_security_config").upsert({
    id: 1,
    min_supported_version,
    kill_switch_enabled,
    kill_switch_message,
    updated_at: new Date().toISOString(),
    updated_by: state.profile?.id || null,
  });
  if (error) throw new Error(error.message);
  await logSecurityEvent({ source: "panel", reason: "security_config_updated", severity: "info", userId: state.profile?.id, email: state.profile?.email, metadata: { min_supported_version, kill_switch_enabled } });
  revalidatePath("/dashboard/security");
}
