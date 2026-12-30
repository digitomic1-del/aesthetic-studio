"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Activity, BadgeDollarSign, Bot, CreditCard, LayoutDashboard, LogOut, Menu, Monitor, Package, Shield, Smartphone, Sparkles, Tags, Layers, X } from "lucide-react";
import { signOut } from "@/lib/actions";
import { setPreviewModeAction } from "@/lib/membership-actions";

type Props = {
  apps: any[];
  userEmail: string | null;
  isDev: boolean;
  effectiveDev: boolean;
  preview: string;
};

const items = [
  { href: "/dashboard", icon: LayoutDashboard, label: "Dashboard", devOnly: false },
  { href: "/dashboard/versions", icon: Layers, label: "Versiones y Entornos", devOnly: true },
  { href: "/dashboard/releases", icon: Package, label: "Versiones APK", devOnly: true },
  { href: "/dashboard/pc", icon: Monitor, label: "Control PC / Voz", devOnly: true },
  { href: "/dashboard/assistant", icon: Bot, label: "Asistente IA", devOnly: true },
  { href: "/dashboard/memberships", icon: CreditCard, label: "Membresías y Pagos", devOnly: true },
  { href: "/dashboard/planes", icon: Tags, label: "Planes", devOnly: true },
  { href: "/dashboard/monetization", icon: BadgeDollarSign, label: "Monetización", devOnly: true },
  { href: "/dashboard/services", icon: Sparkles, label: "Servicios", devOnly: true },
  { href: "/dashboard/security", icon: Shield, label: "Seguridad", devOnly: true },
  { href: "/dashboard/billing", icon: CreditCard, label: "Mi membresía", userOnly: true },
];

export default function SidebarNav({ apps, userEmail, isDev, effectiveDev, preview }: Props) {
  const pathname = usePathname() || "/dashboard";
  const [open, setOpen] = useState(false);
  const visible = items.filter((i) => (i.devOnly ? effectiveDev : i.userOnly ? !isDev : true));

  const content = (
    <div className="flex flex-col h-full gap-1">
      <div className="flex items-center gap-3 px-2 py-4 mb-2 border-b" style={{ borderColor: "var(--border)" }}>
        <div className="h-10 w-10 rounded-2xl flex items-center justify-center text-white shadow-lg" style={{ background: "linear-gradient(135deg, var(--accent), #6d5cff)" }}>
          <Activity size={19} />
        </div>
        <div className="min-w-0">
          <div className="font-semibold leading-tight tracking-tight">AppCommand</div>
          <div className="text-[11px] uppercase tracking-widest text-muted">Control Center</div>
        </div>
        <button className="ml-auto lg:hidden btn-ghost p-1.5" onClick={() => setOpen(false)} aria-label="Cerrar menú"><X size={18} /></button>
      </div>

      <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted">Operación</div>
      <nav className="space-y-1">
        {visible.map((item) => {
          const active = pathname === item.href;
          return (
            <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className={`nav-link ${active ? "nav-link-active" : ""}`}>
              <item.icon size={16} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-3 pt-5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted">Apps registradas</div>
      <div className="flex-1 overflow-auto space-y-1">
        {apps.map((a) => (
          <Link key={a.id} href={`/dashboard?app=${a.id}`} onClick={() => setOpen(false)} className="nav-link text-xs py-1.5">
            <Smartphone size={14} className="shrink-0" />
            <span className="truncate">{a.name}</span>
          </Link>
        ))}
        {apps.length === 0 && <div className="px-3 py-2 text-xs text-muted">Sin apps registradas</div>}
      </div>

      <div className="border-t pt-3 mt-2 space-y-2" style={{ borderColor: "var(--border)" }}>
        <div className="px-3 text-xs text-muted truncate">{userEmail || "Sesión activa"}</div>
        <div className="px-3">
          <span className={`badge ${isDev ? "border-cyan-500/30 text-cyan-300 bg-cyan-500/10" : "border-white/10 text-muted"}`}>
            {isDev ? (preview === "user" ? "Developer · vista usuario" : "Developer") : "Usuario final"}
          </span>
        </div>
        {isDev && (
          <form action={setPreviewModeAction} className="px-2">
            <input type="hidden" name="mode" value={preview === "user" ? "developer" : "user"} />
            <button className="nav-link w-full text-xs py-1.5">
              Vista previa: {preview === "user" ? "Modo Usuario" : "Modo Desarrollador"}
            </button>
          </form>
        )}
        <form action={signOut} className="px-2">
          <button className="nav-link w-full text-xs py-1.5"><LogOut size={15} />Salir</button>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <div className="lg:hidden sticky top-0 z-40 flex items-center justify-between gap-3 px-4 py-3 border-b backdrop-blur-xl" style={{ borderColor: "var(--border)", background: "rgba(8, 12, 20, 0.85)" }}>
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-xl flex items-center justify-center text-white" style={{ background: "linear-gradient(135deg, var(--accent), #6d5cff)" }}><Activity size={16} /></div>
          <span className="font-semibold text-sm">AppCommand</span>
        </div>
        <button className="btn-secondary p-2" onClick={() => setOpen(true)} aria-label="Abrir menú"><Menu size={18} /></button>
      </div>

      <aside className="hidden lg:flex lg:fixed lg:inset-y-0 lg:left-0 lg:w-64 lg:flex-col border-r p-3 z-30" style={{ background: "var(--card2)", borderColor: "var(--border)" }}>
        {content}
      </aside>

      {open ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full border-r p-3 shadow-2xl" style={{ background: "var(--card2)", borderColor: "var(--border)" }}>
            {content}
          </aside>
        </div>
      ) : null}
    </>
  );
}
