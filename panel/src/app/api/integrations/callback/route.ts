import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { logSecurityEvent } from "@/lib/security";

export const runtime = "nodejs";

function equalSecret(a: string, b: string) {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

export async function POST(req: Request) {
  const secret = process.env.INTEGRATION_CALLBACK_SECRET;
  const provided = req.headers.get("x-integration-secret") || "";
  if (!secret || !equalSecret(provided, secret)) {
    await logSecurityEvent({ source: "panel", route: "/api/integrations/callback", method: "POST", ip: req.headers.get("x-forwarded-for"), reason: "invalid_callback_secret", severity: "critical" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({} as any));
  const runId = String(body?.run_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return NextResponse.json({ error: "invalid_run_id" }, { status: 400 });

  const rawStatus = String(body?.status || "success").toLowerCase();
  const status = rawStatus === "success" ? "success" : rawStatus === "failure" ? "failed" : rawStatus === "skipped" ? "cancelled" : rawStatus;
  const allowed = ["dispatched", "queued", "in_progress", "success", "failed", "cancelled"];
  if (!allowed.includes(status)) return NextResponse.json({ error: "invalid_status" }, { status: 400 });

  const admin = createAdminClient();
  const { data: run } = await admin.from("integration_sync_runs").select("id").eq("id", runId).maybeSingle();
  if (!run) return NextResponse.json({ error: "run_not_found" }, { status: 404 });

  const details = body?.details && typeof body.details === "object" ? body.details : {};
  const { error } = await admin.from("integration_sync_runs").update({
    status,
    details,
    finished_at: ["success", "failed", "cancelled"].includes(status) ? new Date().toISOString() : null,
  }).eq("id", runId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, run_id: runId, status });
}
