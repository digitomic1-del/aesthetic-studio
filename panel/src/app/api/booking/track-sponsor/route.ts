import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rl = rateLimitByIp(req, "sponsor-click", 60, 60_000);
  if (!rl.ok) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }
  let body: any = {};
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const slug = String(body?.slug || "").trim().toLowerCase();
  const appId = String(body?.app_id || "").trim();
  if (!/^[a-z0-9-]{6,64}$/.test(slug) && !/^[0-9a-f-]{36}$/i.test(appId)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("track_sponsor_click", {
      p_app_id: /^[0-9a-f-]{36}$/i.test(appId) ? appId : null,
      p_slug: /^[a-z0-9-]{6,64}$/.test(slug) ? slug : null,
    });
    if (error) return NextResponse.json({ ok: false }, { status: 502 });
    return NextResponse.json({ ok: true, clicks: Number(data || 0) });
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
