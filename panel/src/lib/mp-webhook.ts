import "server-only";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig } from "@/lib/auth-profile";
import { logMembershipEvent } from "@/lib/membership-events";
import { sanitizeMetadata, sanitizeText } from "@/lib/pii-sanitizer";

export type WebhookProcessResult = {
  ok: boolean;
  deduped?: boolean;
  ignored?: string;
  handled?: string;
  plan_code?: string | null;
  event_key?: string;
  error?: string;
};

function verifySignature(req: Request, resourceId: string) {
  const secret = process.env.MP_WEBHOOK_SECRET;
  if (!secret) return true;
  const sig = req.headers.get("x-signature") || "";
  const reqId = req.headers.get("x-request-id") || "";
  const parts = Object.fromEntries(sig.split(",").map((p) => p.trim().split("=")).filter((a) => a.length === 2));
  const ts = parts.ts;
  const hash = parts.v1;
  if (!ts || !hash) return false;
  const manifest = `id:${resourceId};request-id:${reqId};ts:${ts};`;
  const expected = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(hash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function mpGet(path: string) {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error("MP_ACCESS_TOKEN no configurado");
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(sanitizeText(`MP ${r.status}: ${j?.message || j?.error || "request_failed"}`) || "MP request_failed");
  return j;
}

function mapStatus(s: string): "approved" | "pending" | "rejected" | "cancelled" {
  if (s === "approved" || s === "authorized") return "approved";
  if (s === "rejected") return "rejected";
  if (s === "cancelled" || s === "canceled" || s === "charged_back") return "cancelled";
  return "pending";
}

function parseExternalRef(raw: unknown): { userId: string; planCode: string | null; planId: string | null } {
  const v = String(raw || "").trim();
  if (!v) return { userId: "", planCode: null, planId: null };
  if (v.startsWith("deposit:")) return { userId: "", planCode: null, planId: null };
  if (v.startsWith("appm:")) {
    const parts = v.split(":");
    return { userId: parts[1] || "", planCode: parts[2] || null, planId: parts[3] || null };
  }
  return { userId: v, planCode: null, planId: null };
}

async function resolvePlan(admin: any, opts: { planCode?: string | null; planId?: string | null; fallbackUserId?: string | null }) {
  const code = String(opts.planCode || "").trim();
  const id = String(opts.planId || "").trim();
  if (id) {
    const { data } = await admin.from("app_plans").select("id,code,name,price,currency,features,max_devices,online_booking_enabled,is_active,duration_days,billing_period").eq("id", id).maybeSingle();
    if (data) return data;
  }
  if (code) {
    const { data } = await admin.from("app_plans").select("id,code,name,price,currency,features,max_devices,online_booking_enabled,is_active,duration_days,billing_period").eq("code", code).maybeSingle();
    if (data) return data;
  }
  if (opts.fallbackUserId) {
    const { data: mem } = await admin.from("app_memberships").select("plan_code,plan_id").eq("user_id", opts.fallbackUserId).maybeSingle();
    if (mem?.plan_id || mem?.plan_code) return resolvePlan(admin, { planCode: mem.plan_code, planId: mem.plan_id, fallbackUserId: null });
  }
  const { data } = await admin.from("app_plans").select("id,code,name,price,currency,features,max_devices,online_booking_enabled,is_active,duration_days,billing_period").eq("is_active", true).order("sort_order", { ascending: true }).order("price", { ascending: true }).limit(1).maybeSingle();
  return data || null;
}

function planDaysFromConfig(cfg: any, plan: any): number {
  const n = Number(plan?.duration_days ?? cfg?.billing_cycle_days ?? 30);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30;
}

async function markCheckoutAttempt(opts: {
  userId: string;
  planCode: string | null;
  mpId: string;
  status: "approved" | "rejected" | "cancelled" | "pending" | "paused";
}) {
  const admin = createAdminClient();
  const mpRef = String(opts.mpId);

  // Intentar recuperar referral_code de metadata MP si existe (fallback)
  // Pero lo ideal es que ya esté en la tabla app_checkout_attempts por el POST de /api/app/checkout

  const patch: any = {
    status: opts.status === "approved" ? "approved" : opts.status === "rejected" || opts.status === "cancelled" ? "rejected" : "initiated",
    updated_at: new Date().toISOString(),
  };
  if (opts.status === "approved") patch.converted_at = new Date().toISOString();

  let { data: attempt } = await admin.from("app_checkout_attempts").select("id,coupon_code").eq("mp_ref", mpRef).maybeSingle();
  if (!attempt && opts.planCode) {
    const { data } = await admin.from("app_checkout_attempts")
      .select("id,coupon_code")
      .eq("user_id", opts.userId)
      .eq("plan_code", opts.planCode)
      .eq("status", "initiated")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    attempt = data || null;
  }
  if (attempt?.id) {
    await admin.from("app_checkout_attempts").update(patch).eq("id", attempt.id);
  }
  if (opts.status === "approved" && attempt?.coupon_code) {
    try {
      await admin.rpc("redeem_app_coupon", { p_code: attempt.coupon_code, p_user_id: opts.userId, p_mp_id: mpRef });
    } catch {}
  }
  return attempt?.coupon_code || null;
}

async function upsertAppMembership(opts: {
  userId: string;
  email: string;
  paymentType: "one_time" | "recurring";
  amount: number;
  currency: string;
  status: "approved" | "pending" | "rejected" | "cancelled" | "paused";
  mpId: string;
  plan?: any;
  cfg: any;
  couponCode?: string | null;
  bonusDays?: number;
}) {
  const admin = createAdminClient();
  const now = new Date();
  const patch: any = {
    user_id: opts.userId,
    email: opts.email,
    updated_at: now.toISOString(),
    currency: opts.currency,
    amount_paid: opts.amount,
    source: "mp_webhook",
  };
  if (opts.couponCode) patch.coupon_code = opts.couponCode;
  if (opts.paymentType === "one_time") {
    patch.mp_payment_id = String(opts.mpId);
    patch.auto_renews = false;
  } else {
    patch.mp_preapproval_id = String(opts.mpId);
    patch.auto_renews = opts.status === "approved";
  }
  if (opts.plan?.code) patch.plan_code = opts.plan.code;
  if (opts.plan?.id) patch.plan_id = opts.plan.id;
  if (opts.plan?.name) patch.plan_name = opts.plan.name;
  if (opts.paymentType) patch.billing_type = opts.paymentType;

  if (opts.status === "rejected" || opts.status === "cancelled") {
    if (opts.paymentType === "recurring") {
      patch.renewal_failed_at = now.toISOString();
    }
  } else if (opts.status === "approved") {
    patch.renewal_failed_at = null;
  }

  const { data: existing } = await admin.from("app_memberships").select("status,expires_at,plan_code,coupon_code").eq("user_id", opts.userId).maybeSingle();
  const hasActivePeriod = !!existing?.expires_at && new Date(existing.expires_at).getTime() > now.getTime();

  if (opts.status === "approved") {
    const baseMs = existing?.expires_at ? new Date(existing.expires_at).getTime() : 0;
    const base = baseMs > now.getTime() ? new Date(baseMs) : now;
    const days = planDaysFromConfig(opts.cfg, opts.plan) + Math.max(0, Math.min(365, Number(opts.bonusDays || 0) || 0));
    patch.status = "active";
    patch.paid_at = now.toISOString();
    patch.expires_at = new Date(base.getTime() + days * 86400000).toISOString();
    patch.plan_type = "monthly";
    if (opts.paymentType === "recurring") patch.next_billing_at = patch.expires_at;
  } else if (opts.status === "pending") {
    const stillActive = existing?.status === "active" && hasActivePeriod;
    if (!stillActive) patch.status = "pending_payment";
  } else if (opts.status === "paused") {
    patch.auto_renews = false;
    patch.next_billing_at = null;
  } else if (opts.status === "cancelled") {
    patch.auto_renews = false;
    patch.next_billing_at = null;
    if (!hasActivePeriod) patch.status = "disabled";
  } else {
    const stillActive = (existing?.status === "active" || existing?.status === "free_override") && (!existing?.expires_at || hasActivePeriod);
    if (!stillActive) patch.status = "expired";
    patch.auto_renews = false;
    patch.next_billing_at = null;
  }

  let { error } = await admin.from("app_memberships").upsert(patch, { onConflict: "user_id" });
  if (error) {
    const legacy: Record<string, unknown> = { ...patch };
    for (const k of ["plan_code", "plan_id", "plan_name", "billing_type", "payment_provider", "amount", "currency", "coupon_code"]) delete legacy[k];
    ({ error } = await admin.from("app_memberships").upsert(legacy, { onConflict: "user_id" }));
  }
  if (error) throw new Error(`upsert app_memberships: ${error.message}`);

  const prevActive = existing?.status === "active" && hasActivePeriod;
  return {
    previous_status: existing?.status || null,
    previous_expires_at: existing?.expires_at || null,
    previous_plan_code: existing?.plan_code || null,
    expires_at: patch.expires_at || existing?.expires_at || null,
    extended: prevActive && opts.status === "approved",
    plan_changed: !!(opts.plan?.code && existing?.plan_code && existing.plan_code !== opts.plan.code),
    plan_code: opts.plan?.code || existing?.plan_code || null,
  };
}

async function applyPayment(opts: {
  userId: string;
  email: string;
  paymentType: "one_time" | "recurring";
  amount: number;
  currency: string;
  status: "approved" | "pending" | "rejected" | "cancelled" | "paused";
  mpId: string;
  raw: any;
  plan?: any;
  bonusDays?: number;
}) {
  const admin = createAdminClient();
  const cfg = await getMembershipConfig();
  const days = planDaysFromConfig(cfg, opts.plan) + Math.max(0, Math.min(365, Number(opts.bonusDays || 0) || 0));
  const validUntil = opts.status === "approved" ? new Date(Date.now() + days * 86400000).toISOString() : null;

  const { error: logErr } = await admin.from("panel_payment_logs").upsert({
    user_id: opts.userId,
    user_email: opts.email,
    payment_type: opts.paymentType,
    amount: opts.amount,
    currency: opts.currency,
    status: opts.status === "paused" ? "pending" : opts.status,
    mp_transaction_id: String(opts.mpId),
    payment_date: new Date().toISOString(),
    valid_until: validUntil,
    raw: sanitizeMetadata(opts.raw) || {},
  }, { onConflict: "mp_transaction_id" });
  if (logErr) console.warn("[mp.webhook] payment log upsert failed", sanitizeText(logErr.message));

  if (opts.status === "approved") {
    const { data: prof } = await admin.from("panel_profiles").select("subscription_end,access_status").eq("id", opts.userId).maybeSingle();
    const base = prof?.subscription_end && new Date(prof.subscription_end).getTime() > Date.now() ? new Date(prof.subscription_end) : new Date();
    const end = new Date(base.getTime() + days * 86400000).toISOString();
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
  } else if (opts.status === "paused" || opts.status === "cancelled" || opts.status === "rejected") {
    if (opts.paymentType === "recurring") {
      const profPatch: any = { updated_at: new Date().toISOString(), mp_preapproval_id: String(opts.mpId) };
      if (opts.status !== "paused") profPatch.payment_type = "none";
      await admin.from("panel_profiles").update(profPatch).eq("id", opts.userId);
    }
  }

  const couponCode = await markCheckoutAttempt({
    userId: opts.userId,
    planCode: opts.plan?.code || null,
    mpId: opts.mpId,
    status: opts.status,
  });

  const up = await upsertAppMembership({ ...opts, cfg, couponCode, bonusDays: opts.bonusDays });

  try {
    const baseMeta = {
      mp_id: String(opts.mpId), payment_type: opts.paymentType, amount: opts.amount,
      currency: opts.currency, plan_code: opts.plan?.code || null, plan_id: opts.plan?.id || null,
      coupon_code: couponCode || null, raw_topic: opts.raw?.topic || null, valid_until: validUntil,
    };
    if (opts.status === "approved") {
    await logMembershipEvent({ userId: opts.userId, email: opts.email, eventType: "payment_approved", status: "active", planCode: opts.plan?.code || up?.plan_code || null, planName: opts.plan?.name || null, billingType: opts.paymentType, amount: opts.amount, currency: opts.currency, source: "mp_webhook", note: up?.extended ? "Pago aprobado; vigencia extendida" : "Pago aprobado; acceso activado", metadata: { ...baseMeta, previous_status: up?.previous_status || null, previous_expires_at: up?.previous_expires_at || null, new_expires_at: up?.expires_at || validUntil, extended: !!up?.extended }, dedupeKey: `mp:${opts.paymentType}:${opts.mpId}:approved` });

    try {
      await admin.rpc("grant_referral_reward_on_first_payment", {
        p_referred_user_id: opts.userId,
        p_payment_id: String(opts.mpId),
        p_event_key: `mp:${opts.paymentType}:${opts.mpId}:approved`
      });
    } catch (e: any) {
      console.warn("[fase2] referral reward grant failed", e?.message || e);
    }

    if (up?.plan_changed) {
        await logMembershipEvent({ userId: opts.userId, email: opts.email, eventType: "plan_changed", status: "active", planCode: opts.plan?.code || null, planName: opts.plan?.name || null, billingType: opts.paymentType, amount: opts.amount, currency: opts.currency, source: "mp_webhook", note: `Cambio de plan ${up.previous_plan_code || "?"} -> ${opts.plan?.code || "?"}`, metadata: { ...baseMeta, previous_plan_code: up.previous_plan_code || null }, dedupeKey: `mp:${opts.paymentType}:${opts.mpId}:plan_changed:${opts.plan?.code || "na"}` });
      }
    } else if (opts.status === "paused") {
      await logMembershipEvent({ userId: opts.userId, email: opts.email, eventType: "subscription_paused", status: "paused", planCode: opts.plan?.code || up?.plan_code || null, planName: opts.plan?.name || null, billingType: "recurring", source: "mp_webhook", note: "Débito automático pausado; acceso vigente hasta el vencimiento", metadata: baseMeta, dedupeKey: `mp:preapproval:${opts.mpId}:paused` });
    } else if (opts.status === "rejected" || opts.status === "cancelled") {
      await logMembershipEvent({ userId: opts.userId, email: opts.email, eventType: opts.status === "cancelled" && opts.paymentType === "recurring" ? "subscription_cancelled" : "payment_rejected", status: opts.status, planCode: opts.plan?.code || null, planName: opts.plan?.name || null, billingType: opts.paymentType, amount: opts.amount, currency: opts.currency, source: "mp_webhook", note: `Pago/suscripción ${opts.status}`, metadata: baseMeta, dedupeKey: `mp:${opts.paymentType}:${opts.mpId}:${opts.status}` });
    } else {
      await logMembershipEvent({ userId: opts.userId, email: opts.email, eventType: "payment_pending", status: opts.status, planCode: opts.plan?.code || null, planName: opts.plan?.name || null, billingType: opts.paymentType, amount: opts.amount, currency: opts.currency, source: "mp_webhook", note: "Pago pendiente", metadata: baseMeta, dedupeKey: `mp:${opts.paymentType}:${opts.mpId}:pending` });
    }
  } catch (e: any) {
    console.warn("[mp.webhook] membership event log failed", e?.message || e);
  }
  return up;
}

async function claimEvent(eventKey: string, topic: string, resourceId: string, mpId: string, status: string) {
  const admin = createAdminClient();
  try {
    const { data, error } = await admin.rpc("claim_mp_webhook_event", {
      p_event_key: eventKey,
      p_topic: topic,
      p_resource_id: resourceId,
      p_mp_id: mpId,
      p_status: status,
    });
    if (error) {
      console.warn("[mp.webhook] claim_event unavailable, proceeding without DB idempotency:", error.message);
      return true;
    }
    return Array.isArray(data) ? !!data[0] : !!data;
  } catch (e: any) {
    console.warn("[mp.webhook] claim_event error", e?.message || e);
    return true;
  }
}

async function completeEvent(eventKey: string, result: Record<string, unknown>, error: string | null = null) {
  try {
    const admin = createAdminClient();
    await admin.rpc("complete_mp_webhook_event", { p_event_key: eventKey, p_result: sanitizeMetadata(result) || {}, p_error: sanitizeText(error) });
  } catch {}
}

async function recordFailure(eventKey: string, topic: string, resourceId: string, payload: any, error: string) {
  try {
    const admin = createAdminClient();
    await admin.rpc("record_mp_webhook_failure", { p_event_key: eventKey, p_topic: topic, p_resource_id: resourceId, p_payload: sanitizeMetadata(payload) || {}, p_error: sanitizeText(error) });
  } catch {}
}

export async function processMpNotification(input: { topic: string; id: string; payload?: any }): Promise<WebhookProcessResult> {
  const topic = String(input.topic || "");
  const id = String(input.id || "");
  if (!id) return { ok: true, ignored: "missing_id" };

  const isPayment = topic === "payment" || topic === "payment.created" || topic === "payment.updated" || topic === "payment_event";
  const isPreapproval = topic === "preapproval" || topic === "subscription_preapproval" || topic === "subscription_preapproval.updated";
  if (!isPayment && !isPreapproval) return { ok: true, ignored: "topic" };

  const admin = createAdminClient();
  const mpPath = isPayment ? `/v1/payments/${id}` : `/preapproval/${id}`;
  const resource = await mpGet(mpPath);
  const rawStatus = String(resource?.status || "pending");
  const mpId = String(resource?.id || id);
  const status = mapStatus(rawStatus);
  const eventKey = `mp:${isPayment ? "payment" : "preapproval"}:${mpId}:${rawStatus}`;

  const fresh = await claimEvent(eventKey, topic, id, mpId, rawStatus);
  if (!fresh) {
    await completeEvent(eventKey, { deduped: true });
    return { ok: true, deduped: true, event_key: eventKey };
  }

  try {
    if (isPayment) {
      const externalRef = String(resource?.external_reference || resource?.metadata?.user_id || "");
      if (externalRef.startsWith("deposit:")) {
        const requestId = externalRef.slice("deposit:".length).trim();
        if (!requestId) return { ok: true, ignored: "no_deposit_request", event_key: eventKey };
        const { data: appt, error: apptErr } = await admin
          .from("appointment_requests")
          .select("id,owner,status,deposit_status,approval_status")
          .eq("id", requestId)
          .maybeSingle();
        if (apptErr || !appt?.id) return { ok: true, ignored: "deposit_not_found", event_key: eventKey };

        const now = new Date().toISOString();
        const patch: any = {
          mp_deposit_payment_id: mpId,
          deposit_amount_paid: Number(resource?.transaction_amount || 0) || undefined,
          updated_at: now,
        };
        if (status === "approved") {
          const { data: settings } = await admin.from("booking_settings").select("auto_accept_deposits, auto_accept_bookings").eq("owner", appt.owner).maybeSingle();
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
        if (upErr) throw new Error(`deposit update: ${upErr.message}`);
        if (status === "approved" && patch.status === "confirmed") {
          try {
            const { sendBookingConfirmationEmail } = await import("@/lib/booking-notify");
            await sendBookingConfirmationEmail({ appointmentId: requestId, ownerId: appt.owner });
          } catch {}
        }
        const res = { ok: true, handled: "deposit", auto_accept: patch.status === "confirmed", event_key: eventKey };
        await completeEvent(eventKey, res);
        return res;
      }

      const ref = parseExternalRef(externalRef);
      const userId = ref.userId || String(resource?.metadata?.user_id || "");
      if (!userId) return { ok: true, ignored: "no_user", event_key: eventKey };
      const plan = await resolvePlan(admin, {
        planCode: String(resource?.metadata?.plan_code || ref.planCode || ""),
        planId: String(resource?.metadata?.plan_id || ref.planId || ""),
        fallbackUserId: userId,
      });
      const { data: prof } = await admin.from("panel_profiles").select("email").eq("id", userId).maybeSingle();
      await applyPayment({
        userId,
        email: prof?.email || resource?.payer?.email || "",
        paymentType: "one_time",
        amount: Number(resource?.transaction_amount || 0),
        currency: resource?.currency_id || "ARS",
        status,
        mpId,
        raw: { topic, payment: resource },
        plan,
        bonusDays: Number(resource?.metadata?.bonus_days || 0),
      });
      const res = { ok: true, handled: "payment", plan_code: plan?.code || null, event_key: eventKey };
      await completeEvent(eventKey, res);
      return res;
    }

    const ref = parseExternalRef(resource?.external_reference || "");
    const userId = ref.userId || String(resource?.metadata?.user_id || "");
    if (!userId) return { ok: true, ignored: "no_user", event_key: eventKey };
    const plan = await resolvePlan(admin, {
      planCode: String(resource?.metadata?.plan_code || ref.planCode || ""),
      planId: String(resource?.metadata?.plan_id || ref.planId || ""),
      fallbackUserId: userId,
    });
    const { data: prof } = await admin.from("panel_profiles").select("email").eq("id", userId).maybeSingle();
    const amount = Number(resource?.auto_recurring?.transaction_amount || plan?.price || 0);
    const lifecycleStatus = rawStatus === "paused" ? "paused" : status;
    await applyPayment({
      userId,
      email: prof?.email || resource?.payer_email || "",
      paymentType: "recurring",
      amount,
      currency: resource?.auto_recurring?.currency_id || plan?.currency || "ARS",
      status: lifecycleStatus,
      mpId,
      raw: { topic, preapproval: resource },
      plan,
      bonusDays: Number(resource?.metadata?.bonus_days || 0),
    });
    const res = { ok: true, handled: "preapproval", plan_code: plan?.code || null, event_key: eventKey };
    await completeEvent(eventKey, res);
    return res;
  } catch (e: any) {
    const msg = String(e?.message || e || "webhook_error");
    console.error("[mp.webhook] processing failed", sanitizeText(msg), { topic, id, eventKey });
    await recordFailure(eventKey, topic, id, input.payload || { topic, id }, msg);
    await completeEvent(eventKey, { error: msg }, msg);
    return { ok: false, error: msg, event_key: eventKey };
  }
}

export function webhookSignatureValid(req: Request, resourceId: string) {
  return verifySignature(req, resourceId);
}
