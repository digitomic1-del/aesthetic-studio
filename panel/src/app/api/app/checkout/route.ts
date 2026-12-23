import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig } from "@/lib/auth-profile";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, isVersionAllowed, logSecurityEvent, rateLimit, rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";

function baseUrl(req: NextRequest) {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = rateLimit("app-checkout:", 30, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const rlIp = rateLimitByIp(req, "app-checkout", 20, 60_000);
  if (!rlIp.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil((rlIp.retryAfterMs || 60000) / 1000)) } });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/checkout", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn" });
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as any));
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : String(body?.access_token || "");
  if (!token) return NextResponse.json({ error: "missing_session" }, { status: 401 });

  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const user = auth.user;
  const email = String(user.email || "");

  const cfgSec = await getAppSecurityConfig();
  if (cfgSec.kill_switch_enabled) return NextResponse.json({ error: "kill_switch" }, { status: 403 });
  const ver = String(body?.app_version || req.headers.get("x-app-version") || "");
  if (!isVersionAllowed(ver, cfgSec.min_supported_version)) return NextResponse.json({ error: "version_blocked" }, { status: 426 });

  const cfg = await getMembershipConfig();
  const mpToken = process.env.MP_ACCESS_TOKEN;
  if (!mpToken) return NextResponse.json({ error: "mp_not_configured" }, { status: 500 });
  const type = body?.type === "recurring" ? "recurring" : "one_time";
  const amount = Number(cfg.price);
  const site = baseUrl(req);

  try {
    if (type === "recurring") {
      if (!cfg.allow_recurring_subscription) return NextResponse.json({ error: "disabled" }, { status: 400 });
      const payload = {
        reason: "Membresia Aesthetic Studio",
        auto_recurring: { frequency: cfg.billing_cycle_days, frequency_type: "days", transaction_amount: amount, currency_id: cfg.currency || "ARS" },
        back_url: `${site}/dashboard/billing?status=approved&type=recurring`,
        payer_email: email,
        external_reference: user.id,
        status: "pending",
      };
      const r = await fetch("https://api.mercadopago.com/preapproval", {
        method: "POST",
        headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return NextResponse.json({ error: j?.message || "mp_error" }, { status: 400 });
      await admin.from("panel_profiles").update({ mp_preapproval_id: String(j.id || ""), updated_at: new Date().toISOString() }).eq("id", user.id);
      await admin.from("app_memberships").upsert({ user_id: user.id, email, mp_preapproval_id: String(j.id || ""), status: "pending_payment", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      return NextResponse.json({ url: j.init_point || j.sandbox_init_point || null, id: j.id || null });
    }

    if (!cfg.allow_one_time_payment) return NextResponse.json({ error: "disabled" }, { status: 400 });
    const payload = {
      items: [{ id: "membership-1m", title: "Membresia Mensual Aesthetic Studio", quantity: 1, unit_price: amount, currency_id: cfg.currency || "ARS" }],
      payer: email ? { email } : undefined,
      external_reference: user.id,
      back_urls: {
        success: `${site}/dashboard/billing?status=approved&type=one_time`,
        pending: `${site}/dashboard/billing?status=pending&type=one_time`,
        failure: `${site}/dashboard/billing?status=failure&type=one_time`,
      },
      auto_return: "approved",
      notification_url: `${site}/api/mp/webhook`,
      statement_descriptor: "AESTHETICSTUDIO",
      metadata: { user_id: user.id, kind: "one_time", app: "aesthetic-studio" },
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return NextResponse.json({ error: j?.message || "mp_error" }, { status: 400 });
    await admin.from("app_memberships").upsert({ user_id: user.id, email, status: "pending_payment", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    return NextResponse.json({ url: j.init_point || j.sandbox_init_point || null, id: j.id || null });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "checkout_error" }, { status: 500 });
  }
}
