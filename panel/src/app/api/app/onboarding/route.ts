import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAllowedOrigin, rateLimit, rateLimitDistributed, getAppSecurityConfig } from "@/lib/security";

export const runtime = "nodejs";

const STEP_FIELDS: Record<string, string> = {
  services: "step_services",
  schedule: "step_schedule",
  booking_link: "step_booking_link",
};

export async function POST(req: Request) {
  const rl = rateLimit("app-onboarding:", 60, 60_000);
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
  const rlUser = await rateLimitDistributed(`app-onboarding:user:${auth.user.id}:`, cfgSec.rate_limit_access_per_min, 60);
  if (!rlUser.ok) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });

  const step = String(body?.step || "").trim().toLowerCase();
  const dismissed = body?.dismissed === true;
  const field = STEP_FIELDS[step];
  if (!field && !dismissed) return NextResponse.json({ ok: false, error: "invalid_step" }, { status: 400 });

  const { data: existing } = await admin.from("app_onboarding").select("*").eq("user_id", auth.user.id).maybeSingle();
  const row: any = {
    user_id: auth.user.id,
    step_services: Boolean(existing?.step_services),
    step_schedule: Boolean(existing?.step_schedule),
    step_booking_link: Boolean(existing?.step_booking_link),
    dismissed: Boolean(existing?.dismissed),
    updated_at: new Date().toISOString(),
  };
  if (field) row[field] = true;
  if (dismissed) row.dismissed = true;
  const allDone = row.step_services && row.step_schedule && row.step_booking_link;
  if (allDone) row.completed_at = existing?.completed_at || new Date().toISOString();

  const { data, error } = await admin.from("app_onboarding").upsert(row, { onConflict: "user_id" }).select("*").single();
  if (error) {
    console.error("[app/onboarding] upsert failed", error.message);
    return NextResponse.json({ ok: false, error: "onboarding_save_failed" }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    onboarding: {
      step_services: Boolean(data.step_services),
      step_schedule: Boolean(data.step_schedule),
      step_booking_link: Boolean(data.step_booking_link),
      dismissed: Boolean(data.dismissed),
      completed: Boolean(data.completed_at),
    },
  });
}
