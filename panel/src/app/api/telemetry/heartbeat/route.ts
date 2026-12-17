import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, isVersionAllowed, logSecurityEvent, rateLimit, verifyAppSignatureHeaders } from "@/lib/security";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit(`hb:${ip || "unknown"}`, 120, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "panel", route: "/api/telemetry/heartbeat", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn", metadata: { origin: (origin as any).origin } });
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as any));
  const { api_key, device_id } = body || {};
  if (!api_key || !device_id) return NextResponse.json({ error: "missing_api_key_device_id" }, { status: 400 });

  const cfg = await getAppSecurityConfig();
  if (cfg.kill_switch_enabled) {
    await logSecurityEvent({ source: "panel", route: "/api/telemetry/heartbeat", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "kill_switch_block", severity: "warn", metadata: { device_id } });
    return NextResponse.json({ error: "service_blocked", message: cfg.kill_switch_message }, { status: 403 });
  }

  const ver = String(body.app_version || req.headers.get("x-app-version") || "");
  if (!isVersionAllowed(ver, cfg.min_supported_version)) {
    await logSecurityEvent({ source: "panel", route: "/api/telemetry/heartbeat", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "min_version_block", severity: "warn", metadata: { device_id, app_version: ver, min: cfg.min_supported_version } });
    return NextResponse.json({ error: "version_blocked", min_supported_version: cfg.min_supported_version }, { status: 426 });
  }

  const sig = verifyAppSignatureHeaders(req);
  if (!sig.ok) {
    await logSecurityEvent({ source: "panel", route: "/api/telemetry/heartbeat", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: (sig as any).reason || "invalid_signature", severity: "critical", metadata: { device_id, app_version: ver } });
    if (!("skipped" in sig)) return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
  }

  const { data, error } = await sb().rpc("device_heartbeat", {
    p_api_key: api_key,
    p_device_id: device_id,
    p_role: body.role || "user",
    p_model: body.model || "",
    p_brand: body.brand || "",
    p_os_version: body.os_version || "",
    p_sdk_int: body.sdk_int ?? null,
    p_app_version: ver,
    p_build_number: body.build_number || "",
    p_screen: body.screen || "",
    p_battery: body.battery ?? null,
    p_network: body.network || "",
    p_session_id: body.session_id || null,
    p_metadata: body.metadata || {},
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data);
}
