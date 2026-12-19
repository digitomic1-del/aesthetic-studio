"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, timeAgo } from "@/lib/utils";
import { Monitor, Wifi, WifiOff, RefreshCw, XCircle, ChevronDown, ChevronRight } from "lucide-react";

type PcCommand = {
  id: string; app_id: string; device_id: string | null; command_text: string; action_type: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled"; result_log: string | null;
  created_at: string; executed_at: string | null; updated_at: string;
};

export default function PcLive({ appId, initialCommands, rerunAction, cancelAction }: {
  appId: string;
  initialCommands: PcCommand[];
  rerunAction: (fd: FormData) => Promise<void>;
  cancelAction: (fd: FormData) => Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [commands, setCommands] = useState<PcCommand[]>(initialCommands);
  const [online, setOnline] = useState(false);
  const [presenceMeta, setPresenceMeta] = useState<any>(null);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const [lastInit, setLastInit] = useState("");
  const initKey = initialCommands.map((c) => c.id + ':' + c.status + ':' + (c.executed_at || '')).join('|');
  if (initKey !== lastInit) { setLastInit(initKey); setCommands(initialCommands); }

  useEffect(() => {
    const channel = supabase.channel(`pc-status:${appId}`, { config: { presence: { key: `panel-${Math.random().toString(36).slice(2)}` } } });
    channel.on("presence", { event: "sync" }, () => {
      const state = channel.presenceState();
      const flat = Object.values(state).flat() as any[];
      const agent = flat.find((p) => p?.role === "pc-agent");
      setOnline(!!agent);
      setPresenceMeta(agent || null);
    });
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ role: "panel", at: new Date().toISOString() });
      }
    });
    return () => { supabase.removeChannel(channel); };
  }, [supabase, appId]);

  useEffect(() => {
    const channel = supabase.channel(`pc-commands:${appId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pc_commands", filter: `app_id=eq.${appId}` }, (payload) => {
        setCommands((prev) => {
          const row = (payload.new || payload.old) as PcCommand;
          if (!row?.id) return prev;
          if (payload.eventType === "DELETE") return prev.filter((c) => c.id !== row.id);
          const exists = prev.some((c) => c.id === row.id);
          if (!exists) return [row as PcCommand, ...prev].slice(0, 100);
          return prev.map((c) => (c.id === row.id ? { ...c, ...(row as PcCommand) } : c)).sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at));
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [supabase, appId]);

  return (
    <div className="space-y-4">
      <div className="card p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${online ? "bg-emerald-500/15 text-emerald-300" : "bg-white/5 text-muted"}`}>
            {online ? <Wifi size={18} /> : <WifiOff size={18} />}
          </div>
          <div>
            <div className="font-medium flex items-center gap-2">PC Windows <span className={`badge ${online ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10" : "border-white/10 text-muted"}`}>{online ? "En línea" : "Apagada / Sin conexión"}</span></div>
            <div className="text-xs text-muted">{online ? `Agente activo${presenceMeta?.hostname ? ` · ${presenceMeta.hostname}` : ""}${presenceMeta?.at ? ` · visto ${timeAgo(presenceMeta.at)}` : ""}` : "Las órdenes quedarán pendientes y se ejecutarán al encenderse."}</div>
          </div>
        </div>
        <div className="text-xs text-muted flex items-center gap-2"><Monitor size={14} /> Canal realtime: pc-commands + presence pc-status</div>
      </div>

      <div className="card p-4">
        <div className="font-medium mb-3">Órdenes (tiempo real)</div>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b">
                <th className="text-left py-2 pr-3">Orden</th>
                <th className="text-left py-2 pr-3">Estado</th>
                <th className="text-left py-2 pr-3">Fecha</th>
                <th className="text-left py-2 pr-3">Origen</th>
                <th className="text-left py-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {commands.map((c) => (
                <FragmentRow key={c.id} c={c} open={openLog === c.id} onToggle={() => setOpenLog(openLog === c.id ? null : c.id)} rerunAction={rerunAction} cancelAction={cancelAction} />
              ))}
              {commands.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-muted">Sin órdenes todavía.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function FragmentRow({ c, open, onToggle, rerunAction, cancelAction }: { c: PcCommand; open: boolean; onToggle: () => void; rerunAction: any; cancelAction: any }) {
  const tone = c.status === "completed" ? "border-emerald-500/30 text-emerald-300 bg-emerald-500/10"
    : c.status === "failed" ? "border-red-500/30 text-red-300 bg-red-500/10"
    : c.status === "running" ? "border-blue-500/30 text-blue-300 bg-blue-500/10"
    : c.status === "pending" ? "border-amber-500/30 text-amber-300 bg-amber-500/10"
    : "border-white/10 text-muted";
  const label = c.status === "completed" ? "Completado" : c.status === "failed" ? "Error" : c.status === "running" ? "Ejecutando" : c.status === "pending" ? "Pendiente" : "Cancelado";
  return (
    <>
      <tr className="border-b border-white/5 align-top">
        <td className="py-2 pr-3">
          <button onClick={onToggle} className="flex items-start gap-2 text-left hover:text-text">
            {open ? <ChevronDown size={14} className="mt-1 shrink-0" /> : <ChevronRight size={14} className="mt-1 shrink-0" />}
            <span>
              <div className="font-medium">{c.command_text}</div>
              <div className="text-[11px] text-muted">{c.action_type}{c.executed_at ? ` · ejecutado ${timeAgo(c.executed_at)}` : ""}</div>
            </span>
          </button>
        </td>
        <td className="py-2 pr-3"><span className={`badge ${tone}`}>{label}</span></td>
        <td className="py-2 pr-3 text-muted whitespace-nowrap">{fmtDate(c.created_at)}</td>
        <td className="py-2 pr-3 text-muted">{c.device_id ? c.device_id.slice(0, 10) : "panel"}</td>
        <td className="py-2">
          <div className="flex gap-2">
            <form action={rerunAction}><input type="hidden" name="id" value={c.id} /><button className="btn-ghost text-xs" title="Re-ejecutar"><RefreshCw size={13} />Re-ejecutar</button></form>
            {c.status === "pending" && <form action={cancelAction}><input type="hidden" name="id" value={c.id} /><button className="btn-ghost text-xs" title="Cancelar"><XCircle size={13} />Cancelar</button></form>}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="border-b border-white/5">
          <td colSpan={5} className="pb-3 pt-0">
            <pre className="text-[11px] text-muted bg-black/20 rounded-xl p-3 overflow-auto max-h-56 whitespace-pre-wrap">{c.result_log || "(sin log todavía)"}</pre>
          </td>
        </tr>
      )}
    </>
  );
}
