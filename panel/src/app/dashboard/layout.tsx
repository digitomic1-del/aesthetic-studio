import Link from "next/link";
import { Activity, Bot, LayoutDashboard, LogOut, Package, Smartphone } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/lib/actions";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: apps } = await supabase.from("apps").select("id,name,slug").order("created_at", { ascending: false });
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
        <Nav href="/dashboard/releases" icon={<Package size={16} />} label="Versiones APK" />
        <Nav href="/dashboard/assistant" icon={<Bot size={16} />} label="Asistente IA" />
        <div className="mt-4 px-2 text-[11px] uppercase tracking-wide text-muted">Apps</div>
        <div className="flex-1 overflow-auto space-y-1">
          {(apps || []).map(a => (
            <Link key={a.id} href={`/dashboard?app=${a.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-white/5 text-muted hover:text-text">
              <Smartphone size={14} /><span className="truncate">{a.name}</span>
            </Link>
          ))}
          {(!apps || apps.length === 0) && <div className="px-3 py-2 text-xs text-muted">Sin apps registradas</div>}
        </div>
        <div className="border-t pt-3 mt-2">
          <div className="px-2 text-xs text-muted truncate mb-2">{user?.email}</div>
          <form action={signOut}>
            <button className="btn-ghost w-full justify-start"><LogOut size={15} />Salir</button>
          </form>
        </div>
      </aside>
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}

function Nav({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Link href={href} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-white/5 text-muted hover:text-text">{icon}{label}</Link>;
}
