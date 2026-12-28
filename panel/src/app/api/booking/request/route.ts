import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerMpToken, mpRequest } from "@/lib/mp";
import { rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";

const DOUBLE_BOOKING_MESSAGE = "Ese horario acaba de ser reservado por otra persona, elegí otro disponible";

function normalizePhone(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}
function isValidPhone(value: string | null | undefined) {
  const digits = normalizePhone(value);
  return digits.length >= 8 && digits.length <= 15;
}
function toFutureIso(value: string | Date | null | undefined, now = Date.now()) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime()) || d.getTime() <= now + 60_000) return null;
  return d.toISOString();
}
function isUniqueViolation(error: unknown) {
  const err = error as any;
  const code = String(err?.code || err?.error?.code || "");
  const message = String(err?.message || "");
  return code === "23505" || message.includes("23505") || /duplicate key value violates unique constraint/i.test(message);
}

function baseUrl(req: NextRequest) {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

export async function POST(req: NextRequest) {
  const rl = rateLimitByIp(req, "booking-deposit-checkout", 8, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes. Probá en un minuto." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.retryAfterMs || 60_000) / 1000)) } },
    );
  }

  const body = await req.json().catch(() => ({} as any));
  const slug = String(body?.slug || "").trim().toLowerCase();
  const serviceName = String(body?.service_name || "").trim();
  const clientName = String(body?.client_name || "").trim();
  const phone = String(body?.phone || "").trim();
  const email = String(body?.email || body?.customer_email || "").trim().toLowerCase().slice(0, 120);
  const slotId = String(body?.slot_id || "").trim() || null;
  const staffId = String(body?.staff_id || "").trim() || null;
  const notes = String(body?.notes || "").trim().slice(0, 300);
  const startsAtRaw = body?.starts_at ? String(body.starts_at) : "";

  if (!serviceName || clientName.length < 2 || !isValidPhone(phone)) {
    return NextResponse.json({ error: "Completá tu nombre, celular válido y servicio." }, { status: 400 });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Ingresá un correo válido o dejalo vacío." }, { status: 400 });
  }
  const digits = normalizePhone(phone);
  const startsAtIso = toFutureIso(startsAtRaw);
  if (startsAtRaw && !startsAtIso) return NextResponse.json({ error: "Elegí una fecha y un horario futuros válidos." }, { status: 400 });

  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("get_public_booking_profile", { p_slug: slug });
  const prof = Array.isArray(rows) ? (rows[0] as any) : null;
  if (!prof?.owner) return NextResponse.json({ error: "Enlace inválido." }, { status: 404 });
  if (prof.booking_enabled === false) return NextResponse.json({ error: "El estudio no está recibiendo turnos ahora." }, { status: 400 });

  const { data: service } = await admin.from("public_services")
    .select("name,price,duration_minutes")
    .eq("owner", prof.owner)
    .eq("active", true)
    .eq("name", serviceName)
    .maybeSingle();
  if (!service) return NextResponse.json({ error: "Elegí un servicio activo del estudio." }, { status: 400 });

  let staffRow: any = null;
  if (staffId) {
    const { data: st } = await admin.from("studio_staff")
      .select("id,name,commission_percent")
      .eq("owner", prof.owner)
      .eq("id", staffId)
      .eq("is_active", true)
      .maybeSingle();
    if (!st) return NextResponse.json({ error: "El profesional elegido no está disponible." }, { status: 400 });
    staffRow = st;
  }

  let startsAtIsoResolved = startsAtIso;
  if (slotId) {
    const { data: slot } = await admin.from("slots")
      .select("id,starts_at")
      .eq("id", slotId)
      .eq("owner", prof.owner)
      .eq("status", "open")
      .gt("starts_at", new Date().toISOString())
      .maybeSingle();
    if (!slot) return NextResponse.json({ error: "Ese horario ya no está disponible." }, { status: 409 });
    startsAtIsoResolved = toFutureIso((slot as any).starts_at);
    if (!startsAtIsoResolved) return NextResponse.json({ error: "Elegí una fecha y un horario futuros válidos." }, { status: 400 });
  }
  if (!startsAtIsoResolved) return NextResponse.json({ error: "Elegí una fecha y un horario futuros válidos." }, { status: 400 });

  const { data: conflict } = await admin.from("appointment_requests")
    .select("id")
    .eq("owner", prof.owner)
    .eq("starts_at", startsAtIsoResolved)
    .not("status", "in", "(cancelled,rejected)")
    .limit(1)
    .maybeSingle();
  if (conflict) return NextResponse.json({ error: DOUBLE_BOOKING_MESSAGE }, { status: 409 });

  const [{ data: settings }, { data: appCfg }] = await Promise.all([
    admin.from("booking_settings")
      .select("deposit_amount,deposit_required,mp_access_token,mp_user_id,auto_accept_bookings,auto_accept_deposits")
      .eq("owner", prof.owner)
      .maybeSingle(),
    admin.from("apps")
      .select("booking_fee_enabled,booking_fee_percent")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const percent = Number(prof.deposit_percent ?? 30);
  const servicePrice = Number((service as any).price || 0);
  const mode = String(prof.deposit_mode || "percent");
  const depositAmount = mode === "fixed"
    ? Number((settings as any)?.deposit_amount || 0)
    : Math.round((servicePrice * percent) / 100 * 100) / 100;

  const commissionPercent = Math.max(0, Math.min(100, Number(staffRow?.commission_percent || 0)));
  const commissionAmount = Math.round((servicePrice * commissionPercent) / 100 * 100) / 100;
  const reqId = crypto.randomUUID();
  const bookingCode = `AS-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const feePercent = (appCfg as any)?.booking_fee_enabled ? Math.max(0, Math.min(50, Number((appCfg as any).booking_fee_percent || 0))) : 0;
  const applicationFee = depositAmount > 0 ? Math.round((depositAmount * feePercent) / 100 * 100) / 100 : 0;
  const requiresDeposit = depositAmount > 0 && ((settings as any)?.deposit_required !== false || prof.deposit_mode === "percent");

  const autoAcceptBookings = Boolean((settings as any)?.auto_accept_bookings) || Boolean((settings as any)?.auto_accept_deposits);
  const autoConfirmNoDeposit = !requiresDeposit && autoAcceptBookings;
  const insertRow = {
    id: reqId,
    owner: prof.owner,
    public_slug: slug,
    slot_id: slotId,
    starts_at: startsAtIsoResolved,
    slot_starts_at: startsAtIsoResolved,
    client_name: clientName.slice(0, 60),
    contact_type: "whatsapp",
    contact_value: digits,
    customer_phone: digits,
    customer_email: email || null,
    service_name: (service as any).name,
    services: [(service as any).name],
    staff_id: staffRow?.id || null,
    staff_name: staffRow?.name ? String(staffRow.name) : null,
    commission_amount: commissionAmount,
    notes: notes || null,
    status: requiresDeposit ? "pending_payment" : (autoConfirmNoDeposit ? "confirmed" : "pending"),
    deposit_status: requiresDeposit ? "pending" : "not_required",
    deposit_provider: requiresDeposit ? "mercadopago" : null,
    deposit_amount: depositAmount,
    booking_code: bookingCode,
    approval_status: requiresDeposit ? "not_required" : (autoConfirmNoDeposit ? "approved" : "not_required"),
  };

  if (requiresDeposit) {
    const mpToken = await getOwnerMpToken(prof.owner);
    if (!mpToken || !(settings as any)?.mp_user_id) {
      return NextResponse.json({ error: "El estudio todavía no conectó Mercado Pago para cobrar la seña." }, { status: 400 });
    }
    const site = baseUrl(req);
    const payload: any = {
      items: [{ id: reqId, title: `Seña turno - ${prof.business_name} (${(service as any).name})`, quantity: 1, currency_id: "ARS", unit_price: depositAmount }],
      external_reference: `deposit:${reqId}`,
      back_urls: {
        success: `${site}/reservar/${slug}?pago=ok&code=${encodeURIComponent(bookingCode)}`,
        pending: `${site}/reservar/${slug}?pago=pendiente&code=${encodeURIComponent(bookingCode)}`,
        failure: `${site}/reservar/${slug}?pago=error&code=${encodeURIComponent(bookingCode)}`,
      },
      auto_return: "approved",
      notification_url: `${site}/api/mp/webhook?topic=payment`,
      statement_descriptor: "AESTHETIC STUDIO",
      metadata: { request_id: reqId, slug, kind: "deposit" },
    };
    if (applicationFee > 0) payload.application_fee = applicationFee;

    let checkoutUrl = "";
    try {
      const pref = await mpRequest("/checkout/preferences", { method: "POST", token: mpToken, body: payload });
      checkoutUrl = String((pref as any)?.init_point || (pref as any)?.sandbox_init_point || "");
      if (!checkoutUrl) throw new Error("Mercado Pago no devolvió enlace de pago");
    } catch (e: any) {
      return NextResponse.json({ error: String(e?.message || "No se pudo generar el pago de la seña.") }, { status: 400 });
    }

    const { error: insErr } = await admin.from("appointment_requests").insert(insertRow);
    if (insErr) {
      if (isUniqueViolation(insErr)) return NextResponse.json({ error: DOUBLE_BOOKING_MESSAGE }, { status: 409 });
      return NextResponse.json({ error: "No se pudo registrar la solicitud." }, { status: 500 });
    }
    return NextResponse.json({ ok: true, checkout_url: checkoutUrl, booking_code: bookingCode, deposit_amount: depositAmount, application_fee: applicationFee });
  }

  const { error: insErr } = await admin.from("appointment_requests").insert(insertRow);
  if (insErr) {
    if (isUniqueViolation(insErr)) return NextResponse.json({ error: DOUBLE_BOOKING_MESSAGE }, { status: 409 });
    return NextResponse.json({ error: "No se pudo registrar la solicitud." }, { status: 500 });
  }
  if (autoConfirmNoDeposit && email) {
    try {
      const { sendBookingConfirmationEmail } = await import("@/lib/booking-notify");
      await sendBookingConfirmationEmail({ appointmentId: reqId });
    } catch {}
  }
  return NextResponse.json({ ok: true, booking_code: bookingCode, deposit_amount: 0 });
}
