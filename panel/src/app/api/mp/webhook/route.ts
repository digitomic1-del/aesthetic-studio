import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig } from "@/lib/auth-profile";

export const runtime = "nodejs";

function verifySignature(req: NextRequest, resourceId: string) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return true;
  const sig = req.headers.get("x-signature") || "";
  const reqId = req.headers.get("x-request-id") || "";
  const parts = Object.fromEntries(sig.split(",").map(p => p.trim().split("=")).filter(a => a.length === 2));
  const ts = parts.ts;
  const hash = parts.v1;
  if (!ts || !hash) return false;
  const manifest = `id:${resourceId};request-id:${reqId};ts:${ts};`;
  const expected = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(hash)); } catch { return false; }
}

async function mpGet(path: string) {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error("MP no configurado");
  const r = await fetch(`https://api.mercadopago.com${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`MP ${r.status}`);
  return j;
}

function mapStatus(s: string): "approved" | "pending" | "rejected" | "cancelled" {
  if (s === "approved" || s === "authorized") return "approved";
  if (s === "rejected") return "rejected";
  if (s === "cancelled" || s === "canceled" || s === "charged_back") return "cancelled";
  return "pending";
}

async function upsertAppMembership(opts: { userId: string; email: string; paymentType: "one_time" | "recurring"; amount: number; currency: string; status: "approved" | "pending" | "rejected" | "cancelled"; mpId: string; }) {
  const admin = createAdminClient();
  const cfg = await getMembershipConfig();
  const now = new Date();
  const patch: any = {
    user_id: opts.userId,
    email: opts.email,
    updated_at: now.toISOString(),
    currency: opts.currency,
    amount_paid: opts.amount,
    source: "mp_webhook",
  };
  if (opts.paymentType === "one_time") patch.mp_payment_id = String(opts.mpId);
  else patch.mp_preapproval_id = String(opts.mpId);
  if (opts.status === "approved") {
    patch.status = "active";
    patch.paid_at = now.toISOString();
    patch.expires_at = new Date(now.getTime() + cfg.billing_cycle_days * 86400000).toISOString();
    patch.plan_type = "monthly";
  } else if (opts.status === "pending") {
    patch.status = "pending_payment";
  } else {
    patch.status = "expired";
  }
  await admin.from("app_memberships").upsert(patch, { onConflict: "user_id" });
}

async function applyPayment(opts: {
  userId: string; email: string; paymentType: "one_time" | "recurring"; amount: number; currency: string;
  status: "approved" | "pending" | "rejected" | "cancelled"; mpId: string; raw: any;
}) {
  const admin = createAdminClient();
  const cfg = await getMembershipConfig();
  const validUntil = opts.status === "approved" ? new Date(Date.now() + cfg.billing_cycle_days * 86400000).toISOString() : null;

  await admin.from("panel_payment_logs").upsert({
    user_id: opts.userId,
    user_email: opts.email,
    payment_type: opts.paymentType,
    amount: opts.amount,
    currency: opts.currency,
    status: opts.status,
    mp_transaction_id: String(opts.mpId),
    payment_date: new Date().toISOString(),
    valid_until: validUntil,
    raw: opts.raw || {},
  }, { onConflict: "mp_transaction_id" });

  if (opts.status === "approved") {
    const { data: prof } = await admin.from("panel_profiles").select("subscription_end,access_status").eq("id", opts.userId).maybeSingle();
    const base = prof?.subscription_end && new Date(prof.subscription_end).getTime() > Date.now() ? new Date(prof.subscription_end) : new Date();
    const end = new Date(base.getTime() + cfg.billing_cycle_days * 86400000).toISOString();
    const patch: any = {
      access_status: "active_paid",
      payment_type: opts.paymentType,
      subscription_start: new Date().toISOString(),
      subscription_end: end,
      updated_at: new Date().toISOString(),
    };
    if (opts.paymentType === "one_time") patch.mp_payment_id = String(opts.mpId);
    else patch.mp_preapproval_id = String(opts.mpId);
    await admin.from("panel_profiles").update(patch).eq("id", opts.userId);
  } else if (opts.status === "rejected" || opts.status === "cancelled") {
    if (opts.paymentType === "recurring") {
      await admin.from("panel_profiles").update({ updated_at: new Date().toISOString(), mp_preapproval_id: String(opts.mpId) }).eq("id", opts.userId);
    }
  }

  await upsertAppMembership(opts).catch(() => {});
}

export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const body = await req.json().catch(() => ({} as any));
  const topic = url.searchParams.get("topic") || url.searchParams.get("type") || body?.type || body?.topic || "";
  const id = String(url.searchParams.get("id") || url.searchParams.get("data.id") || body?.data?.id || body?.id || "");
  if (!id) return NextResponse.json({ ok: true, ignored: true });

  if (!verifySignature(req, id)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  try {
    if (topic === "payment" || topic === "payment.created" || url.searchParams.get("type") === "payment") {
      const payment = await mpGet(`/v1/payments/${id}`);
      const externalRef = String(payment?.external_reference || payment?.metadata?.user_id || "");
      const status = mapStatus(String(payment?.status || "pending"));
      const admin = createAdminClient();

      // Se?a de turno: deposit:${requestId}
      if (externalRef.startsWith("deposit:")) {
        const requestId = externalRef.slice("deposit:".length).trim();
        if (!requestId) return NextResponse.json({ ok: true, ignored: "no_deposit_request" });
        const { data: appt, error: apptErr } = await admin
          .from("appointment_requests")
          .select("id,owner,status,deposit_status,approval_status")
          .eq("id", requestId)
          .maybeSingle();
        if (apptErr || !appt?.id) return NextResponse.json({ ok: true, ignored: "deposit_not_found" });

        const now = new Date().toISOString();
        const patch: any = {
          mp_deposit_payment_id: String(payment?.id || id),
          deposit_amount_paid: Number(payment?.transaction_amount || 0) || undefined,
          updated_at: now,
        };

        if (status === "approved") {
          const { data: settings } = await admin
            .from("booking_settings")
            .select("auto_accept_deposits, auto_accept_bookings")
            .eq("owner", appt.owner)
            .maybeSingle();
          const autoAccept = Boolean((settings as any)?.auto_accept_deposits) || Boolean((settings as any)?.auto_accept_bookings);
          patch.deposit_status = "paid";
          patch.deposit_paid_at = now;
          if (autoAccept) {
            patch.status = "confirmed";
            patch.approval_status = "approved";
            patch.approved_at = now;
          } else {
            patch.status = "pending";
            patch.approval_status = "pending_approval";
          }
        } else if (status === "pending") {
          patch.deposit_status = "pending";
          if (!appt.status || appt.status === "pending_payment") patch.status = "pending_payment";
        } else {
          patch.deposit_status = status === "cancelled" ? "cancelled" : "rejected";
          patch.status = "cancelled";
          patch.approval_status = "rejected";
        }

        const { error: upErr } = await admin.from("appointment_requests").update(patch).eq("id", requestId);
        if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
        if (status === "approved" && patch.status === "confirmed") {
          try {
            const { sendBookingConfirmationEmail } = await import("@/lib/booking-notify");
            await sendBookingConfirmationEmail({ appointmentId: requestId, ownerId: appt.owner });
          } catch {}
        }
        return NextResponse.json({ ok: true, handled: "deposit", auto_accept: patch.status === "confirmed" });
      }

      const userId = externalRef;
      if (!userId) return NextResponse.json({ ok: true, ignored: "no_user" });
      const { data: prof } = await admin.from("panel_profiles").select("email").eq("id", userId).maybeSingle();
      await applyPayment({
        userId,
        email: prof?.email || payment?.payer?.email || "",
        paymentType: "one_time",
        amount: Number(payment?.transaction_amount || 0),
        currency: payment?.currency_id || "ARS",
        status,
        mpId: String(payment?.id || id),
        raw: { topic, payment },
      });
      return NextResponse.json({ ok: true });
    }

    if (topic === "preapproval" || topic === "subscription_preapproval" || url.searchParams.get("type") === "preapproval") {
      const pre = await mpGet(`/preapproval/${id}`);
      const userId = String(pre?.external_reference || "");
      if (!userId) return NextResponse.json({ ok: true, ignored: "no_user" });
      const status = mapStatus(String(pre?.status || "pending"));
      const admin = createAdminClient();
      const { data: prof } = await admin.from("panel_profiles").select("email").eq("id", userId).maybeSingle();
      const amount = Number(pre?.auto_recurring?.transaction_amount || 0);
      await applyPayment({
        userId,
        email: prof?.email || pre?.payer_email || "",
        paymentType: "recurring",
        amount,
        currency: pre?.auto_recurring?.currency_id || "ARS",
        status: status === "approved" ? "approved" : status,
        mpId: String(pre?.id || id),
        raw: { topic, preapproval: pre },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: true, ignored: "topic" });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "webhook_error" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true });
}
