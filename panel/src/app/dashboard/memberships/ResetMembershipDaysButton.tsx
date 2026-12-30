"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetMembershipDaysAction } from "@/lib/app-membership-admin";

export default function ResetMembershipDaysButton({ userId }: { userId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState("");

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="btn-secondary text-xs py-1 px-2 text-amber-300"
        disabled={pending}
        onClick={() => {
          setMsg("");
          startTransition(async () => {
            try {
              const fd = new FormData();
              fd.set("user_id", userId);
              await resetMembershipDaysAction(fd);
              setMsg("Días reiniciados — usuario bloqueado hasta nuevo pago");
              router.refresh();
            } catch (e: any) {
              setMsg(e?.message || "No se pudo reiniciar.");
            }
          });
        }}
      >
        {pending ? "Reiniciando..." : "Reiniciar días"}
      </button>
      {msg ? <span className="text-[10px] text-amber-200">{msg}</span> : null}
    </div>
  );
}
