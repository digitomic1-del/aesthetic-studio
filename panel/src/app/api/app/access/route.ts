import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig, computeAccess } from "@/lib/auth-profile";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, isVersionAllowed, logSecurityEvent, rateLimit } from "@/lib/security";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit(`app-access:${ip || "unknown"}`, 120, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn", metadata: { origin: (origin as any).origin } });
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as any));
  const deviceId = String(body?.device_id || req.headers.get("x-device-id") || "");
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : String(body?.access_token || "");
  if (!token) return NextResponse.json({ error: "missing_session", ok: false, blocked: true, reason: "missing_session", message: "Falta la sesión de la app." }, { status: 401 });

  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) {
    await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "invalid_session", severity: "warn", metadata: { device_id: deviceId } });
    return NextResponse.json({ error: "unauthorized", ok: false, blocked: true, reason: "unauthorized", message: "Sesión vencida o inválida." }, { status: 401 });
  }
  const user = auth.user;
  const email = String(user.email || "").toLowerCase();

  const cfgSec = await getAppSecurityConfig();
  if (cfgSec.kill_switch_enabled) {
    return NextResponse.json({ ok: false, blocked: true, reason: "kill_switch", message: cfgSec.kill_switch_message }, { status: 403 });
  }
  const ver = String(body?.app_version || req.headers.get("x-app-version") || "");
  if (!isVersionAllowed(ver, cfgSec.min_supported_version)) {
    return NextResponse.json({ ok: false, blocked: true, reason: "version_blocked", min_supported_version: cfgSec.min_supported_version }, { status: 426 });
  }

  const cfg = await getMembershipConfig();
  const { data } = await admin.from("panel_profiles").select("*").eq("id", user.id).maybeSingle();
  let profile: any = data || null;
  const ownerEmail = "digitomic1@gmail.com";

  if (!profile && email === ownerEmail) {
    return NextResponse.json({
      ok: true, blocked: false, role: "developer", mode: "developer", reason: "owner",
      access: "free_override", access_status: "free_override", app: "aesthetic-studio", email,
    });
  }

  if (!profile) {
    const now = new Date().toISOString();
    const end = new Date(Date.now() + Number(cfg.trial_days || 7) * 86400000).toISOString();
    const ins = {
      id: user.id, email, full_name: "", role: "user", access_status: email === ownerEmail ? "free_override" : "trial",
      payment_type: email === ownerEmail ? "manual" : "none", subscription_start: now, subscription_end: email === ownerEmail ? null : end,
    };
    const { data: created } = await admin.from("panel_profiles").upsert(ins, { onConflict: "id" }).select("*").single();
    profile = created || null;
  }

  const access = computeAccess(profile as any, cfg as any);
  const isDev = profile?.role === "developer" || email === ownerEmail;
  return NextResponse.json({
    ok: isDev ? true : access.ok,
    blocked: isDev ? false : !access.ok,
    role: isDev ? "developer" : "user",
    mode: isDev ? "developer" : "user",
    reason: isDev ? "ok" : access.reason,
    access: access.reason,
    access_status: profile?.access_status || null,
    subscription_end: profile?.subscription_end || null,
    days_left: access.daysLeft,
    hours_left: access.hoursLeft,
    app: "aesthetic-studio",
    email,
    message: isDev ? "developer" : (access.ok ? "active" : (access.reason === "disabled" ? "disabled" : "expired")),
  });
}
