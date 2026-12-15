import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const contentType = req.headers.get("content-type") || "";
  let app_id = "";
  let prompt = "";
  let includeCrashes = true;
  if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData().catch(() => null);
    app_id = String(form?.get("app_id") || "");
    prompt = String(form?.get("prompt") || "").trim();
    includeCrashes = String(form?.get("include_crashes") || "") === "on";
  } else {
    const body = await req.json().catch(() => ({} as any));
    app_id = String((body as any).app_id || "");
    prompt = String((body as any).prompt || "").trim();
    includeCrashes = (body as any).include_crashes !== false;
  }
  if (!app_id || !prompt) return NextResponse.json({ error: "app_id y prompt requeridos" }, { status: 400 });

  const admin = sb();
  const [{ data: app }, { data: crashes }, { data: devices }, { data: releases }] = await Promise.all([
    admin.from("apps").select("name").eq("id", app_id).single(),
    includeCrashes ? admin.from("crash_logs").select("severity,message,stacktrace,screen,app_version,created_at,resolved").eq("app_id", app_id).order("created_at", { ascending: false }).limit(20) : Promise.resolve({ data: [] as any[] }),
    admin.from("devices").select("device_id,role,model,brand,app_version,last_seen_at,is_blocked").eq("app_id", app_id).order("last_seen_at", { ascending: false }).limit(100),
    admin.from("app_releases").select("version,force_update,is_active,published_at").eq("app_id", app_id).order("created_at", { ascending: false }).limit(5),
  ]);

  const context = {
    app: app?.name || app_id,
    devices_total: (devices || []).length,
    devices_online_last2m: (devices || []).filter((d: any) => d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 120000).length,
    devices_inactive_7d: (devices || []).filter((d: any) => !d.last_seen_at || Date.now() - new Date(d.last_seen_at).getTime() > 7*24*3600*1000).map((d: any) => ({ device_id: d.device_id, model: d.model, brand: d.brand, last_seen_at: d.last_seen_at, app_version: d.app_version })),
    releases: releases || [],
    crashes: (crashes || []).map((c: any) => ({ ...c, stacktrace: (c.stacktrace || "").slice(0, 2000) })),
  };

  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "Falta AI_API_KEY en el servidor.", context_preview: { ...context, crashes: `( ${context.crashes.length} crashes )` } }, { status: 400 });
  }

  const system = "Sos un analista senior de telemetría mobile. Respondé en español, claro y accionable. Cuando haya stacktraces, explicá causa raíz probable y proponé fix concreto. Si faltan datos, decilo.";
  const user = `Pregunta: ${prompt}\n\nContexto JSON:\n${JSON.stringify(context).slice(0, 60000)}`;

  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) return NextResponse.json({ ok: false, error: json?.error?.message || `AI HTTP ${r.status}`, raw: json }, { status: 400 });
  const answer = json?.choices?.[0]?.message?.content || "";
  return NextResponse.json({ ok: true, model, answer, context_counts: { devices: context.devices_total, crashes: context.crashes.length } });
}
