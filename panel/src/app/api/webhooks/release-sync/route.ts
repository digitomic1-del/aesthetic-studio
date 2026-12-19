import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

function equalSecret(a: string, b: string) {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

type Payload = {
  environment?: string;
  version?: string;
  runtime_fingerprint?: string;
  apk_url?: string;
  ota_update_id?: string;
  release_type?: string;
  changelog?: string;
  app_id?: string;
  idempotency_key?: string;
};

export async function POST(req: Request) {
  const secret = process.env.RELEASE_SYNC_SECRET;
  const provided = req.headers.get("x-release-sync-secret") || req.headers.get("x-integration-secret") || "";
  if (!secret || !provided || !equalSecret(provided, secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Payload | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const environment = String(body.environment || "").trim();
  const version = String(body.version || "").trim();
  const runtimeFingerprint = String(body.runtime_fingerprint || "").trim();
  const apkUrl = String(body.apk_url || "").trim();
  const otaUpdateId = String(body.ota_update_id || "").trim();
  const releaseType = String(body.release_type || "").trim().toLowerCase();
  const changelog = String(body.changelog || "").trim();
  const appId = String(body.app_id || "").trim() || null;

  if (environment !== "developer" && environment !== "end_user") {
    return NextResponse.json({ error: "invalid_environment" }, { status: 400 });
  }
  if (releaseType !== "apk" && releaseType !== "ota") {
    return NextResponse.json({ error: "invalid_release_type" }, { status: 400 });
  }
  if (!version || !/^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/.test(version)) {
    return NextResponse.json({ error: "invalid_version" }, { status: 400 });
  }
  if (apkUrl) {
    try {
      const u = new URL(apkUrl);
      if (u.protocol !== "https:" && u.protocol !== "http:") return NextResponse.json({ error: "invalid_apk_url" }, { status: 400 });
    } catch {
      return NextResponse.json({ error: "invalid_apk_url" }, { status: 400 });
    }
  }

  const admin = createAdminClient();
  const idempotencyKey = String(body.idempotency_key || `${environment}:${releaseType}:${version}:${otaUpdateId || runtimeFingerprint || apkUrl}`).slice(0, 200);

  const { data: existingEvent } = await admin
    .from("release_sync_events")
    .select("id, idempotency_key")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existingEvent?.id) {
    return NextResponse.json({ ok: true, duplicate: true, idempotency_key: idempotencyKey });
  }

  const now = new Date().toISOString();
  const row = {
    app_id: appId,
    environment,
    version,
    runtime_fingerprint: runtimeFingerprint || null,
    apk_url: apkUrl || null,
    ota_update_id: otaUpdateId || null,
    release_type: releaseType,
    changelog: changelog || null,
    updated_at: now,
    published_at: now,
    is_active: true,
  };

  const { data: upserted, error } = await admin
    .from("app_releases")
    .upsert(row, { onConflict: "environment" })
    .select("id,environment,version,apk_url,release_type,updated_at")
    .single();

  if (error) {
    return NextResponse.json({ error: "upsert_failed", message: error.message }, { status: 500 });
  }

  await admin.from("release_sync_events").insert({
    idempotency_key: idempotencyKey,
    environment,
    version,
    release_type: releaseType,
    ota_update_id: otaUpdateId || null,
    runtime_fingerprint: runtimeFingerprint || null,
    apk_url: apkUrl || null,
    payload: body,
  }).then(() => undefined, () => undefined);

  return NextResponse.json({ ok: true, release: upserted, idempotency_key: idempotencyKey });
}

