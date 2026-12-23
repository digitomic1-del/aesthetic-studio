import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, logSecurityEvent, rateLimit } from "@/lib/security";
import { mpRequest } from "@/lib/mp";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = rateLimit(`app-sub-cancel:${ip}`, 20, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/subscription/cancel", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn" });
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }
  const cfgSec = await getAppSecurityConfig();
  if (cfgSec.kill_switch_enabled) return NextResponse.json({ error: "kill_switch" }, { status: 403 });

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return NextResponse.json({ error: "missing_session" }, { status: 401 });
  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const user = auth.user;

  const { data: membership } = await admin.from("app_memberships").select("*").eq("user_id", user.id).maybeSingle();
  const { data: profile } = await admin.from("panel_profiles").select("mp_preapproval_id").eq("id", user.id).maybeSingle();
  const preapprovalId = String((membership as any)?.mp_preapproval_id || (profile as any)?.mp_preapproval_id || "").trim();
  if (!preapprovalId) return NextResponse.json({ error: "no_auto_debit" }, { status: 400 });

  const mpToken = process.env.MP_ACCESS_TOKEN;
  if (!mpToken) return NextResponse.json({ error: "mp_not_configured" }, { status: 500 });

  try {
    await mpRequest(`/preapproval/${encodeURIComponent(preapprovalId)}`, {
      method: "PUT",
      token: mpToken,
      body: { status: "cancelled" },
    });
  } catch (e: any) {
    const msg = String(e?.message || "");
    if (!/cancel|not.?found|already/i.test(msg)) {
      return NextResponse.json({ error: msg || "mp_cancel_error" }, { status: 400 });
    }
  }

  const now = new Date().toISOString();
  await admin.from("app_memberships").update({
    auto_renews: false,
    billing_mode: "one_time",
    cancelled_at: now,
    cancel_reason: "user_requested",
    updated_at: now,
  }).eq("user_id", user.id);
  await admin.from("panel_profiles").update({ updated_at: now }).eq("id", user.id);
  await admin.from("panel_payment_logs").insert({
    user_id: user.id,
    user_email: String(user.email || ""),
    payment_type: "recurring",
    amount: 0,
    currency: "ARS",
    status: "cancelled",
    mp_transaction_id: `cancel:${preapprovalId}:${Date.now()}`,
    payment_date: now,
    valid_until: null,
    raw: { action: "cancel_subscription", mp_preapproval_id: preapprovalId },
  });

  return NextResponse.json({ ok: true, cancelled: true, expires_at: (membership as any)?.expires_at || null });
}
