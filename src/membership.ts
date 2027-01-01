import { Linking, Platform } from "react-native";
import { PANEL_URL } from "./config";
import { supabase, cloudConfigured } from "./cloud";
import type { AppAccess } from "./access";
import { DEV_TOOLS_ENABLED } from "./buildFlags";
import { createRealtimeChannel } from "./realtime";

export type MembershipStatus = "pending_payment" | "active" | "trial" | "expired" | "disabled" | "free_override";

export type AppMembership = {
  id?: string;
  user_id: string;
  email?: string | null;
  status: MembershipStatus;
  expires_at?: string | null;
  mp_payment_id?: string | null;
  mp_preapproval_id?: string | null;
  plan_type?: "monthly" | "one_time" | "recurring" | string | null;
  plan_code?: string | null;
  plan_name?: string | null;
};

export type MembershipPlan = {
  id: string;
  code: string;
  name: string;
  price: number;
  currency: string;
  max_devices: number;
  max_staff?: number;
  online_booking_enabled: boolean;
  advanced_reports?: boolean;
  ad_free?: boolean;
  staff_roles_enabled?: boolean;
  technical_sheets_enabled?: boolean;
  digital_consents_enabled?: boolean;
  gift_cards_enabled?: boolean;
  session_packages_enabled?: boolean;
  stock_alerts_enabled?: boolean;
  ai_assistant_enabled?: boolean;
  referrals_enabled?: boolean;
  features: string[];
  is_active: boolean;
  sort_order: number;
  duration_days?: number;
  billing_period?: string;
};

const ACTIVE = new Set<MembershipStatus>(["active", "trial", "free_override"]);

