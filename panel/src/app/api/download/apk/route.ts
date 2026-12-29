import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type ReleaseRow = {
  version: string | null;
  apk_url: string | null;
  is_active: boolean | null;
  environment: string | null;
  platform: string | null;
};

function buildFileName(version: unknown): string {
  const clean = String(version || "1.3.0")
    .trim()
    .replace(/^v/i, "")
    .replace(/[^0-9A-Za-z._-]/g, "") || "1.3.0";
  return `Aesthetic-Studio-v${clean}.apk`;
}

async function resolveActiveRelease(): Promise<ReleaseRow | null> {
  const admin = createAdminClient();
  const base = admin
    .from("app_releases")
    .select("version, apk_url, is_active, environment, platform")
    .eq("platform", "android")
    .eq("is_active", true)
    .order("published_at", { ascending: false })
    .order("created_at", { ascending: false });

  const endUser = await base.eq("environment", "end_user").limit(1).maybeSingle();
  if (endUser.error) throw new Error(`Error consultando app_releases: ${endUser.error.message}`);
  if (endUser.data?.apk_url) return endUser.data as ReleaseRow;

  const fallback = await admin
    .from("app_releases")
    .select("version, apk_url, is_active, environment, platform")
    .eq("is_active", true)
    .not("apk_url", "is", null)
    .order("published_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (fallback.error) throw new Error(`Error consultando app_releases (fallback): ${fallback.error.message}`);
  return (fallback.data as ReleaseRow | null) ?? null;
}

async function handleDownload(method: "GET" | "HEAD"): Promise<Response> {
  let release: ReleaseRow | null = null;
  try {
    release = await resolveActiveRelease();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error desconocido consultando app_releases";
    return Response.json({ ok: false, error: "release_lookup_failed", message: msg }, { status: 500 });
  }

  const apkUrl = String(release?.apk_url || "").trim();
  if (!apkUrl.startsWith("https://")) {
    return Response.json({ ok: false, error: "no_active_apk_url" }, { status: 404 });
  }

  const fileName = buildFileName(release?.version);

  let upstream: globalThis.Response;
  try {
    upstream = await fetch(apkUrl, {
      method,
      redirect: "follow",
      cache: "no-store",
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error de red al contactar el origen del APK";
    return Response.json({ ok: false, error: "apk_upstream_fetch_failed", message: msg }, { status: 502 });
  }

  if (!upstream.ok || (method === "GET" && !upstream.body)) {
    return Response.json(
      { ok: false, error: "apk_upstream_unavailable", upstreamStatus: upstream.status },
      { status: 502 },
    );
  }

  const headers = new Headers();
  headers.set("Content-Type", "application/vnd.android.package-archive");
  headers.set("Content-Disposition", `attachment; filename="${fileName}"`);
  const contentLength = upstream.headers.get("content-length");
  const contentEncoding = upstream.headers.get("content-encoding");
  if (contentLength && (!contentEncoding || contentEncoding.toLowerCase() === "identity")) {
    headers.set("Content-Length", contentLength);
  }
  headers.set("Cache-Control", "public, max-age=60, s-maxage=60");

  return new Response(method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers,
  });
}

export async function GET() {
  return handleDownload("GET");
}

export async function HEAD() {
  return handleDownload("HEAD");
}
