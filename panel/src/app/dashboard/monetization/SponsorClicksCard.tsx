"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MousePointerClick, RotateCcw } from "lucide-react";
import { resetSponsorClicksAction } from "@/lib/v14-actions";

export default function SponsorClicksCard({ clicks }: { clicks: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState("");

  return (
    <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
      <div>
        <div className="flex items-center gap-2 text-xs text-muted"><MousePointerClick size={14} className="text-accent" /> Clics totales al sponsor</div>
        <div className="text-2xl font-semibold mt-1 text-accent">{clicks.toLocaleString("es-AR")}</div>
        <p className="text-xs text-muted mt-1">Contador acumulado en la app y en el portal público de turnos.</p>
      </div>
      <div className="flex flex-col items-end gap-2">
        <button
          type="button"
          className="btn-ghost text-xs"
          disabled={pending}
          onClick={() => {
            setMsg("");
            startTransition(async () => {
              try {
                await resetSponsorClicksAction();
                setMsg("Contador reiniciado.");
                router.refresh();
              } catch (e: any) {
                setMsg(e?.message || "No se pudo reiniciar.");
              }
            });
          }}
        >
          <RotateCcw size={13} /> {pending ? "Reiniciando..." : "Reiniciar contador"}
        </button>
        {msg ? <span className="text-[11px] text-accent">{msg}</span> : null}
      </div>
    </div>
  );
}
