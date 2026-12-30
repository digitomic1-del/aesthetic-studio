"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Activity, ArrowRight, Lock, Mail, ShieldCheck, Sparkles } from "lucide-react";

export default function LoginPage() {
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      const err = url.searchParams.get("auth_error");
      if (err) {
        setMsg(err);
        url.searchParams.delete("auth_error");
        window.history.replaceState(window.history.state, "", url.pathname);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    const emailRedirectTo = `${window.location.origin}/auth/callback?next=/dashboard`;
    const fn = mode === "login"
      ? supabase.auth.signInWithPassword({ email: cleanEmail, password: cleanPassword })
      : supabase.auth.signUp({ email: cleanEmail, password: cleanPassword, options: { emailRedirectTo } });
    const { data, error } = await fn;
    setLoading(false);
    if (error) { setMsg(error.message); return; }
    if (mode === "signup") {
      if (data.session) { window.location.href = "/dashboard"; return; }
      setMsg("Cuenta creada. Revisá tu email si la confirmación está activa, o iniciá sesión.");
    } else {
      window.location.href = "/dashboard";
    }
  }

  async function signInGoogle() {
    setLoading(true); setMsg(null);
    const origin = window.location.origin;
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin}/auth/callback?next=/dashboard` } });
    if (error) { setMsg(error.message); setLoading(false); }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-4xl grid lg:grid-cols-2 overflow-hidden rounded-3xl border shadow-2xl" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
        <section className="hidden lg:flex flex-col justify-between p-10 relative overflow-hidden" style={{ background: "linear-gradient(155deg, #121f3d 0%, #0b1220 65%, #0a0f1a 100%)" }}>
          <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full blur-3xl" style={{ background: "rgba(79,124,255,0.28)" }} />
          <div className="absolute bottom-0 left-0 right-0 h-40" style={{ background: "linear-gradient(transparent, rgba(79,124,255,0.08))" }} />
          <div className="relative">
            <div className="h-12 w-12 rounded-2xl flex items-center justify-center text-white mb-6" style={{ background: "linear-gradient(135deg, var(--accent), #6d5cff)" }}>
              <Activity size={24} />
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-300/80">Aesthetic Studio</div>
            <h2 className="text-3xl font-semibold tracking-tight mt-2 leading-tight">AppCommand Center</h2>
            <p className="text-sm text-slate-300/80 mt-4 leading-relaxed">Membresías, telemetría y control remoto en un solo lugar. Acceso privado del propietario.</p>
          </div>
          <div className="relative space-y-3 text-xs text-slate-300/80">
            <div className="flex items-center gap-2"><ShieldCheck size={15} className="text-emerald-400" /> Acceso con sesión verificada y auditoría</div>
            <div className="flex items-center gap-2"><Sparkles size={15} className="text-blue-300" /> Planes y permisos desde fuente única</div>
          </div>
        </section>

        <section className="p-6 sm:p-10">
          <div className="flex items-center gap-2.5 mb-7 lg:hidden">
            <div className="h-9 w-9 rounded-xl flex items-center justify-center text-white" style={{ background: "linear-gradient(135deg, var(--accent), #6d5cff)" }}><Activity size={18} /></div>
            <span className="font-semibold">AppCommand Center</span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">{mode === "login" ? "Iniciar sesión" : "Crear cuenta"}</h1>
          <p className="text-sm text-muted mt-1">Ingresá con tu cuenta para continuar.</p>

          <button type="button" onClick={signInGoogle} disabled={loading} className="btn-secondary w-full mt-6">
            Continuar con Google <ArrowRight size={14} />
          </button>

          <div className="flex items-center gap-3 my-5 text-[11px] uppercase tracking-widest text-muted">
            <div className="h-px flex-1" style={{ background: "var(--border)" }} />o con email<div className="h-px flex-1" style={{ background: "var(--border)" }} />
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">Email</label>
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-2.5 text-muted" />
                <input className="input pl-9" type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="tu@email.com" autoComplete="email" />
              </div>
            </div>
            <div>
              <label className="label">Contraseña</label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-2.5 text-muted" />
                <input className="input pl-9" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} placeholder="••••••••" autoComplete={mode === "login" ? "current-password" : "new-password"} />
              </div>
            </div>
            {msg && <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">{msg}</p>}
            <button className="btn-primary w-full" disabled={loading}>{loading ? "Procesando..." : mode === "login" ? "Ingresar" : "Crear cuenta"}</button>
          </form>

          <button className="mt-4 text-sm text-muted hover:text-text w-full transition" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
            {mode === "login" ? "¿No tenés cuenta? Crear cuenta" : "¿Ya tenés cuenta? Iniciar sesión"}
          </button>
          <p className="mt-5 text-[11px] text-muted text-center leading-relaxed">
            *Al continuar, declarás haber leído y aceptado los <a className="text-accent hover:underline" href="/terms">Términos y Condiciones</a>, la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a> y el <a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad</a>.
          </p>
          <p className="mt-3 text-[11px] text-muted text-center">AppCommand Center es de uso exclusivo del propietario/desarrollador.</p>
          <p className="mt-2 text-[11px] text-muted text-center">¿Buscás la app para clientas? <a className="text-accent hover:underline" href="/download">Descargar Aesthetic Studio</a>.</p>
        </section>
      </div>
    </main>
  );
}
