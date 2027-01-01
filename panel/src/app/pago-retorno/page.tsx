import { Suspense } from "react";
import { PagoRetornoClient } from "./pago-retorno-client";

export const dynamic = "force-dynamic";

function statusFrom(v: string | undefined) {
  const s = String(v || "").toLowerCase();
  if (s === "approved" || s === "success") return "approved";
  if (s === "pending" || s === "in_process") return "pending";
  return "failure";
}

export default async function PagoRetornoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw =
    (typeof sp.status === "string" && sp.status) ||
    (typeof sp.mp_status === "string" && sp.mp_status) ||
    (typeof sp.collection_status === "string" && sp.collection_status) ||
    "pending";
  const status = statusFrom(raw);

  return (
    <Suspense fallback={<div style={{ minHeight: "100vh", background: "#F7F2EE" }} />}>
      <PagoRetornoClient status={status} />
    </Suspense>
  );
}