export function membershipExpiresAt(m: AppMembership | null | undefined) {
  const raw = m?.expires_at;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

export function membershipAllowed(m: AppMembership | null | undefined, access: AppAccess | null | undefined) {
  if (DEV_TOOLS_ENABLED && (access?.mode === "developer" || access?.role === "developer")) return true;
  if (!m) return false;
  const st = String(m.status || "") as MembershipStatus;
  if (!ACTIVE.has(st)) return false;
  if (st === "free_override") return true;
  const exp = membershipExpiresAt(m);
  if (!exp) return false;
  return exp > Date.now();
}

export function membershipReason(m: AppMembership | null | undefined, access: AppAccess | null | undefined) {
  if (DEV_TOOLS_ENABLED && (access?.mode === "developer" || access?.role === "developer")) return "developer";
  const st = String(m?.status || "pending_payment");
  if (st === "disabled") return "disabled";
  if (st === "expired") return "expired";
  if (st === "pending_payment") return "pending_payment";
  if (st === "active" || st === "trial" || st === "free_override") {
    const exp = membershipExpiresAt(m);
    if (st !== "free_override" && exp && exp <= Date.now()) return "expired";
    return st;
  }
  return String(access?.access_status || access?.reason || access?.access || "pending_payment");
}

export async function ensureMembershipRow(userId: string, _email?: string | null) {
  // No crear filas client-side: /api/app/access aplica trial/pending server-side.
  return await fetchMembership(userId);
}

export async function fetchMembership(userId: string) {
  if (!cloudConfigured) return null;
  const { data } = await supabase.from("app_memberships").select("*").eq("user_id", userId).maybeSingle();
  return (data as AppMembership | null) ?? null;
}

export function subscribeMembership(userId: string, onChange: (m: AppMembership) => void) {
  if (!cloudConfigured) return () => {};
  const off = createRealtimeChannel(`app-membership-${userId}`, (ch) =>
    ch.on("postgres_changes", { event: "*", schema: "public", table: "app_memberships", filter: `user_id=eq.${userId}` }, (payload) => {
      try {
        const row = (payload.new as AppMembership) || null;
        if (row?.status) onChange(row);
      } catch (err) {
        console.warn("[membership] onChange realtime falló:", err instanceof Error ? err.message : String(err));
      }
    })
  );
  return () => { try { off?.(); } catch (err) { console.warn('[membership] cleanup realtime falló:', err instanceof Error ? err.message : String(err)); } };
}

export async function fetchActivePlans(): Promise<MembershipPlan[]> {
  if (!cloudConfigured) return [];
  const { data, error } = await supabase
    .from("app_plans")
    .select("id,code,name,price,currency,max_devices,max_staff,online_booking_enabled,advanced_reports,ad_free,staff_roles_enabled,technical_sheets_enabled,digital_consents_enabled,gift_cards_enabled,session_packages_enabled,stock_alerts_enabled,ai_assistant_enabled,referrals_enabled,features,is_active,sort_order,duration_days,billing_period")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("price", { ascending: true });
  if (error) throw new Error(error.message || "No se pudieron cargar los planes.");
  const rows = Array.isArray(data) ? data : [];
  return rows.map((p: any) => ({
    id: String(p?.id || ''),
    code: String(p?.code || ''),
    name: String(p?.name || 'Plan'),
    price: Number.isFinite(Number(p?.price)) ? Number(p.price) : 0,
    currency: String(p?.currency || 'ARS'),
    max_devices: Math.max(1, Number.isFinite(Number(p?.max_devices)) ? Number(p.max_devices) : 1),
    max_staff: Math.max(1, Number.isFinite(Number(p?.max_staff)) ? Number(p.max_staff) : 1),
    online_booking_enabled: !!p?.online_booking_enabled,
    advanced_reports: !!p?.advanced_reports,
    ad_free: !!p?.ad_free,
    staff_roles_enabled: !!p?.staff_roles_enabled,
    technical_sheets_enabled: p?.technical_sheets_enabled !== false,
    digital_consents_enabled: !!p?.digital_consents_enabled,
    gift_cards_enabled: !!p?.gift_cards_enabled,
    session_packages_enabled: !!p?.session_packages_enabled,
    stock_alerts_enabled: !!p?.stock_alerts_enabled,
    ai_assistant_enabled: !!p?.ai_assistant_enabled,
    referrals_enabled: !!p?.referrals_enabled,
    features: Array.isArray(p?.features) ? p.features.map((f: unknown) => String(f ?? '')).filter(Boolean) : [],
    is_active: p?.is_active !== false,
    sort_order: Number.isFinite(Number(p?.sort_order)) ? Number(p.sort_order) : 0,
    duration_days: Math.max(1, Number.isFinite(Number(p?.duration_days)) ? Number(p.duration_days) : 30),
    billing_period: String(p?.billing_period || 'monthly'),
  }));
}

export function planPeriodLabel(plan: MembershipPlan): string {
  const days = Number(plan.duration_days || 30);
  if (days === 1) return 'por 1 día';
  if (days >= 7 && days < 30) return `por ${days} días`;
  if (days >= 80 && days < 170) return 'por trimestre';
  if (days >= 170 && days < 350) return 'por semestre';
  if (days >= 350 && days < 1000) return 'por año';
  if (days >= 1000) return 'de por vida';
  return 'por mes';
}

export async function createMembershipCheckout(type: "one_time" | "recurring", planCode?: string, couponCode?: string) {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("Falta configurar PANEL_URL en la app.");
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token || "";
  const appVersion = "1.3.0";
  if (!token) throw new Error("Sesi��n vencida. Iniciǭ sesi��n de nuevo.");
  const platform = Platform.OS;
  const returnOrigin = platform === "web" && typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : "mobile";
  let res: Response;
  try {
    res = await fetch(`${base}/api/app/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-app-version": appVersion },
      body: JSON.stringify({
        type,
        plan_code: planCode || null,
        coupon_code: couponCode?.trim() || null,
        app_version: appVersion,
        platform,
        return_origin: returnOrigin,
      }),
    });
  } catch (e: any) {
    throw new Error(`No se pudo conectar con el servidor de pagos (${base}). ${e?.message || ""}`.trim());
  }
  const json = await res.json().catch(() => ({} as any));
  if (!res.ok || !json?.url) {
    const detail = typeof json?.message === "string" ? json.message : typeof json?.error === "string" ? json.error : json?.details || "";
    const reason = typeof json?.reason === "string" ? json.reason : "";
    const msg = detail || reason || `HTTP ${res.status}`;
    console.warn("[membership.checkout error response]", { status: res.status, type, planCode, json });
    throw new Error(msg);
  }
  await Linking.openURL(String(json.url));
}



