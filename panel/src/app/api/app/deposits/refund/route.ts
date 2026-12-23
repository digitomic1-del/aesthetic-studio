import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, logSecurityEvent, rateLimit } from "@/lib/security";
import { getOwnerMpToken, mpRequest } from "@/lib/mp";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = rateLimit(`app-deposit-refund:${ip}`, 10, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/deposits/refund", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn" });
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

  const body = await req.json().catch(() => ({} as any));
  const appointmentId = String(body.appointment_id || "").trim();
  if (!appointmentId) return NextResponse.json({ error: "missing_appointment_id" }, { status: 400 });

  const { data: appt, error: apptError } = await admin
    .from("appointment_requests")
    .select("id,owner,status,deposit_status,deposit_amount,mp_deposit_payment_id,deposit_payment_id,mp_refund_id")
    .eq("id", appointmentId)
    .eq("owner", user.id)
    .maybeSingle();
  if (apptError || !appt) return NextResponse.json({ error: "appointment_not_found" }, { status: 404 });
  if (appt.mp_refund_id || appt.deposit_status === "refunded") return NextResponse.json({ ok: true, already_refunded: true });
  const paymentId = String(appt.mp_deposit_payment_id || appt.deposit_payment_id || "").trim();
  if (!paymentId) return NextResponse.json({ error: "no_deposit_payment" }, { status: 400 });

  const mpToken = await getOwnerMpToken(user.id);
  if (!mpToken) return NextResponse.json({ error: "mp_not_connected" }, { status: 400 });

  try {
    const refund = await mpRequest(`/v1/payments/${encodeURIComponent(paymentId)}/refunds`, {
      method: "POST",
      token: mpToken,
      idempotencyKey: `refund-${appointmentId}-${paymentId}`,
      body: { amount: Number(appt.deposit_amount || 0) > 0 ? Number(appt.deposit_amount) : undefined },
    });
    const now = new Date().toISOString();
    const { error: upError } = await admin.from("appointment_requests").update({
      status: "rejected",
      deposit_status: "refunded",
      approval_status: "rejected_refunded",
      mp_refund_id: String((refund as any)?.id || ""),
      refunded_at: now,
      updated_at: now,
    }).eq("id", appointmentId).eq("owner", user.id);
    if (upError) return NextResponse.json({ error: upError.message }, { status: 500 });
    return NextResponse.json({ ok: true, refund_id: String((refund as any)?.id || ""), status: "rejected" });
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || "refund_error") }, { status: 400 });
  }
}
