"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { logSecurityEvent } from "@/lib/security";

export async function saveAppCouponAction(formData: FormData) {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const id = String(formData.get("id") || "").trim() || null;
  const code = String(formData.get("code") || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 40);
  if (!code) throw new Error("El código del cupón es obligatorio");
  const discountTypeRaw = String(formData.get("discount_type") || "percent");
  const discountType = discountTypeRaw === "fixed" ? "fixed" : discountTypeRaw === "bonus_days" ? "bonus_days" : "percent";
  const discountValue = Math.max(0, Number(formData.get("discount_value") || 0));
  if (discountValue <= 0) throw new Error("El valor del descuento debe ser mayor a 0");
  const maxUsesRaw = Number(formData.get("max_uses") || 0);
  const maxUses = maxUsesRaw > 0 ? Math.floor(maxUsesRaw) : null;
  const planCode = String(formData.get("plan_code") || "").trim().toLowerCase() || null;
  const validUntil = String(formData.get("valid_until") || "").trim() || null;
  const isActive = formData.get("is_active") === "on";
  const row = {
    code,
    discount_type: discountType,
    discount_value: discountValue,
    max_uses: maxUses,
    plan_code: planCode,
    valid_until: validUntil || null,
    is_active: isActive,
    updated_at: new Date().toISOString(),
    updated_by: state.profile?.id || null,
  };
  const { error } = id
    ? await admin.from("app_coupons").update(row).eq("id", id)
    : await admin.from("app_coupons").insert({ ...row, created_by: state.profile?.id || null });
  if (error) throw new Error(error.message);
  await logSecurityEvent({ source: "panel", reason: "coupon_saved", severity: "info", userId: state.profile?.id, email: state.profile?.email, metadata: { id, code, discountType, discountValue } });
  revalidatePath("/dashboard/monetization");
}

export async function toggleAppCouponAction(formData: FormData) {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const id = String(formData.get("id") || "").trim();
  const isActive = formData.get("is_active") === "true";
  if (!id) throw new Error("Cupón requerido");
  const { error } = await admin.from("app_coupons").update({ is_active: isActive, updated_at: new Date().toISOString(), updated_by: state.profile?.id || null }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/dashboard/monetization");
}

export async function expireAbandonedCheckoutsAction() {
  const state = await requireDeveloper();
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("expire_abandoned_checkouts");
  if (error) throw new Error(error.message);
  await logSecurityEvent({ source: "panel", reason: "abandoned_checkouts_expired", severity: "info", userId: state.profile?.id, email: state.profile?.email, metadata: { expired: data } });
  revalidatePath("/dashboard/monetization");
}
