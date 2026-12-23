import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimitByIp } from "@/lib/security";
import { sendBookingConfirmationEmail } from "@/lib/booking-notify";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const rl = rateLimitByIp(req, "booking-notify-confirmed", 20, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ error: "Demasiadas solicitudes." }, { status: 429, headers: { "Retry-After": String(Math.ceil((rl.retryAfterMs || 60_000) / 1000)) } });
  }

  const body = await req.json().catch(() => ({} as any));
  const appointmentId = String(body?.appointmentId || body?.appointment_id || "").trim();
  const ownerId = String(body?.ownerId || body?.owner_id || "").trim() || null;
  if (!appointmentId) return NextResponse.json({ error: "appointmentId requerido" }, { status: 400 });

  // Basic existence check to avoid blind abuse; owner filter applied in helper when provided.
  const admin = createAdminClient();
  let q = admin.from("appointment_requests").select("id,owner,status,approval_status,customer_email").eq("id", appointmentId);
  if (ownerId) q = q.eq("owner", ownerId);
  const { data: appt } = await q.maybeSingle();
  if (!appt) return NextResponse.json({ error: "Turno no encontrado." }, { status: 404 });

  const result = await sendBookingConfirmationEmail({ appointmentId, ownerId });
  if (!result.ok && !result.skipped) return NextResponse.json({ ok: false, error: result.error || "send_failed" }, { status: 500 });
  return NextResponse.json({ ok: true, skipped: result.skipped || null });
}
