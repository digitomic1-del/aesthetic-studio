import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile, requireDeveloper } from "@/lib/auth-profile";
import { processMpNotification } from "@/lib/mp-webhook";
import { logSecurityEvent } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    await requireDeveloper();
  } catch {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({} as any));
  const admin = createAdminClient();
  const { user, profile } = await getMyProfile();

  let targets: { id: string; topic: string; resource_id: string; payload: any }[] = [];
  if (body?.failure_id) {
    const { data } = await admin.from("mp_webhook_failures").select("id,topic,resource_id,payload").eq("id", String(body.failure_id)).maybeSingle();
    targets = data ? [data as any] : [];
  } else {
    const limit = Math.max(1, Math.min(25, Number(body?.limit) || 10));
    const { data } = await admin.from("mp_webhook_failures")
      .select("id,topic,resource_id,payload")
      .is("resolved_at", null)
      .order("created_at", { ascending: true })
      .limit(limit);
    targets = (data || []) as any[];
  }
  if (!targets.length) return NextResponse.json({ ok: true, processed: 0, results: [] });

  const results = [];
  for (const t of targets) {
    const payload = (t.payload || {}) as any;
    const topic = String(t.topic || payload?.topic || "");
    const id = String(t.resource_id || payload?.id || payload?.data?.id || "");
    const result = await processMpNotification({ topic, id, payload });
    const resolved = await admin.rpc("resolve_mp_webhook_failure", { p_failure_id: t.id, p_result: result });
    if (resolved.error) {
      await logSecurityEvent({ source: "panel", route: "/api/mp/webhook/reprocess", method: "POST", userId: user?.id || null, email: user?.email || null, reason: "mp_webhook_resolve_error", severity: "warn", metadata: { failure_id: t.id, error: resolved.error.message } });
    }
    results.push({ failure_id: t.id, ...result });
  }
  await logSecurityEvent({
    source: "panel",
    route: "/api/mp/webhook/reprocess",
    method: "POST",
    userId: user?.id || null,
    email: (profile as any)?.email || user?.email || null,
    reason: "mp_webhook_reprocessed",
    severity: "info",
    metadata: { count: results.length, ok: results.filter((r: any) => r.ok).length },
  });
  return NextResponse.json({ ok: true, processed: results.length, results });
}
