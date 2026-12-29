"use client";

import { useState, type ChangeEvent } from "react";

const APK_DOWNLOAD_PATH = "/api/download/apk";
const EXPECTED_SHA256 = "D1E993284D18597A3CF7F767355F6521C8778157E53989ED6D1C01D615C88B3F";
const VERSION = "1.3.0";
const APK_FILENAME = `Aesthetic-Studio-v${VERSION.replace(/^v/i, "")}.apk`;

type Status = "idle" | "checking" | "ok" | "bad" | "error";

export default function DownloadPage() {
  const [status, setStatus] = useState<Status>("idle");
  const [fileName, setFileName] = useState("");
  const [detail, setDetail] = useState("");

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
      <div className="max-w-3xl mx-auto card p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Descargar Aesthetic Studio</h1>
          <p className="text-sm text-muted mt-1">Versión {VERSION} para Android · instalador oficial</p>
        </div>

        <section className="space-y-3">
          <a className="btn-primary inline-flex" href={APK_DOWNLOAD_PATH} download={APK_FILENAME}>Descargar APK</a>
          <p className="text-xs text-muted">Archivo oficial: <code className="text-text">{APK_FILENAME}</code></p>
          <p className="text-xs text-muted">La app se instala como APK. En Android puede ser necesario permitir instalaciones de fuentes desconocidas.</p>
        </section>

        <details className="rounded-2xl border border-white/10 p-5">
          <summary className="cursor-pointer text-base font-medium text-text">Verificación técnica de seguridad (SHA-256)</summary>
          <div className="mt-4 space-y-3">
            <p className="text-sm text-muted">Podés comprobar que el instalador descargado es idéntico al compilado para esta versión.</p>
            <div className="text-xs text-muted break-all">
              <span className="text-text">SHA-256 esperado: </span>
              <code>{EXPECTED_SHA256}</code>
            </div>
            <input className="input" type="file" accept=".apk,application/vnd.android.package-archive" onChange={verify} />
            {fileName && <p className="text-xs text-muted">Archivo seleccionado: {fileName}</p>}
            {detail && <p className={`text-xs break-all ${status === "ok" ? "text-emerald-300" : "text-amber-300"}`} aria-live="polite">{detail}</p>}
            {status === "checking" && <p className="text-xs text-muted" aria-live="polite">Verificando…</p>}
          </div>
        </details>

        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">Antes de instalar</h2>
          <p>Usá siempre el enlace oficial de esta página. Si el hash no coincide, no instales el archivo y descárgalo de nuevo.</p>
          <p>Las actualizaciones posteriores se entregan dentro de la app mediante Expo Updates; no hace falta reinstalar el APK para cada mejora compatible.</p>
        </section>

        <div className="pt-2 text-sm flex gap-4">
          <a className="text-accent hover:underline" href="/login">Ir al panel</a>
          <a className="text-accent hover:underline" href="/terms">Términos</a>
          <a className="text-accent hover:underline" href="/privacy">Privacidad</a>
        </div>
      </div>
    </main>
  );
}
