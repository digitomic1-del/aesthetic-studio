import Link from "next/link";
import { getVisibleApps } from "@/lib/app-data";
import { getAccessState, getPreviewMode, fmtDateShort } from "@/lib/auth-profile";
import SidebarNav from "./SidebarNav";
import { headers } from "next/headers";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let apps: any[] = [];
  let user: any = null;
  let access: any = { profile: null, config: null, ok: true, reason: "ok", daysLeft: 99, hoursLeft: 999 };
  let preview = "developer";
  try {
    const resApps = await getVisibleApps();
    apps = resApps.apps || [];
    user = resApps.user || null;
  } catch (e) {
    console.error("[DashboardLayout] apps error:", e);
  }
  try {
    access = await getAccessState();
  } catch (e) {
    console.error("[DashboardLayout] access error:", e);
  }
  try {
    preview = await getPreviewMode();
  } catch (e) {
    console.error("[DashboardLayout] preview error:", e);
  }

  const isDev = access?.profile?.role === "developer";
  const effectiveDev = isDev && preview !== "user";
  const blocked = !isDev && access && !access.ok;
  let path = "";
  try {
    const h = await headers();
    path = h.get("x-pathname") || "";
  } catch {}
  const isBilling = path.startsWith("/dashboard/billing");

  return (
    <div className="min-h-screen">
      <SidebarNav apps={apps} userEmail={user?.email || null} isDev={isDev} effectiveDev={effectiveDev} preview={preview} />

      <main className="lg:pl-64 min-w-0">
        {access.profile?.role === "user" && access.profile.access_status === "trial" && access.ok && (
          <div className="mx-4 lg:mx-6 mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-3">
            <span>
              {access.daysLeft <= 2
                ? `Tu prueba gratuita vence en ${Math.max(1, access.hoursLeft)} horas. Asegurá tu acceso sin interrupciones.`
                : `Estás en prueba gratuita (te quedan ${access.daysLeft} días).`}
            </span>
            <Link href="/dashboard/billing" className="btn-primary text-xs py-1.5">{access.daysLeft <= 2 ? "Suscribirme ahora" : "Activar membresía"}</Link>
          </div>
        )}
        {blocked && !isBilling ? <Paywall reason={access.reason} end={fmtDateShort(access.profile?.subscription_end)} /> : children}
      </main>
    </div>
  );
}

function Paywall({ reason, end }: { reason: string; end: string }) {
  return (
    <div className="p-4 lg:p-6 max-w-4xl mx-auto">
      <div className="card p-6 lg:p-8 mt-2">
        <div className="text-xs uppercase tracking-widest text-amber-300 mb-2">{reason === "disabled" ? "Acceso inhabilitado" : "Período finalizado"}</div>
        <h1 className="text-3xl font-semibold tracking-tight">Activá tu membresía para continuar</h1>
        <p className="text-muted mt-3 max-w-2xl">Tu acceso no está activo. Elegí un plan y completá el pago para continuar usando la plataforma.</p>
        <div className="mt-6 rounded-2xl border border-accent/30 bg-accent/10 p-5">
          <div className="text-sm text-muted">Planes y precios</div>
          <div className="text-base font-semibold mt-1">Los precios y duración se definen en Planes (fuente única).</div>
          <a href="/dashboard/planes" className="btn-primary mt-4 inline-flex">Ver planes</a>
        </div>
        <div className="grid md:grid-cols-2 gap-4 mt-6">
          <div className="card p-5">
            <div className="font-medium">Débito automático</div>
            <p className="text-sm text-muted mt-2">Renovación automática según el plan vigente. Podés cancelar cuando quieras.</p>
            <a href="/api/mp/checkout?type=recurring" className="btn-primary mt-4 inline-flex">Suscribirme con Mercado Pago</a>
          </div>
          <div className="card p-5">
            <div className="font-medium">Pago único</div>
            <p className="text-sm text-muted mt-2">Abonás un período según el plan elegido, sin renovación automática.</p>
            <a href="/api/mp/checkout?type=one_time" className="btn-primary mt-4 inline-flex">Pagar con Mercado Pago</a>
          </div>
        </div>
        {end !== "-" && <p className="text-xs text-muted mt-5">Último vencimiento registrado: {end}.</p>}
      </div>
    </div>
  );
}
