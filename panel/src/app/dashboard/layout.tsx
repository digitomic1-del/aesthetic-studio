import Link from "next/link";
import { Activity, Bot, CreditCard, LayoutDashboard, LogOut, Monitor, Package, Smartphone, Layers, Shield, Sparkles, BadgeDollarSign, Tags } from "lucide-react";
import { getVisibleApps } from "@/lib/app-data";
import { signOut } from "@/lib/actions";
import { getAccessState, getPreviewMode, formatARS, fmtDateShort } from "@/lib/auth-profile";
import { setPreviewModeAction } from "@/lib/membership-actions";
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
    <div className="min-h-screen flex">
      <aside className="w-64 border-r bg-[var(--card2)] p-4 flex flex-col gap-2 sticky top-0 h-screen">
        <div className="flex items-center gap-2 px-2 py-3 mb-2">
          <div className="h-9 w-9 rounded-xl bg-accent/20 text-accent flex items-center justify-center"><Activity size={18} /></div>
          <div>
            <div className="font-semibold leading-tight">AppCommand</div>
            <div className="text-[11px] text-muted">Control Center</div>
          </div>
        </div>

        <Nav href="/dashboard" icon={<LayoutDashboard size={16} />} label="Dashboard" />
        {effectiveDev && <Nav href="/dashboard/versions" icon={<Layers size={16} />} label="Versiones y Entornos" />}
        {effectiveDev && <Nav href="/dashboard/releases" icon={<Package size={16} />} label="Versiones APK" />}
        {effectiveDev && <Nav href="/dashboard/pc" icon={<Monitor size={16} />} label="Control PC / Voz" />}
        {effectiveDev && <Nav href="/dashboard/assistant" icon={<Bot size={16} />} label="Asistente IA" />}
        {effectiveDev && <Nav href="/dashboard/memberships" icon={<CreditCard size={16} />} label="Membresías y Pagos" />}
        {effectiveDev && <Nav href="/dashboard/planes" icon={<Tags size={16} />} label="Planes" />}
        {effectiveDev && <Nav href="/dashboard/monetization" icon={<BadgeDollarSign size={16} />} label="Monetización" />}
        {effectiveDev && <Nav href="/dashboard/services" icon={<Sparkles size={16} />} label="Servicios" />}
        {effectiveDev && <Nav href="/dashboard/security" icon={<Shield size={16} />} label="Seguridad" />}
        {!isDev && <Nav href="/dashboard/billing" icon={<CreditCard size={16} />} label="Mi membresía" />}

        <div className="mt-4 px-2 text-[11px] uppercase tracking-wide text-muted">Apps</div>
        <div className="flex-1 overflow-auto space-y-1">
          {(apps || []).map(a => (
            <Link key={a.id} href={`/dashboard?app=${a.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-white/5 text-muted hover:text-text">
              <Smartphone size={14} /><span className="truncate">{a.name}</span>
            </Link>
          ))}
          {(!apps || apps.length === 0) && <div className="px-3 py-2 text-xs text-muted">Sin apps registradas</div>}
        </div>

        <div className="border-t pt-3 mt-2 space-y-2">
          <div className="px-2 text-xs text-muted truncate">{user?.email}</div>
          <div className="px-2"><span className={`badge ${isDev ? "border-cyan-500/30 text-cyan-300 bg-cyan-500/10" : "border-white/10 text-muted"}`}>{isDev ? (preview === "user" ? "Developer (vista usuario)" : "Developer") : "Usuario final"}</span></div>
          {isDev && (
            <form action={setPreviewModeAction} className="px-1">
              <input type="hidden" name="mode" value={preview === "user" ? "developer" : "user"} />
              <button className="btn-ghost w-full justify-start text-xs">
                Vista previa: {preview === "user" ? "Modo Usuario" : "Modo Desarrollador"}
              </button>
            </form>
          )}
          <form action={signOut} className="px-1">
            <button className="btn-ghost w-full justify-start"><LogOut size={15} />Salir</button>
          </form>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        {access.profile?.role === "user" && access.profile.access_status === "trial" && access.ok && (
          <div className="mx-6 mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-3">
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

function Nav({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Link href={href} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-white/5 text-muted hover:text-text">{icon}{label}</Link>;
}

function Paywall({ reason, end }: { reason: string; end: string }) {
  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="card p-8 mt-2">
        <div className="text-xs text-amber-300 mb-2">{reason === "disabled" ? "Acceso inhabilitado" : "Período finalizado"}</div>
        <h1 className="text-3xl font-semibold">Activá tu membresía para continuar</h1>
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
