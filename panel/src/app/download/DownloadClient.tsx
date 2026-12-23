"use client";

import { useState, type ChangeEvent } from "react";
import { CheckCircle2, Download, Laptop, MonitorSmartphone, ShieldCheck, Smartphone } from "lucide-react";

const APK_URL = process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || "https://expo.dev/artifacts/eas/WTKbQR01mPVd0DfFHliKu66jZZqzKy3Rm7PiJfTWACE.apk";
const EXPECTED_SHA256 = "77EC0E1D6C5149D7788493308967C223C38F390D96C03A337D6A1269B4BCB746";
const VERSION = "1.3.0";

type Plan = { id: string; code: string; name: string; price: number; max_devices: number; online_booking_enabled: boolean; features: string[] | null };
type Status = "idle" | "checking" | "ok" | "bad" | "error";

export default function DownloadClient({ plans, referralCode }: { plans: Plan[]; referralCode: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const [fileName, setFileName] = useState("");
  const [detail, setDetail] = useState("");
  const refQuery = referralCode ? `?ref=${encodeURIComponent(referralCode)}` : "";

  const verify = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setStatus("checking");
    setDetail("");
    try {
      if (!globalThis.crypto?.subtle) throw new Error("Este navegador no permite verificar SHA-256.");
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
      if (hash === EXPECTED_SHA256) {
        setStatus("ok");
        setDetail(`Hash verificado: ${hash}`);
      } else {
        setStatus("bad");
        setDetail(`El archivo no coincide. Hash obtenido: ${hash}`);
      }
    } catch (error) {
      setStatus("error");
      setDetail(error instanceof Error ? error.message : "No se pudo verificar el archivo.");
    }
  };

  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="card p-8 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent"><MonitorSmartphone size={22} /></div>
            <div>
              <h1 className="text-2xl font-semibold">Descargar Aesthetic Studio</h1>
              <p className="text-sm text-muted mt-1">Versión {VERSION} · Android APK y acceso PC / Web</p>
            </div>
          </div>
          {referralCode ? (
            <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2 text-xs text-violet-200 flex items-center gap-2">
              <CheckCircle2 size={14} /> VIP invitado con código <strong>{referralCode}</strong>: aplicado automáticamente al elegir un plan.
            </div>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-white/10 p-5 space-y-3">
              <div className="flex items-center gap-2 font-semibold"><Smartphone size={17} className="text-accent" /> Android · APK oficial</div>
              <p className="text-xs text-muted">Instalá la app en tu celular y recibí actualizaciones dentro de la propia app.</p>
              <a className="btn-primary inline-flex" href={APK_URL} target="_blank" rel="noreferrer" download><Download size={15} /> Descargar APK</a>
              <details className="rounded-xl border border-white/10 p-3 text-xs">
                <summary className="cursor-pointer font-medium text-text flex items-center gap-1.5"><ShieldCheck size={14} /> Verificación técnica de seguridad (SHA-256)</summary>
                <div className="mt-3 space-y-2 text-muted">
                  <p>Podés comprobar que el instalador descargado es idéntico al compilado para esta versión.</p>
                  <div className="break-all"><span className="text-text">SHA-256 esperado: </span><code>{EXPECTED_SHA256}</code></div>
                  <input className="input text-xs" type="file" accept=".apk,application/vnd.android.package-archive" onChange={verify} />
                  {fileName ? <p>Archivo seleccionado: {fileName}</p> : null}
                  {status === "checking" ? <p aria-live="polite">Verificando…</p> : null}
                  {detail ? <p className={`break-all ${status === "ok" ? "text-emerald-300" : "text-amber-300"}`} aria-live="polite">{detail}</p> : null}
                </div>
              </details>
            </section>
            <section className="rounded-2xl border border-white/10 p-5 space-y-3">
              <div className="flex items-center gap-2 font-semibold"><Laptop size={17} className="text-accent" /> PC / Web · Acceso inmediato</div>
              <p className="text-xs text-muted">No necesitás instalar un ejecutable: abrí la versión web en Chrome o Edge y elegí <strong>Instalar aplicación</strong> para tenerla como app de escritorio.</p>
              <a className="btn-primary inline-flex" href={`/login${refQuery}`}><Laptop size={15} /> Ingresar desde PC</a>
              <p className="text-[11px] text-muted">Tu cuenta y tus dispositivos se sincronizan entre celular y PC según el límite de tu plan.</p>
            </section>
          </div>
        </div>

        <section className="card p-8 space-y-4">
          <div>
            <div className="text-xs uppercase tracking-widest text-accent font-semibold">Membresías</div>
            <h2 className="text-xl font-semibold mt-1">Elegí tu plan</h2>
            <p className="text-sm text-muted">Aceptamos Mercado Pago. Podés pagar una vez o activar débito automático y cancelar cuando quieras.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {plans.map((p, idx) => {
              const features = Array.isArray(p.features) ? p.features : [];
              const highlight = idx === 1 || p.code === "estudio";
              return (
                <div key={p.id} className={`rounded-2xl border p-5 flex flex-col gap-4 ${highlight ? "border-accent/60 bg-accent/10" : "border-white/10 bg-white/[0.02]"}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-lg">{p.name}</div>
                      <div className="text-[11px] text-muted uppercase tracking-widest">{p.code}</div>
                    </div>
                    {highlight ? <span className="badge border-accent/40 bg-accent/20 text-accent">Recomendado</span> : null}
                  </div>
                  <div><span className="text-2xl font-semibold">${Number(p.price || 0).toLocaleString("es-AR")}</span><span className="text-xs text-muted"> ARS / mes</span></div>
                  <ul className="text-xs text-muted space-y-1.5 flex-1">
                    <li>· Hasta {p.max_devices} dispositivos (Celular + PC)</li>
                    <li>· {p.online_booking_enabled ? "Agenda online y señas con Mercado Pago" : "Acceso completo a la app"}</li>
                    {features.map((f) => <li key={f}>· {f}</li>)}
                  </ul>
                  <a className={`inline-flex justify-center ${highlight ? "btn-primary" : "btn-ghost"}`} href={`/api/app/checkout?plan_code=${encodeURIComponent(p.code)}${referralCode ? `&ref=${encodeURIComponent(referralCode)}` : ""}`}>Elegir {p.name}</a>
                </div>
              );
            })}
            {plans.length === 0 ? <p className="text-sm text-muted col-span-full">Los planes estarán disponibles en breve.</p> : null}
          </div>
        </section>

        <section className="space-y-2 text-xs text-muted px-2">
          <p>Usá siempre el enlace oficial de esta página. Si el hash no coincide, no instales el archivo y descargalo de nuevo.</p>
          <p>Las actualizaciones posteriores se entregan dentro de la app mediante Expo Updates; no hace falta reinstalar el APK para cada mejora compatible.</p>
          <div className="pt-2 flex gap-4">
            <a className="text-accent hover:underline" href={`/login${refQuery}`}>Ir al panel</a>
            <a className="text-accent hover:underline" href="/terms">Términos</a>
            <a className="text-accent hover:underline" href="/privacy">Privacidad</a>
          </div>
        </section>
      </div>
    </main>
  );
}
