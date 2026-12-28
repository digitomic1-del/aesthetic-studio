"use client";

export default function DashboardError({ error, reset }: { error: Error & { digest: string | undefined }; reset: () => void }) {
  console.error("[DashboardError boundary]", error);
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <div className="card">
        <div className="text-xs font-semibold uppercase tracking-[0.24em]" style={{ color: "var(--accent)" }}>Panel</div>
        <h1 className="mt-3 text-3xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>No pudimos cargar esta sección</h1>
        <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Ocurrió un problema temporal al cargar los datos. Probá de nuevo.</p>
        <button className="btn-primary mt-6" onClick={() => reset()}>Reintentar</button>
      </div>
    </main>
  );
}
