import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function ReservarLegacyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const e = typeof sp.e === "string" ? sp.e.trim().toLowerCase() : "";
  const slug = typeof sp.slug === "string" ? sp.slug.trim().toLowerCase() : "";
  const target = (e || slug).replace(/[^a-z0-9-]/g, "");
  if (target) redirect(`/reservar/${target}`);
  return (
    <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: "#090d14", color: "#f3f4f6", fontFamily: "system-ui,sans-serif" }}>
      <div style={{ maxWidth: 520, textAlign: "center", background: "#121826", border: "1px solid #263044", borderRadius: 16, padding: 28 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>Enlace no disponible</h1>
        <p style={{ marginTop: 12, color: "#a7b0bf", lineHeight: 1.6 }}>Este enlace no es v?lido o cambi?. Pedile al estudio su nuevo link de turnos.</p>
      </div>
    </main>
  );
}
