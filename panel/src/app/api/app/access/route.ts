import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig, computeAccess } from "@/lib/auth-profile";
import { getAppSecurityConfig, getClientIp, isAllowedOrigin, isVersionAllowed, logSecurityEvent, rateLimit, rateLimitDistributed } from "@/lib/security";
import { logMembershipEvent } from "@/lib/membership-events";
import { loadFase2Context, normalizeReferralCode } from "@/lib/fase2";

export const runtime = "nodejs";
export const preferredRegion = "gru1";

async function getTrialConfig(admin: any) {
  try {
    const [{ data: app }, { data: cfg }] = await Promise.all([
      admin.from("apps").select("free_trial_enabled,free_trial_days").order("created_at", { ascending: true }).limit(1).maybeSingle(),
      admin.from("panel_membership_config").select("trial_days").eq("id", 1).maybeSingle(),
    ]);
    const daysRaw = Number((cfg as any)?.trial_days ?? (app as any)?.free_trial_days ?? 0);
    const days = Number.isFinite(daysRaw) ? Math.max(0, Math.min(365, Math.floor(daysRaw))) : 0;
    const enabled = (app as any)?.free_trial_enabled === undefined ? days > 0 : Boolean((app as any)?.free_trial_enabled);
    return { enabled, days: enabled ? days : 0 };
  } catch (e: any) {
    console.warn("[app-access] getTrialConfig failed", e?.message || e);
    return { enabled: false, days: 0 };
  }
}

async function resolveDefaultPlan(admin: any) {
  try {
    const { data } = await admin.rpc("resolve_app_membership_plan", { p_user_id: null });
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.id) return row;
  } catch (e: any) {
    console.warn("[app-access] resolve_app_membership_plan fallback", e?.message || e);
  }
  const { data } = await admin
    .from("app_plans")
    .select("id,code,name,max_devices,currency,price")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data || null;
}

async function makeTrialPatch(email: string, source: string, trial: { enabled: boolean; days: number }, admin: any) {
  const now = new Date();
  const plan = await resolveDefaultPlan(admin);
  const base: any = { email, source, updated_at: now.toISOString(), plan_type: plan?.code || "monthly" };
  if (plan) {
    base.plan_id = plan.id;
    base.plan_code = plan.code;
    base.plan_name = plan.name;
    base.max_devices = Math.max(1, Number(plan.max_devices || 1));
    base.currency = plan.currency || "ARS";
  }
  if (trial.enabled && trial.days > 0) {
    const ends = new Date(now.getTime() + trial.days * 86400000).toISOString();
    return { ...base, status: "trial", expires_at: ends, trial_ends_at: ends, paid_at: null, auto_renews: false, billing_type: "trial" };
  }
  return { ...base, status: "pending_payment", expires_at: null, trial_ends_at: null, auto_renews: false };
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-app-version, x-device-id, x-app-key",
  "Access-Control-Max-Age": "86400",
};

function withCors(res: NextResponse) {
  for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v);
  return res;
}

