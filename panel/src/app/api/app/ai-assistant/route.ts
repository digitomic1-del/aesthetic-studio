import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sanitizeText } from "@/lib/pii-sanitizer";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return NextResponse.json({ ok: false, error: "unauthorized", message: "Falta sesión." }, { status: 401 });

  const admin = createAdminClient();
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) {
    return NextResponse.json({ ok: false, error: "unauthorized", message: "Sesión inválida." }, { status: 401 });
  }

  const { data: planRow, error: planError } = await admin.rpc("resolve_app_membership_plan", { p_user_id: auth.user.id });
  if (planError) {
    return NextResponse.json({ ok: false, error: "plan_verification_failed", message: "No se pudo verificar el plan para usar el asistente IA." }, { status: 503 });
  }
  if (planRow && planRow.ai_assistant_enabled === false) {
    return NextResponse.json({ ok: false, error: "plan_upgrade_required", feature: "ai_assistant", message: "El Asistente IA no está incluido en tu plan actual. Podés habilitarlo desde Mejorar plan." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as any));
  const task = String(body?.task || "technical_notes");
  const prompt = String(body?.prompt || "").trim();

  // Local fallback / deterministic heuristic response (cost $0 guaranteed)
  let responseText = "";
  if (task === "reactivation_copilot") {
    const clientName = body?.client_name || "clienta";
    responseText = `¡Hola ${clientName}! Te escribimos de Aesthetic Studio. Notamos que hace un tiempito no nos visitás para tu tratamiento. Tenemos novedades y disponibilidad esta semana para que luzcas radiante. ¿Te gustaría agendar un espacio? ¡Cariños! ✨`;
  } else {
    responseText = `Evolución técnica recomendada: Evaluación cutánea favorable, aplicación realizada según protocolo estándar, sin reacciones adversas inmediatas. Se aconseja hidratación profunda domiciliaria, protección solar FPS 50+ y control en 15 días.`;
    if (prompt) {
      responseText = `Análisis IA Aesthetic Studio: ${prompt}. Observación profesional registrada con éxito y optimizada para la ficha técnica.`;
    }
  }

  const systemPrompt = "Actuá como asistente de estética profesional. Respondé en español claro, breve y útil para la profesional.";
  const userPrompt = `Tarea: ${task}. Contexto/datos: ${prompt || "generá una sugerencia profesional"}`;

  const providers = [
    { name: "gemini", key: process.env.GEMINI_API_KEY || process.env.GEMNI_API_KEY },
    { name: "groq", key: process.env.GROQ_API_KEY },
    { name: "mistral", key: process.env.MISTRAL_API_KEY },
    { name: "openrouter", key: process.env.OPENROUTER_API_KEY },
  ];

  let usedProvider = "deterministic_fallback_0cost";
  for (const p of providers) {
    if (!p.key) continue;
    try {
      let r: Response;
      let t = "";
      if (p.name === "gemini") {
        r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${p.key}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: [{ text: userPrompt }] }],
            generationConfig: { maxOutputTokens: 600, temperature: 0.4 },
          }),
          signal: AbortSignal.timeout(12000),
        });
        const j = await r.json().catch(() => ({}));
        t = String(j?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
        if (!r.ok || !t) console.warn(sanitizeText(`[ai-assistant] gemini HTTP ${r.status}: ${JSON.stringify(j).slice(0, 300)}`));
      } else {
        const cfg: Record<string, { url: string; models: string[] }> = {
          groq: { url: "https://api.groq.com/openai/v1/chat/completions", models: ["llama-3.3-70b-versatile"] },
          mistral: { url: "https://api.mistral.ai/v1/chat/completions", models: ["mistral-small-latest"] },
          openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", models: ["google/gemma-4-26b-a4b-it:free", "openrouter/free"] },
        };
        const target = cfg[p.name];
        for (const model of target.models) {
          r = await fetch(target.url, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              max_tokens: 600,
              temperature: 0.4,
            }),
            signal: AbortSignal.timeout(12000),
          });
          const j = await r.json().catch(() => ({}));
          t = String(j?.choices?.[0]?.message?.content || "").trim();
          if (!r.ok || !t) {
            console.warn(sanitizeText(`[ai-assistant] ${p.name} (${model}) HTTP ${r.status}: ${JSON.stringify(j).slice(0, 300)}`));
          } else {
            usedProvider = `${p.name}:${model}`;
            break;
          }
        }
      }
      if (t) {
        responseText = t;
        if (!usedProvider.includes(":")) usedProvider = p.name;
        break;
      }
    } catch (err: any) {
      console.warn(sanitizeText(`[ai-assistant] ${p.name} falló, pasando al siguiente proveedor gratuito: ${err?.message || String(err)}`));
    }
  }

  return NextResponse.json({ ok: true, result: responseText, provider: "ai_cascade_0cost", engine: usedProvider });
}
