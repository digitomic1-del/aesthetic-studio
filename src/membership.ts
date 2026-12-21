import { Linking } from "react-native";
import { PANEL_URL } from "./config";
import { supabase, cloudConfigured } from "./cloud";
import type { AppAccess } from "./access";
import { DEV_TOOLS_ENABLED } from "./buildFlags";

export type AppMembership = {
  id?: string;
  user_id: string;
  email?: string | null;
  status: "pending_payment" | "active" | "expired" | "disabled" | "free_override";
  expires_at?: string | null;
  mp_payment_id?: string | null;
  mp_preapproval_id?: string | null;
};

const ACTIVE = new Set(["active", "free_override"]);

export function membershipAllowed(m: AppMembership | null | undefined, access: AppAccess | null | undefined) {
  if (DEV_TOOLS_ENABLED && (access?.mode === "developer" || access?.role === "developer")) return true;
  const st = m?.status || access?.access_status || access?.reason || access?.access;
  return !!st && ACTIVE.has(String(st));
}

export function membershipReason(m: AppMembership | null | undefined, access: AppAccess | null | undefined) {
  return String(m?.status || access?.access_status || access?.reason || access?.access || "pending_payment");
}

export async function ensureMembershipRow(userId: string, email?: string | null) {
  if (!cloudConfigured) return null;
  const { data } = await supabase.from("app_memberships").select("*").eq("user_id", userId).maybeSingle();
  if (data) return data as AppMembership;
  const ins = { user_id: userId, email: email || "", status: "pending_payment", plan_type: "monthly", source: "app_client" };
  const { data: created } = await supabase.from("app_memberships").upsert(ins, { onConflict: "user_id" }).select("*").maybeSingle();
  return (created as AppMembership | null) ?? null;
}

export async function fetchMembership(userId: string) {
  if (!cloudConfigured) return null;
  const { data } = await supabase.from("app_memberships").select("*").eq("user_id", userId).maybeSingle();
  return (data as AppMembership | null) ?? null;
}

export function subscribeMembership(userId: string, onChange: (m: AppMembership) => void) {
  if (!cloudConfigured) return () => {};
  const ch = supabase.channel(`app-membership-${userId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "app_memberships", filter: `user_id=eq.${userId}` }, (payload) => {
      const row = (payload.new as AppMembership) || null;
      if (row?.status) onChange(row);
    })
    .subscribe();
  return () => { void supabase.removeChannel(ch); };
}

export async function createMembershipCheckout(type: "one_time" | "recurring") {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("Falta configurar PANEL_URL");
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token || "";
  if (!token) throw new Error("Sesion vencida. Inicia sesion de nuevo.");
  const res = await fetch(`${base}/api/app/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ type }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.url) throw new Error(json?.error || "No se pudo iniciar el pago.");
  await Linking.openURL(String(json.url));
}
