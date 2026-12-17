import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireDeveloper } from "@/lib/auth-profile";
import { getClientIp, logSecurityEvent, rateLimit } from "@/lib/security";

// Endpoint server-side para análisis IA. No expone la API key al browser.
// Configurar en entorno del servidor: AI_API_KEY, AI_BASE_URL (opcional), AI_MODEL (opcional).
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = rateLimit(`ai:${ip || "unknown"}`, 20, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    await requireDeveloper();
  } catch (e: any) {
    const msg = String(e?.message || "");
    await logSecurityEvent({ source: "panel", route: "/api/ai", method: "POST", ip, userAgent: req.headers.get("user-agent"), reason: msg.includes("No autenticado") ? "unauthorized_ai_access" : "forbidden_ai_access", severity: "warn" });
    return NextResponse.json({ error: msg.includes("No autenticado") ? "unauthorized" : "forbidden" }, { status: msg.includes("No autenticado") ? 401 : 403 });
  }
  const form = await req.formData();
  const appId = String(form.get("app_id") || "");
  const prompt = String(form.get("prompt") || "").slice(0, 8000);
  const includeCrashes = String(form.get("include_crashes") || "") === "on";
  if (!appId || !prompt) return NextResponse.json({ error: "app_id y prompt requeridos" }, { status: 400 });

  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  if (!apiKey) return NextResponse.json({ error: "Falta AI_API_KEY en el servidor" }, { status: 400 });

  const admin = createAdminClient();
  let context = "";
  if (includeCrashes) {
    const { data } = await admin
      .from("crash_logs")
      .select("severity,message,stacktrace,screen,app_version,created_at,resolved")
      .eq("app_id", appId)
      .order("created_at", { ascending: false })
      .limit(15);
    context = `\n\nCRASHES RECIENTES (JSON):\n${JSON.stringify(data || [], null, 2)}`;
  }

  const system = "Sos un analista senior de calidad mobile. Respondé en español, concreto y accionable. Si hay stacktraces, identificá causa probable, impacto y fix sugerido. Si faltan datos, decilo.";
  const body = {
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: `${prompt}${context}` },
    ],
    temperature: 0.2,
  };

  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) return NextResponse.json({ error: "Error del proveedor IA", detail: raw.slice(0, 2000) }, { status: 502 });
  let parsed: any = null;
  try { parsed = JSON.parse(raw); } catch { /* noop */ }
  const answer = parsed?.choices?.[0]?.message?.content || raw;
  return NextResponse.json({ ok: true, model, answer });
}
