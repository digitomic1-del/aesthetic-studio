import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMyProfile } from "@/lib/auth-profile";
import { logSecurityEvent, rateLimit, getClientIp } from "@/lib/security";

export const runtime = "nodejs";

const ALL = ["github", "vercel", "supabase", "expo", "cloudflare"];
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "digitomic1@gmail.com").toLowerCase();

function config() {
  return JSON.parse(readFileSync(path.join(process.cwd(), "platform.config.json"), "utf8"));
}

export async function GET() {
  const { user, profile } = await getMyProfile();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const isDev = profile?.role === "developer" || String(user.email || "").toLowerCase() === OWNER_EMAIL;
  if (!isDev) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const admin = createAdminClient();
  const { data, error } = await admin.from("integration_sync_runs").select("*").order("created_at", { ascending: false }).limit(30);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ config: config(), runs: data || [] });
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const rl = rateLimit(`integration-sync:${ip || "unknown"}`, 12, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const { user, profile } = await getMyProfile();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const isDev = profile?.role === "developer" || String(user.email || "").toLowerCase() === OWNER_EMAIL;
  if (!isDev) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({} as any));
  const requested: unknown = Array.isArray(body?.platforms) ? body.platforms : ALL;
  const platforms = [...new Set((requested as unknown[]).map(p => String(p)))].filter(p => ALL.includes(p)).slice(0, ALL.length);
  if (!platforms.length) return NextResponse.json({ error: "invalid_platforms" }, { status: 400 });
  const reason = String(body?.reason || "manual").replace(/[^0-9A-Za-z .\-_]/g, " ").slice(0, 120) || "manual";

  const token = process.env.INTEGRATION_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    await logSecurityEvent({ source: "panel", route: "/api/integrations/sync", method: "POST", userId: user.id, email: user.email, reason: "integration_github_token_missing", severity: "warn" });
    return NextResponse.json({ error: "github_token_missing" }, { status: 500 });
  }

  const cfg = config();
  const admin = createAdminClient();
  const { data: run, error: runError } = await admin.from("integration_sync_runs").insert({
    requested_by: user.id,
    reason,
    platforms,
    status: "queued",
    workflow_url: `https://github.com/${cfg.repository}/actions/workflows/sync-platforms.yml`,
    details: { repository: cfg.repository, branch: cfg.branch, requested_via: "panel" },
  }).select("*").single();
  if (runError || !run) return NextResponse.json({ error: runError?.message || "run_failed" }, { status: 500 });

  const dispatch = await fetch(`https://api.github.com/repos/${cfg.repository}/actions/workflows/sync-platforms.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: cfg.branch, inputs: { platforms: platforms.join(","), reason, run_id: run.id } }),
  });

  if (!dispatch.ok) {
    const text = await dispatch.text().catch(() => "");
    await admin.from("integration_sync_runs").update({ status: "failed", details: { error: `github_dispatch_${dispatch.status}`, response: text.slice(0, 2000) } }).eq("id", run.id);
    await logSecurityEvent({ source: "panel", route: "/api/integrations/sync", method: "POST", userId: user.id, email: user.email, reason: "integration_dispatch_failed", severity: "warn", metadata: { status: dispatch.status, run_id: run.id } });
    return NextResponse.json({ error: "dispatch_failed", status: dispatch.status }, { status: 502 });
  }

  await admin.from("integration_sync_runs").update({ status: "dispatched" }).eq("id", run.id);
  return NextResponse.json({ ok: true, run, workflow_url: `https://github.com/${cfg.repository}/actions/runs` });
}
