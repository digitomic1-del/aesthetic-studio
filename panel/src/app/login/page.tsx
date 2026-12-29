"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Activity, Lock, Mail } from "lucide-react";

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
    <main className="min-h-screen flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)]">
      <div className="w-full max-w-md card p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 rounded-xl bg-accent/20 text-accent flex items-center justify-center"><Activity size={20} /></div>
          <div>
            <h1 className="text-xl font-semibold">AppCommand Center</h1>
            <p className="text-sm text-muted">Acceso privado del propietario</p>
          </div>
        </div>

        <button type="button" onClick={signInGoogle} disabled={loading} className="btn-ghost w-full justify-center mb-4 border border-white/10">
          Continuar con Google
        </button>

        <div className="text-xs text-muted text-center mb-4">o con email</div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">Email</label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-3 text-muted" />
              <input className="input pl-9" type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="tu@email.com" />
            </div>
          </div>
          <div>
            <label className="label">Contraseña</label>
            <div className="relative">
              <Lock size={16} className="absolute left-3 top-3 text-muted" />
              <input className="input pl-9" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} placeholder="********" />
            </div>
          </div>
          {msg && <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">{msg}</p>}
          <button className="btn-primary w-full justify-center" disabled={loading}>{loading ? "Procesando..." : mode === "login" ? "Ingresar" : "Crear cuenta"}</button>
        </form>
        <button className="mt-4 text-sm text-muted hover:text-text w-full" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "¿No tenés cuenta? Crear cuenta" : "¿Ya tenés cuenta? Iniciar sesión"}
        </button>
        <p className="mt-4 text-[11px] text-muted text-center leading-relaxed">
          *Al continuar, declarás haber leído y aceptado los <a className="text-accent hover:underline" href="/terms">Términos y Condiciones</a>, la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a> y el <a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad</a>.
        </p>
        <p className="mt-3 text-[11px] text-muted text-center">AppCommand Center es de uso exclusivo del propietario/desarrollador.</p>
        <p className="mt-2 text-[11px] text-muted text-center">¿Buscás la app para clientas? <a className="text-accent hover:underline" href="/download">Descargar Aesthetic Studio</a>.</p>
      </div>
    </main>
  );
}
