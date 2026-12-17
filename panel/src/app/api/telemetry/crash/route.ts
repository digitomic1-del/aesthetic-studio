import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getAppSecurityConfig, getClientIp, isVersionAllowed, logSecurityEvent, rateLimit, verifyAppSignatureHeaders } from "@/lib/security";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit(`cr:${ip || "unknown"}`, 60, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const body = await req.json().catch(() => ({} as any));
  const { api_key, device_id, message } = body || {};
  if (!api_key || !device_id || !message) return NextResponse.json({ error: "missing fields" }, { status: 400 });
  const cfg = await getAppSecurityConfig();
  if (cfg.kill_switch_enabled) return NextResponse.json({ error: "service_blocked", message: cfg.kill_switch_message }, { status: 403 });
  const ver = String(body.app_version || req.headers.get("x-app-version") || "");
  if (ver && !isVersionAllowed(ver, cfg.min_supported_version)) return NextResponse.json({ error: "version_blocked", min_supported_version: cfg.min_supported_version }, { status: 426 });
  const sig = verifyAppSignatureHeaders(req);
  if (!sig.ok && !("skipped" in sig)) {
    await logSecurityEvent({ source: "panel", route: "/api/telemetry/crash", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: sig.reason || "invalid_signature", severity: "critical", metadata: { device_id } });
    return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
  }
  const { data, error } = await sb().rpc("device_log_crash", {
    p_api_key: api_key,
    p_device_id: device_id,
    p_app_version: ver,
    p_severity: body.severity || "error",
    p_message: String(message).slice(0, 2000),
    p_stacktrace: String(body.stacktrace || "").slice(0, 12000),
    p_screen: body.screen || "",
    p_context: body.context || {},
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data);
}
