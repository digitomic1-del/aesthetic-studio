import "server-only";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { maskEmail, sanitizeMetadata, sanitizeText } from "@/lib/pii-sanitizer";

type LogInput = {
  source: "panel" | "aesthetic-api" | "app";
  route?: string;
  method?: string;
  ip?: string | null;
  userAgent?: string | null;
  userId?: string | null;
  email?: string | null;
  reason: string;
  severity?: "info" | "warn" | "critical";
  metadata?: Record<string, unknown>;
};

const buckets = new Map<string, { count: number; reset: number }>();

export async function logSecurityEvent(input: LogInput) {
  try {
    const admin = createAdminClient();
    await admin.from("panel_security_audit_logs").insert({
      source: input.source,
      route: input.route || null,
      method: input.method || null,
      ip: input.ip || null,
      user_agent: sanitizeText(input.userAgent),
      user_id: input.userId || null,
      email: input.email ? maskEmail(input.email) : null,
      reason: sanitizeText(input.reason) || "security_event",
      severity: input.severity || "warn",
      metadata: sanitizeMetadata(input.metadata) || {},
    });
  } catch {
    // never break request flow because of audit logging
  }
}

export function getClientIp(req: Request) {
  const h = req.headers;
  return (h.get("x-forwarded-for") || h.get("x-real-ip") || "").split(",")[0].trim() || null;
}

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) {
      if (now > v.reset) buckets.delete(k);
    }
  }
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }
  b.count += 1;
  if (b.count > limit) return { ok: false, remaining: 0, retryAfterMs: b.reset - now };
  return { ok: true, remaining: limit - b.count };
}

export function rateLimitByIp(req: Request, scope: string, limit: number, windowMs: number) {
  const ip = getClientIp(req) || "unknown";
  const result = rateLimit(`${scope}:${ip}:`, limit, windowMs);
  return { ...result, ip };
}

export async function rateLimitDistributed(key: string, limit: number, windowSeconds = 60) {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_app_rate_limit", {
      p_bucket_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0] as { ok: boolean; remaining: number; retry_after_seconds: number };
      return { ok: !!row.ok, remaining: Number(row.remaining || 0), retryAfterMs: Number(row.retry_after_seconds || 0) * 1000 };
    }
  } catch (e: any) {
    console.warn("[security] distributed rate limit fallback:", e?.message || e);
  }
  return rateLimit(key, limit, windowSeconds * 1000);
}

export async function getAppSecurityConfig() {
  const fallback = {
    min_supported_version: "1.0.0",
    kill_switch_enabled: false,
    kill_switch_message: "Servicio temporalmente bloqueado por seguridad.",
    mandatory_min_version: null as string | null,
    mandatory_update_url: null as string | null,
    mandatory_update_message: null as string | null,
    offline_grace_hours: 72,
    rate_limit_access_per_min: 60,
    rate_limit_checkout_per_min: 10,
    webhook_retry_max: 5,
  };
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("app_security_config").select("*").eq("id", 1).maybeSingle();
    return {
      min_supported_version: String(data?.min_supported_version || "1.0.0"),
      kill_switch_enabled: Boolean(data?.kill_switch_enabled),
      kill_switch_message: String(data?.kill_switch_message || "Servicio temporalmente bloqueado por seguridad."),
      mandatory_min_version: data?.mandatory_min_version ? String(data.mandatory_min_version) : null,
      mandatory_update_url: data?.mandatory_update_url ? String(data.mandatory_update_url) : null,
      mandatory_update_message: data?.mandatory_update_message ? String(data.mandatory_update_message) : null,
      offline_grace_hours: Math.max(1, Math.min(720, Number(data?.offline_grace_hours ?? 72) || 72)),
      rate_limit_access_per_min: Math.max(1, Math.min(1000, Number(data?.rate_limit_access_per_min ?? 60) || 60)),
      rate_limit_checkout_per_min: Math.max(1, Math.min(200, Number(data?.rate_limit_checkout_per_min ?? 10) || 10)),
      webhook_retry_max: Math.max(1, Math.min(20, Number(data?.webhook_retry_max ?? 5) || 5)),
    };
  } catch {
    return fallback;
  }
}

function cmpVer(a: string, b: string) {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0; const db = pb[i] || 0;
    if (da > db) return 1; if (da < db) return -1;
  }
  return 0;
}

export function isVersionAllowed(current: string | null | undefined, min: string) {
  if (!current) return false;
  return cmpVer(String(current), min) >= 0;
}

export function isAllowedOrigin(req: Request) {
  const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  if (allowed.length === 0) return { ok: true, skipped: true as const };
  const origin = (req.headers.get("origin") || "").trim();
  if (!origin) return { ok: true, skipped: true as const }; // native app/server-to-server often no Origin
  return { ok: allowed.includes(origin), skipped: false as const, origin };
}

export function verifyAppSignatureHeaders(req: Request) {
  const secret = process.env.APP_SIGNATURE_SECRET;
  if (!secret) return { ok: true, skipped: true as const };
  const sig = (req.headers.get("x-app-signature") || "").trim();
  const ts = (req.headers.get("x-app-timestamp") || "").trim();
  const version = (req.headers.get("x-app-version") || "").trim();
  const device = (req.headers.get("x-device-id") || "").trim();
  if (!sig || !ts || !version) return { ok: false as const, reason: "missing_signature_headers" };
  const n = Number(ts);
  if (!Number.isFinite(n) || Math.abs(Date.now() - n) > 60_000) return { ok: false as const, reason: "stale_or_invalid_timestamp" };
  const payload = `${ts}.${version}.${device}`;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  return { ok: ok as boolean, reason: ok ? "ok" : "invalid_signature", version, ts };
}