export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET() {
  return withCors(NextResponse.json({ ok: true, route: "/api/app/access" }, { status: 200 }));
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit("app-access:", 120, 60_000);
  if (!rl.ok) return withCors(NextResponse.json({ error: "rate_limited" }, { status: 429 }));
  const origin = isAllowedOrigin(req);
  if (!origin.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "origin_blocked", severity: "warn", metadata: { origin: (origin as any).origin } });
    return withCors(NextResponse.json({ error: "forbidden_origin" }, { status: 403 }));
  }

  const body = await req.json().catch(() => ({} as any));
  const deviceId = String(body?.device_id || req.headers.get("x-device-id") || "");
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : String(body?.access_token || "");
  if (!token) return withCors(NextResponse.json({ error: "missing_session", ok: false, blocked: true, reason: "missing_session", message: "Falta la sesión de la app." }, { status: 401 }));

  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) {
    await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: "invalid_session", severity: "warn", metadata: { device_id: deviceId } });
    return withCors(NextResponse.json({ error: "unauthorized", ok: false, blocked: true, reason: "unauthorized", message: "Sesión vencida o inválida." }, { status: 401 }));
  }
  const user = auth.user;
  const email = String(user.email || "").toLowerCase();

  const cfgSec = await getAppSecurityConfig();
  const rlUser = await rateLimitDistributed(`app-access:user:${user.id}:`, cfgSec.rate_limit_access_per_min, 60);
  if (!rlUser.ok) {
    await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userAgent: req.headers.get("user-agent"), userId: user.id, email, reason: "rate_limited", severity: "warn", metadata: { scope: "user", retry_after_ms: rlUser.retryAfterMs } });
    return withCors(NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil((rlUser.retryAfterMs || 60000) / 1000)) } }));
  }
  if (cfgSec.kill_switch_enabled) {
    return withCors(NextResponse.json({ ok: false, blocked: true, reason: "kill_switch", message: cfgSec.kill_switch_message }, { status: 403 }));
  }
  const ver = String(body?.app_version || req.headers.get("x-app-version") || "");
  if (cfgSec.mandatory_min_version && !isVersionAllowed(ver, cfgSec.mandatory_min_version)) {
    return withCors(NextResponse.json({ ok: false, blocked: true, reason: "update_required",
      min_supported_version: cfgSec.mandatory_min_version,
      update_url: cfgSec.mandatory_update_url,
      message: cfgSec.mandatory_update_message || "NecesitÃ¡s actualizar la app para continuar.",
    }, { status: 426 }));
  }
  if (!isVersionAllowed(ver, cfgSec.min_supported_version)) {
    return withCors(NextResponse.json({ ok: false, blocked: true, reason: "version_blocked", min_supported_version: cfgSec.min_supported_version }, { status: 426 }));
  }

  const cfg = await getMembershipConfig();
  const { data } = await admin.from("panel_profiles").select("*").eq("id", user.id).maybeSingle();
  let profile: any = data || null;
  const ownerEmail = "digitomic1@gmail.com";

  if (!profile && email === ownerEmail) {
    const { payload: fase2 } = await loadFase2Context(admin, user.id, null);
    return withCors(NextResponse.json({
      ok: true, blocked: false, role: "developer", mode: "developer", reason: "owner",
      access: "free_override", access_status: "free_override", app: "aesthetic-studio", email,
      fase2,
    }));
  }

  if (!profile) {
    const now = new Date().toISOString();
    const ins = {
      id: user.id, email, full_name: "", role: "user", access_status: "trial",
      payment_type: "none", subscription_start: now, subscription_end: null,
    };
    const { data: created } = await admin.from("panel_profiles").upsert(ins, { onConflict: "id" }).select("*").single();
    profile = created || null;
  }

  const isDev = profile?.role === "developer" || email === ownerEmail;
  let membership: any = null;
  try {
    const { data: m } = await admin.from("app_memberships").select("*").eq("user_id", user.id).maybeSingle();
    membership = m || null;
    if (!membership) {
      const trial = await getTrialConfig(admin);
      const row = { user_id: user.id, ...(await makeTrialPatch(email, "app_access", trial, admin)) };
      const { data: createdM } = await admin.from("app_memberships").upsert(row, { onConflict: "user_id" }).select("*").single();
      membership = createdM || row;
      await logMembershipEvent({
        userId: user.id,
        email,
        eventType: row.status === "trial" ? "trial_started" : "signup",
        status: row.status,
        planCode: row.plan_type || "monthly",
        source: "app_access",
        note: row.status === "trial" ? "Trial iniciado automÃ¡ticamente por configuraciÃ³n global" : "Usuario creado sin trial (pending_payment)",
        metadata: { trial_days: trial.days, trial_enabled: trial.enabled, expires_at: row.expires_at || null },
        dedupeKey: `app_access:${user.id}:${row.status}`,
      });
    } else if (membership.status === "pending_payment" && membership.expires_at && new Date(membership.expires_at).getTime() > Date.now()) {
      const fixedStatus = membership.paid_at ? "active" : "trial";
      await admin.from("app_memberships").update({ status: fixedStatus, updated_at: new Date().toISOString() }).eq("user_id", user.id);
      membership.status = fixedStatus;
      await logMembershipEvent({ userId: user.id, email, eventType: "signup_trial_repaired", status: fixedStatus, planCode: membership.plan_code, planName: membership.plan_name, source: "app_access", metadata: { previous_status: "pending_payment", expires_at: membership.expires_at } });
    } else if (membership.status === "active" && membership.expires_at && new Date(membership.expires_at).getTime() <= Date.now()) {
      await admin.from("app_memberships").update({ status: "expired", updated_at: new Date().toISOString() }).eq("user_id", user.id);
      membership.status = "expired";
      await logMembershipEvent({ userId: user.id, email, eventType: "access_expired", status: "expired", planCode: membership.plan_code, planName: membership.plan_name, source: "app_access", metadata: { previous_status: "active", expires_at: membership.expires_at } });
    } else if (membership.status === "trial" && membership.expires_at && new Date(membership.expires_at).getTime() <= Date.now()) {
      await admin.from("app_memberships").update({ status: "expired", updated_at: new Date().toISOString() }).eq("user_id", user.id);
      membership.status = "expired";
      await logMembershipEvent({ userId: user.id, email, eventType: "access_expired", status: "expired", planCode: membership.plan_code, planName: membership.plan_name, source: "app_access", metadata: { previous_status: "trial", expires_at: membership.expires_at } });
    }
  } catch {
    // keep panel-only fallback if table missing
  }

  const referralCode = normalizeReferralCode(body?.referral_code || body?.referralCode || null);
  if (referralCode) {
    try {
      const { data: refRes, error: refErr } = await admin.rpc("record_app_referral_signup", {
        p_referred_user_id: user.id,
        p_code: referralCode,
      });
      const r = Array.isArray(refRes) ? refRes[0] : refRes;
      if (refErr || (r && r.ok === false)) {
        console.warn("[fase2] referral attribution skipped", refErr?.message || r?.reason || "unknown");
      }
    } catch (e: any) {
      console.warn("[fase2] referral attribution unavailable", e?.message || e);
    }
  }

  const { payload: fase2 } = await loadFase2Context(admin, user.id, membership);

  if (!isDev && membership) {
    const ok = membership.status === "active" || membership.status === "free_override" || (membership.status === "trial" && !!membership.expires_at && new Date(membership.expires_at).getTime() > Date.now());
    let deviceLimit = Number(membership.max_devices || 1) || 1;
    let deviceCount = 0;
    let deviceBlocked = false;
    let deviceReason: string | null = null;
    if (deviceId) {
      let devRes: any = null;
      try {
        devRes = await admin.rpc("register_app_device", {
          p_device_id: deviceId,
          p_device_kind: String(body?.device_kind || "mobile"),
          p_label: String(body?.device_label || "").slice(0, 80) || null,
          p_platform: String(body?.platform || req.headers.get("x-platform") || "").slice(0, 40) || null,
          p_app_version: ver || null,
          p_user_id: user.id,
        });
      } catch (e: any) {
        devRes = { data: null, error: { message: String(e?.message || "rpc_unavailable") } };
        await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userId: user.id, email, reason: "register_device_rpc_error", severity: "warn", metadata: { error: devRes.error.message } });
      }
      const d = Array.isArray(devRes?.data) ? devRes.data[0] : null;
      if (d) {
        deviceLimit = Number(d.max_devices || 1) || 1;
        deviceCount = Number(d.current_count || 0) || 0;
      }
      if (ok && d && d.ok === false) {
        deviceBlocked = true;
        deviceReason = String(d.reason || "device_blocked");
        await logSecurityEvent({ source: "app", route: "/api/app/access", method: "POST", ip, userId: user.id, email, reason: deviceReason, severity: "warn", metadata: { device_id: deviceId, max_devices: deviceLimit, current_count: deviceCount } });
      }
    }
    const effectiveOk = ok && !deviceBlocked;
    const blocked = !effectiveOk;
    const reason = deviceBlocked ? String(deviceReason) : (membership.status || "pending_payment");
    const allow = effectiveOk;
    if (allow) {
      await admin.from("app_memberships").update({
        last_verified_at: new Date().toISOString(),
        last_verified_device_id: deviceId || null,
        verified_app_version: ver || null,
      }).eq("user_id", user.id);
    }
    return withCors(NextResponse.json({
      ok: allow,
      blocked,
      role: "user",
      mode: "user",
      reason,
      access: reason,
      access_status: membership.status,
      subscription_end: membership.expires_at || null,
      days_left: membership.expires_at ? Math.max(0, Math.ceil((new Date(membership.expires_at).getTime() - Date.now()) / 86400000)) : 0,
      hours_left: membership.expires_at ? Math.max(0, Math.ceil((new Date(membership.expires_at).getTime() - Date.now()) / 3600000)) : 0,
      offline_grace_hours: cfgSec.offline_grace_hours,
      last_verified_at: allow ? new Date().toISOString() : null,
      max_devices: deviceLimit,
      device_count: deviceCount,
      app: "aesthetic-studio",
      email,
      membership_id: membership.id,
      plan_code: membership.plan_code || null,
      plan_name: membership.plan_name || null,
      capabilities: fase2.capabilities,
      fase2,
      message: allow ? "active" : (deviceBlocked ? "device_limit_reached" : (reason === "disabled" ? "disabled" : "pending_payment")),
    }, { status: allow ? 200 : 403 }));
  }

  const access = computeAccess(profile as any, cfg as any);
  const okVal = isDev ? true : access.ok;
  return withCors(NextResponse.json({
    ok: okVal,
    blocked: !okVal,
    role: isDev ? "developer" : "user",
    mode: isDev ? "developer" : "user",
    reason: isDev ? "ok" : access.reason,
    access: access.reason,
    access_status: profile?.access_status || null,
    subscription_end: profile?.subscription_end || null,
    days_left: access.daysLeft,
    hours_left: access.hoursLeft,
    offline_grace_hours: cfgSec.offline_grace_hours,
    update_url: cfgSec.mandatory_update_url,
    app: "aesthetic-studio",
    email,
    capabilities: fase2.capabilities,
    fase2,
    message: isDev ? "developer" : (access.ok ? "active" : (access.reason === "disabled" ? "disabled" : "expired")),
  }, { status: okVal ? 200 : 403 }));
}










