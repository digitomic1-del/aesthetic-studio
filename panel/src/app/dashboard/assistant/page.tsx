import { getVisibleApps } from "@/lib/app-data";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const access = await getAccessState();
  const preview = await getPreviewMode();
  const isDev = access.profile?.role === "developer" && preview !== "user";
  if (!isDev) return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;
  const sp = await searchParams;
  const { apps, supabase } = await getVisibleApps();
  const appId = sp.app || apps?.[0]?.id || "";
  const { data: crashes } = appId ? await supabase.from("crash_logs").select("id,app_version,severity,message,stacktrace,screen,created_at,resolved").eq("app_id", appId).order("created_at", { ascending: false }).limit(20) : { data: [] as any[] };
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Asistente IA</h1>
        <p className="text-sm text-muted">Analiza crashes y consulta métricas en lenguaje natural. Configurá <code>AI_API_KEY</code> en el servidor.</p>
      </div>
      {!appId && <div className="card p-8 text-muted">Registrá una app primero.</div>}
      {appId && (
      <div className="grid xl:grid-cols-2 gap-6">
        <div className="card p-4 space-y-4">
          <div className="font-medium">Consulta</div>
          <form action="/api/ai" method="post" className="space-y-3">
            <div>
              <label className="label">App</label>
              <select name="app_id" className="input" defaultValue={appId}>{(apps||[]).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </div>
            <div>
              <label className="label">Pregunta / instrucción</label>
              <textarea name="prompt" className="input min-h-[140px]" placeholder='Ej.: "¿Qué dispositivos llevan más de 14 días sin abrir la app?" o "Resumí los errores de la versión 1.2 y sugerí una corrección"' required />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="include_crashes" defaultChecked /> Incluir crashes recientes como contexto</label>
            <button className="btn-primary" type="submit">Analizar</button>
            <p className="text-[11px] text-muted">El endpoint <code>/api/ai</code> usa AI_BASE_URL/AI_MODEL/AI_API_KEY (compatible OpenAI). Responde JSON.</p>
          </form>
        </div>
        <div className="card p-4">
          <div className="font-medium mb-3">Contexto de crashes (últimos 20)</div>
          <div className="space-y-2 max-h-[520px] overflow-auto">
            {(crashes||[]).map((c: any) => (
              <div key={c.id} className="rounded-xl border bg-white/[0.02] p-3">
                <div className="text-xs text-muted">{c.severity} · v{c.app_version || "?"} · {c.screen || "-"} · {new Date(c.created_at).toLocaleString("es-AR")} {c.resolved ? "· resuelto" : ""}</div>
                <div className="text-sm mt-1">{c.message}</div>
                {c.stacktrace && <pre className="text-[11px] text-muted mt-2 whitespace-pre-wrap max-h-28 overflow-auto">{c.stacktrace}</pre>}
              </div>
            ))}
            {(!crashes || crashes.length===0) && <div className="text-sm text-muted">Sin crashes.</div>}
          </div>
        </div>
      </div>) }
    </div>
  );
}
