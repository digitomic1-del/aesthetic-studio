import { getVisibleApps } from "@/lib/app-data";
import { cancelPcCommandAction, rerunPcCommandAction, sendPcCommandAction } from "@/lib/actions";
import PcLive from "./pc-live";
import { getAccessState, getPreviewMode } from "@/lib/auth-profile";

export default async function PcControlPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const sp = await searchParams;
  const access = await getAccessState();
  const preview = await getPreviewMode();
  const isDev = access.profile?.role === "developer" && preview !== "user";
  if (!isDev) return <div className="p-6"><div className="card p-6">Esta sección está disponible solo en Modo Desarrollador.</div></div>;
  const { apps, supabase } = await getVisibleApps();
  const appId = sp.app || apps?.[0]?.id || null;
  const { data: commands } = appId
    ? await supabase.from("pc_commands").select("*").eq("app_id", appId).order("created_at", { ascending: false }).limit(100)
    : { data: [] as any[] };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Control PC / Voz</h1>
        <p className="text-sm text-muted">Dictado/órdenes desde la app hacia la PC. Si la PC está apagada, quedan pendientes y se ejecutan al encenderse.</p>
      </div>

      {!appId && <div className="card p-8 text-muted">Registrá una app primero en el Dashboard.</div>}

      {appId && (
        <>
          <div className="card p-4">
            <form action={sendPcCommandAction} className="flex flex-wrap gap-3 items-end">
              <input type="hidden" name="app_id" value={appId} />
              <div className="flex-1 min-w-[260px]">
                <label className="label">Orden manual / simulación de voz</label>
                <input name="command_text" className="input" placeholder='Ej: "Verificar estado del sistema y sincronizar panel"' required />
              </div>
              <div>
                <label className="label">Tipo</label>
                <select name="action_type" className="input">
                  <option value="voice_task">voice_task</option>
                  <option value="open">open</option>
                  <option value="status">status</option>
                  <option value="opencode">opencode</option>
                </select>
              </div>
              <button className="btn-primary">Enviar orden</button>
            </form>
          </div>

          <PcLive
            appId={appId}
            initialCommands={(commands || []) as any[]}
            rerunAction={rerunPcCommandAction}
            cancelAction={cancelPcCommandAction}
          />
        </>
      )}
    </div>
  );
}
