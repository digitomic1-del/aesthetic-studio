import { NextResponse } from "next/server";
import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile } from "@/lib/auth-profile";
import { logSecurityEvent } from "@/lib/security";

export const runtime = "nodejs";

const OWNER_EMAIL = (process.env.OWNER_EMAIL || "digitomic1@gmail.com").toLowerCase();
const MAX_APK_BYTES = 200 * 1024 * 1024;

async function resolveUser(req: Request) {
  const byCookie = await getMyProfile();
  if (byCookie.user) return byCookie;
  const auth = req.headers.get("authorization") || "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return byCookie;
  const admin = createAdminClient();
  const { data } = await admin.auth.getUser(token);
  if (!data.user) return byCookie;
  const { data: profile } = await admin.from("panel_profiles").select("*").eq("id", data.user.id).maybeSingle();
  return { user: data.user, profile: (profile as any) ?? null };
}

export async function POST(req: Request) {
  const { user, profile } = await resolveUser(req);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const isDev = (profile as any)?.role === "developer" || String(user.email || "").toLowerCase() === OWNER_EMAIL;
  if (!isDev) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "invalid_form" }, { status: 400 });

  const appId = String(form.get("app_id") || "").trim();
  const version = String(form.get("version") || "").trim();
  const buildRaw = String(form.get("build_number") || "").trim();
  const notes = String(form.get("release_notes") || "").trim();
  const minSupported = String(form.get("min_supported_version") || "").trim();
  const forceUpdate = String(form.get("force_update") || "") === "on" || String(form.get("force_update") || "") === "true";
  const isMandatory = String(form.get("is_mandatory") || "") === "on" || String(form.get("is_mandatory") || "") === "true";
  const environment = String(form.get("environment") || "end_user").trim() === "developer" ? "developer" : "end_user";
  const file = form.get("file");

  if (!appId || !/^[0-9a-f-]{36}$/i.test(appId)) return NextResponse.json({ error: "invalid_app" }, { status: 400 });
  if (!version || !/^[0-9A-Za-z][0-9A-Za-z.\-]{0,40}$/.test(version)) return NextResponse.json({ error: "invalid_version" }, { status: 400 });
  if (!file || typeof file === "string" || typeof (file as any).arrayBuffer !== "function") return NextResponse.json({ error: "missing_apk" }, { status: 400 });

  const fileName = String((file as any).name || "release.apk").replace(/[^0-9A-Za-z._-]/g, "_").slice(-80);
  const contentType = String((file as any).type || "application/octet-stream");
  const bytes = Buffer.from(await (file as any).arrayBuffer());
  if (!bytes.length || bytes.length > MAX_APK_BYTES) return NextResponse.json({ error: "invalid_apk_size" }, { status: 413 });
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) {
    return NextResponse.json({ error: "invalid_apk_format" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: app } = await admin.from("apps").select("id,name,platform").eq("id", appId).maybeSingle();
  if (!app) return NextResponse.json({ error: "app_not_found" }, { status: 404 });

  const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
  const storagePath = `${appId}/${version}-${Date.now()}-${fileName}`;
  const { error: uploadError } = await admin.storage.from("apk-releases").upload(storagePath, bytes, {
    contentType,
    upsert: false,
  });
  if (uploadError) {
    await logSecurityEvent({ source: "panel", route: "/api/app-releases/upload", method: "POST", userId: user.id, email: user.email, reason: "apk_upload_failed", severity: "warn", metadata: { appId, version, error: uploadError.message } });
    return NextResponse.json({ error: "upload_failed", message: uploadError.message }, { status: 500 });
  }

  const { data: publicUrl } = admin.storage.from("apk-releases").getPublicUrl(storagePath);
  const buildNumber = buildRaw ? Number(buildRaw) : null;
  const now = new Date().toISOString();
  const { data: release, error } = await admin.from("app_releases").upsert({
    app_id: appId,
    environment,
    version,
    build_number: buildNumber && Number.isFinite(buildNumber) ? buildNumber : null,
    apk_url: publicUrl.publicUrl,
    storage_path: storagePath,
    file_size: bytes.length,
    checksum,
    uploaded_by: user.id,
    platform: String(app.platform || "android"),
    release_notes: notes,
    changelog: notes,
    force_update: forceUpdate || isMandatory,
    is_mandatory: isMandatory,
    min_supported_version: minSupported || (isMandatory ? version : null),
    is_active: true,
    release_type: "apk",
    published_at: now,
    updated_at: now,
  }, { onConflict: "environment" }).select("*").single();

  if (error) {
    await admin.storage.from("apk-releases").remove([storagePath]);
    return NextResponse.json({ error: "release_failed", message: error.message }, { status: 500 });
  }

  if (isMandatory && environment === "end_user") {
    await admin.from("app_security_config").upsert({
      id: 1,
      mandatory_min_version: version,
      mandatory_update_url: publicUrl.publicUrl,
      mandatory_update_message: notes || `Instalá la versión ${version} para continuar usando la app.`,
      updated_at: now,
      updated_by: user.id,
    });
    await logSecurityEvent({ source: "panel", route: "/api/app-releases/upload", method: "POST", userId: user.id, email: user.email, reason: "mandatory_ota_enabled", severity: "warn", metadata: { appId, version, apk_url: publicUrl.publicUrl } });
  }

  return NextResponse.json({ ok: true, release });
}
