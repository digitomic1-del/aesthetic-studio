import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClientIp, isAllowedOrigin, logSecurityEvent, rateLimit, rateLimitDistributed, getAppSecurityConfig } from "@/lib/security";
import { checkPlanLimit } from "@/lib/fase2";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit("app-plan-limit:", 120, 60_000);
  if (!rl.ok) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) return NextResponse.json({ ok: false, error: "forbidden_origin" }, { status: 403 });

  const body = await req.json().catch(() => ({} as any));
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : String(body?.access_token || "");
  if (!token) return NextResponse.json({ ok: false, error: "missing_session" }, { status: 401 });

  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const cfgSec = await getAppSecurityConfig();
  const rlUser = await rateLimitDistributed(`app-plan-limit:user:${auth.user.id}:`, cfgSec.rate_limit_access_per_min, 60);
  if (!rlUser.ok) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });

  const resource = String(body?.resource || "").trim().toLowerCase();
  const used = Math.max(0, Math.floor(Number(body?.used || 0) || 0));
  try {
    const result = await checkPlanLimit(admin, auth.user.id, resource, used);
    if (!result.allowed && result.reason === "unknown_resource") {
      return NextResponse.json({ ok: false, error: "unknown_resource" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    console.error("[app/plan-limit] failed", e?.message || e);
    await logSecurityEvent({ source: "app", route: "/api/app/plan-limit", method: "POST", ip, userId: auth.user.id, reason: "plan_limit_error", severity: "warn", metadata: { resource } });
    return NextResponse.json({ ok: false, error: "plan_limit_unavailable", message: "No se pudo verificar el límite de tu plan. Reintentá en unos segundos." }, { status: 503 });
  }
}
