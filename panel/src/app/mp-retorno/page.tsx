import { Suspense } from "react";
import { MpRetornoClient } from "./mp-retorno-client";

export const dynamic = "force-dynamic";

function statusFrom(v: string | undefined) {
  const s = String(v || "").toLowerCase();
  if (s === "connected" || s === "success" || s === "approved") return "connected" as const;
  return "error" as const;
}

export default async function MpRetornoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = (typeof sp.status === "string" && sp.status) || "error";
  const reason = typeof sp.reason === "string" ? sp.reason : "";
  const status = statusFrom(raw);

  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#F7F2EE" }} />}>
      <MpRetornoClient status={status} reason={reason} />
    </Suspense>
  );
}
