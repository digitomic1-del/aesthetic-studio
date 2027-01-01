import { NextRequest, NextResponse, after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig } from "@/lib/auth-profile";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, isVersionAllowed, logSecurityEvent, rateLimit, rateLimitByIp, rateLimitDistributed } from "@/lib/security";
import { logMembershipEvent } from "@/lib/membership-events";
import { normalizeReferralCode } from "@/lib/fase2";
import { sanitizeMetadata, sanitizeText } from "@/lib/pii-sanitizer";

export const runtime = "nodejs";
export const preferredRegion = "gru1";

function baseUrl(req: NextRequest) {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

const APP_WEB_ORIGIN = "https://aesthetic-studio-pc.vercel.app";

function safeHttpsOrigin(raw: unknown): string | null {
  const v = String(raw || "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    const allowed = host === "aesthetic-studio-pc.vercel.app" || host === "localhost" || host === "127.0.0.1";
    return allowed ? u.origin : null;
  } catch {
    return null;
  }
}

function checkoutReturnUrls(req: NextRequest, body: any) {
  const site = baseUrl(req);
  const platform = String(body?.platform || body?.return_origin || "").trim().toLowerCase();
  const webOrigin = safeHttpsOrigin(body?.return_origin) || APP_WEB_ORIGIN;
  const isWeb = platform === "web";
  if (isWeb) {
    const q = (status: string) => `${webOrigin}/?mp_status=${encodeURIComponent(status)}&mp_source=checkout`;
    return {
      site,
      backUrls: { success: q("approved"), pending: q("pending"), failure: q("failure") },
      backUrl: q("approved"),
    };
  }
  const q = (status: string) => `${site}/pago-retorno?status=${encodeURIComponent(status)}`;
  return {
    site,
    backUrls: { success: q("approved"), pending: q("pending"), failure: q("failure") },
    backUrl: q("approved"),
  };
}

function err(message: string, status = 400, extra: Record<string, unknown> = {}) {
  const safeMessage = sanitizeText(message) || "checkout_error";
  const safeExtra = (sanitizeMetadata(extra) || {}) as Record<string, unknown>;
  console.error(`[app/checkout error] status=${status} message="${safeMessage}"`, safeExtra);
  return NextResponse.json({ ok: false, error: safeExtra.reason || "checkout_error", message: safeMessage, ...safeExtra }, { status });
}

function planDurationDays(plan: any, cfg: any) {
  const n = Number(plan?.duration_days ?? cfg?.billing_cycle_days ?? 30);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30;
}

async function attributeReferral(admin: any, userId: string, raw: unknown) {
  const code = normalizeReferralCode(raw);
  if (!code) return null;
  try {
    const { data: refRes, error: refErr } = await admin.rpc("record_app_referral_signup", {
      p_referred_user_id: userId,
      p_code: code,
    });
    const r = Array.isArray(refRes) ? refRes[0] : refRes;
    if (refErr || (r && r.ok === false)) {
      console.warn("[fase2] referral checkout attribution skipped", refErr?.message || r?.reason || "unknown");
      return null;
    }
    return code;
  } catch (e: any) {
    console.warn("[fase2] referral checkout attribution unavailable", e?.message || e);
    return null;
  }
}

export async function OPTIONS() {
  return NextResponse.json({}, { status: 200, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, x-app-version, x-device-id, x-app-key" } });
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = rateLimit("app-checkout:", 30, 60_000);
  if (!rl.ok) return err("Demasiados intentos. Esperá un momento y reintentá.", 429);
  const rlIp = rateLimitByIp(req, "app-checkout", 20, 60_000);
  if (!rlIp.ok) return NextResponse.json({ ok: false, error: "Demasiados intentos desde esta red. Esperá y reintentá." }, { status: 429, headers: { "Retry-After": String(Math.ceil((rlIp.retryAfterMs || 60000) / 1000)) } });
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/checkout", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn" });
    return err("Origen no permitido.", 403);
  }

  const body = await req.json().catch(() => ({} as any));
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : String(body?.access_token || "");
  if (!token) return err("Sesión vencida. Iniciá sesión de nuevo.", 401, { reason: "missing_session" });

  const admin = createAdminClient();
  const planCodeRaw = String(body?.plan_code || body?.planCode || "").trim() || null;
  const type = body?.type === "recurring" ? "recurring" : "one_time";

  // Wave 1 Promise.all: auth, security config, membership config, and plan query concurrently
  const [authRes, cfgSec, cfg, planRes] = await Promise.all([
    admin.auth.getUser(token),
    getAppSecurityConfig(),
    getMembershipConfig(),
    planCodeRaw
      ? admin.from("app_plans").select("id,code,name,price,currency,is_active,sort_order,max_devices,duration_days").eq("code", planCodeRaw).maybeSingle()
      : admin.from("app_plans").select("id,code,name,price,currency,is_active,sort_order,max_devices,duration_days").eq("is_active", true).order("sort_order", { ascending: true }).order("price", { ascending: true }).limit(1).maybeSingle()
  ]);

  const { data: auth, error: authError } = authRes;
  if (authError || !auth.user) return err("Sesión inválida o vencida. Iniciá sesión de nuevo.", 401, { reason: "unauthorized" });
  const user = auth.user;
  const email = String(user.email || "");

  if (cfgSec.kill_switch_enabled) return err("Servicio temporalmente bloqueado por seguridad.", 403, { reason: "kill_switch" });
  const ver = String(body?.app_version || req.headers.get("x-app-version") || "");
  if (!isVersionAllowed(ver, cfgSec.min_supported_version)) return err("Necesitás actualizar la app para continuar.", 426, { reason: "version_blocked" });

  const plan = planRes.data || null;
  if (planCodeRaw) {
    if (!plan) return err(`El plan seleccionado no existe (${planCodeRaw}).`, 400, { reason: "plan_not_found" });
    if (plan.is_active === false) return err("El plan seleccionado no está activo.", 400, { reason: "plan_inactive" });
  }
  if (!plan) return err("No hay planes activos configurados en el sistema.", 400, { reason: "plan_not_found" });

  const couponRaw = String(body?.coupon_code || body?.couponCode || "").trim();

  // Wave 2 Promise.all: rate limit, referral attribution, active membership prefetch, and coupon validation concurrently
  const [rlUser, referralCode, memRes, couponRowsRes] = await Promise.all([
    rateLimitDistributed(`app-checkout:user:${user.id}:`, cfgSec.rate_limit_checkout_per_min, 60),
    attributeReferral(admin, user.id, body?.referral_code || body?.referralCode || null),
    admin.from("app_memberships").select("status,expires_at").eq("user_id", user.id).maybeSingle(),
    couponRaw ? admin.rpc("validate_app_coupon", { p_code: couponRaw, p_plan_code: plan?.code || planCodeRaw || null }) : Promise.resolve({ data: null, error: null })
  ]);

  if (!rlUser.ok) {
    after(async () => {
      try {
        await logSecurityEvent({ source: "app", route: "/api/app/checkout", method: "POST", ip, userId: user.id, email, reason: "rate_limited", severity: "warn", metadata: { scope: "user", retry_after_ms: rlUser.retryAfterMs } });
      } catch (e: any) { console.warn("[app/checkout] security audit log failed", e?.message || e); }
    });
    return err("Demasiados intentos de pago. Esperá un momento y reintentá.", 429, { reason: "rate_limited" });
  }

  const amount = Number(plan?.price ?? 0);
  const currency = String(plan?.currency || cfg.currency || "ARS");
  const planName = String(plan?.name || "Membresía");
  const planId = plan?.id ? String(plan.id) : null;
  const durationDays = planDurationDays(plan, cfg);
  if (!Number.isFinite(amount) || amount <= 0) return err("El precio del plan es inválido. Configuralo en AppCommand Center > Planes.", 400, { reason: "invalid_amount" });

  let coupon: any = null;
  let finalAmount = amount;
  if (couponRaw) {
    const couponErr = couponRowsRes.error;
    const couponRows = couponRowsRes.data;
    if (couponErr || !Array.isArray(couponRows) || !couponRows[0]?.ok) {
      return err(`El cupón no es válido (${String(couponRows?.[0]?.reason || "invalid_coupon")}).`, 400, { reason: "invalid_coupon", coupon_reason: String(couponRows?.[0]?.reason || "invalid_coupon") });
    }
    coupon = couponRows[0];
    const pct = Math.max(0, Math.min(100, Number(coupon.discount_percent || 0)));
    const fixed = Math.max(0, Number(coupon.discount_amount || 0));
    finalAmount = Math.round(Math.max(0, amount * (1 - pct / 100) - fixed) * 100) / 100;
    if (finalAmount <= 0) return err("El cupón cubre el total del plan. Contactá al administrador para activar tu acceso.", 400, { reason: "coupon_full_discount" });
  }

  const mpToken = process.env.MP_ACCESS_TOKEN;
  if (!mpToken) {
    console.error("[app/checkout] missing MP_ACCESS_TOKEN");
    return err("Mercado Pago no está configurado en el servidor (falta MP_ACCESS_TOKEN).", 500, { reason: "mp_not_configured" });
  }

  const { backUrls, backUrl } = checkoutReturnUrls(req, body);
  const externalReference = `appm:${user.id}:${String(plan?.code || planCodeRaw || "plan")}:${String(planId || "")}`;

  try {
    if (type === "recurring") {
      if (!cfg.allow_recurring_subscription) return err("El débito automático está deshabilitado por el administrador.", 400, { reason: "recurring_disabled" });
      const payload = {
        reason: `Membres��a ${planName} - Aesthetic Studio`,
        auto_recurring: { frequency: durationDays, frequency_type: "days", transaction_amount: finalAmount, currency_id: currency },
        back_url: backUrl,
        notification_url: `${baseUrl(req)}/api/mp/webhook`,
        payer_email: email,
        external_reference: externalReference,
        status: "pending",
        metadata: { user_id: user.id, kind: "recurring", app: "aesthetic-studio", plan_code: plan?.code || planCodeRaw, plan_id: planId, plan_name: planName, duration_days: durationDays, billing_period: "monthly", coupon_code: coupon?.code || null, coupon_discount: coupon ? amount - finalAmount : 0, bonus_days: Number(coupon?.bonus_days || 0), referral_code: referralCode },
      };
      const r = await fetch("https://api.mercadopago.com/preapproval", {
        method: "POST",
        headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await r.json().catch(() => ({} as any));
      if (!r.ok) {
        console.error("[app/checkout] MP preapproval error", r.status, sanitizeMetadata(j));
        const msg = j?.message || j?.error || (Array.isArray(j?.cause) ? j.cause.map((c: any) => c?.description || c?.code).filter(Boolean).join("; ") : "") || `MP error ${r.status}`;
        return err(`Mercado Pago rechazó la suscripción: ${msg}`, 400, { reason: "mp_preapproval_error", mp_status: r.status });
      }
      const init = j.init_point || j.sandbox_init_point;
      if (!init) return err("Mercado Pago no devolvió link de pago (init_point).", 502, { reason: "missing_init_point" });

      const existingMem = memRes.data;
      const existingActive = existingMem?.status === "active" && (!existingMem.expires_at || new Date(existingMem.expires_at).getTime() > Date.now());

      await Promise.all([
        admin.from("panel_profiles").update({ mp_preapproval_id: String(j.id || ""), updated_at: new Date().toISOString() }).eq("id", user.id),
        admin.from("app_memberships").upsert({
          user_id: user.id, email, mp_preapproval_id: String(j.id || ""),
          status: existingActive ? "active" : "pending_payment",
          plan_type: "recurring", billing_type: "recurring",
          plan_code: plan?.code || planCodeRaw, plan_id: planId, plan_name: planName,
          amount, amount_paid: finalAmount, currency, auto_renews: true,
          payment_provider: "mercadopago", updated_at: new Date().toISOString()
        }, { onConflict: "user_id" }).then(({ error }) => {
          if (error) {
            return admin.from("app_memberships").upsert({
              user_id: user.id, email,
              status: existingActive ? "active" : "pending_payment",
              plan_type: "monthly", amount, currency, auto_renews: true,
              payment_provider: "mercadopago", updated_at: new Date().toISOString()
            }, { onConflict: "user_id" }).then(({ error: err2 }) => {
              if (err2) console.error('[app/checkout] upsert membership failed', sanitizeText(err2.message));
            });
          }
        })
      ]);

      after(async () => {
        try {
          await Promise.allSettled([
            admin.from("app_checkout_attempts").insert({ user_id: user.id, plan_code: plan?.code || planCodeRaw || null, plan_id: planId, billing_type: "recurring", coupon_code: coupon?.code || null, referral_code: referralCode, amount: finalAmount, currency, mp_ref: String(j.id || ""), status: "initiated" }),
            logMembershipEvent({ userId: user.id, email, eventType: "checkout_created", status: "pending_payment", planCode: plan?.code || planCodeRaw || null, planName, billingType: "recurring", amount: finalAmount, currency, source: "app_checkout", metadata: { mp_id: String(j.id || ""), duration_days: durationDays, coupon_code: coupon?.code || null, referral_code: referralCode }, dedupeKey: `checkout:recurring:${String(j.id || "")}` })
          ]);
        } catch (e: any) {
          console.warn("[app/checkout] background log failed", e?.message || e);
        }
      });

      return NextResponse.json({ ok: true, url: init, id: j.id || null, type, plan_code: plan?.code || planCodeRaw, referral_code: referralCode });
    }

    if (!cfg.allow_one_time_payment) return err("El pago único está deshabilitado por el administrador.", 400, { reason: "one_time_disabled" });
    const payload = {
      items: [{ id: plan?.code || planCodeRaw || "membership-1m", title: `Membres��a ${planName} - Aesthetic Studio (${durationDays} d��as)`, quantity: 1, unit_price: finalAmount, currency_id: currency }],
      payer: email ? { email } : undefined,
      external_reference: externalReference,
      back_urls: backUrls,
      auto_return: "approved",
      notification_url: `${baseUrl(req)}/api/mp/webhook`,
      statement_descriptor: "AESTHETICSTUDIO",
      metadata: { user_id: user.id, kind: "one_time", app: "aesthetic-studio", plan_code: plan?.code || planCodeRaw, plan_id: planId, plan_name: planName, duration_days: durationDays, billing_period: "monthly", coupon_code: coupon?.code || null, coupon_discount: coupon ? amount - finalAmount : 0, bonus_days: Number(coupon?.bonus_days || 0), referral_code: referralCode },
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({} as any));
    if (!r.ok) {
      console.error("[app/checkout] MP preference error", r.status, sanitizeMetadata(j));
      const msg = j?.message || j?.error || (Array.isArray(j?.cause) ? j.cause.map((c: any) => c?.description || c?.code).filter(Boolean).join("; ") : "") || `MP error ${r.status}`;
      return err(`Mercado Pago rechazó el pago: ${msg}`, 400, { reason: "mp_preference_error", mp_status: r.status });
    }
    const init = j.init_point || j.sandbox_init_point;
    if (!init) return err("Mercado Pago no devolvió link de pago (init_point).", 502, { reason: "missing_init_point" });

    const existingMem2 = memRes.data;
    const existingActive2 = existingMem2?.status === "active" && (!existingMem2.expires_at || new Date(existingMem2.expires_at).getTime() > Date.now());

    const up2Res = await admin.from("app_memberships").upsert({
      user_id: user.id, email,
      status: existingActive2 ? "active" : "pending_payment",
      plan_type: "one_time", billing_type: "one_time",
      plan_code: plan?.code || planCodeRaw, plan_id: planId, plan_name: planName,
      amount, amount_paid: finalAmount, currency, auto_renews: false,
      payment_provider: "mercadopago", updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });

    if (up2Res.error) {
      const fallbackUp = await admin.from("app_memberships").upsert({
        user_id: user.id, email,
        status: existingActive2 ? "active" : "pending_payment",
        plan_type: "monthly", amount, currency, auto_renews: false,
        payment_provider: "mercadopago", updated_at: new Date().toISOString()
      }, { onConflict: "user_id" });
      if (fallbackUp.error) console.error('[app/checkout] upsert membership failed', sanitizeText(fallbackUp.error.message));
    }

    after(async () => {
      try {
        await Promise.allSettled([
          admin.from("app_checkout_attempts").insert({ user_id: user.id, plan_code: plan?.code || planCodeRaw || null, plan_id: planId, billing_type: "one_time", coupon_code: coupon?.code || null, referral_code: referralCode, amount: finalAmount, currency, mp_ref: String(j.id || ""), status: "initiated" }),
          logMembershipEvent({ userId: user.id, email, eventType: "checkout_created", status: "pending_payment", planCode: plan?.code || planCodeRaw || null, planName, billingType: "one_time", amount: finalAmount, currency, source: "app_checkout", metadata: { mp_id: String(j.id || ""), duration_days: durationDays, coupon_code: coupon?.code || null, referral_code: referralCode }, dedupeKey: `checkout:one_time:${String(j.id || "")}` })
        ]);
      } catch (e: any) {
        console.warn("[app/checkout] background log failed", e?.message || e);
      }
    });

    return NextResponse.json({ ok: true, url: init, id: j.id || null, type, plan_code: plan?.code || planCodeRaw, final_amount: finalAmount, referral_code: referralCode });
  } catch (e: any) {
    console.error("[app/checkout] unexpected", sanitizeText(e?.message || String(e)));
    return err("Error inesperado al iniciar el pago.", 500, { reason: "checkout_error" });
  }
}
