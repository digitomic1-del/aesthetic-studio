"use client";

import { useEffect, useMemo } from "react";

type Status = "approved" | "pending" | "failure";

const APP_DEEP_LINK = "estudiounas://payment-return";
const WEB_URL = "https://aesthetic-studio-pc.vercel.app";

export function PagoRetornoClient({ status }: { status: Status }) {
  const ui = useMemo(() => {
    if (status === "approved") {
      return {
        badge: "Pago confirmado",
        title: "¡Pago aprobado!",
        text: "Tu membresía de Aesthetic Studio se está activando. Ya podés volver a la app.",
        color: "#3D7A57",
        bg: "#EAF4EE",
      };
    }
    if (status === "pending") {
      return {
        badge: "Pago en proceso",
        title: "Pago en proceso",
        text: "Mercado Pago está procesando tu pago. Cuando se acredite, la app se activará automáticamente.",
        color: "#A86A2A",
        bg: "#FBF3E8",
      };
    }
    return {
      badge: "Pago no completado",
      title: "Pago no completado",
      text: "No se pudo completar el pago. Podés volver a Aesthetic Studio e intentarlo de nuevo.",
      color: "#A14A4A",
      bg: "#FBECEC",
    };
  }, [status]);

  const deepLink = `${APP_DEEP_LINK}?status=${encodeURIComponent(status)}`;

  useEffect(() => {
    // Intento automático de volver a la app nativa (Android/iOS). En web no hace nada útil.
    const t = setTimeout(() => {
      try {
        window.location.href = deepLink;
      } catch {
        // ignore
      }
    }, 350);
    return () => clearTimeout(t);
  }, [deepLink]);

  return (
    <main
      style={{
        minHeight: "100vh",
        margin: 0,
        background: "linear-gradient(180deg, #FBF7F4 0%, #F1E8E2 100%)",
        color: "#2E2528",
        fontFamily: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "32px 20px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          background: "#FFFFFF",
          border: "1px solid #E8DDD7",
          borderRadius: 24,
          padding: "36px 28px",
          boxShadow: "0 12px 40px rgba(74, 52, 58, 0.08)",
          textAlign: "center",
        }}
      >
        <div style={{ letterSpacing: 3, fontSize: 13, fontWeight: 700, color: "#8A6A72" }}>
          AESTHETIC <span style={{ color: "#B86F7A" }}>STUDIO</span>
        </div>

        <div
          style={{
            display: "inline-block",
            marginTop: 28,
            padding: "8px 14px",
            borderRadius: 999,
            background: ui.bg,
            color: ui.color,
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {ui.badge}
        </div>

        <h1 style={{ margin: "18px 0 10px", fontSize: 34, lineHeight: 1.15, fontWeight: 700, color: "#2E2528" }}>
          {ui.title}
        </h1>
        <p style={{ margin: "0 auto", maxWidth: 400, fontSize: 16, lineHeight: 1.7, color: "#6E6165" }}>{ui.text}</p>

        <a
          href={deepLink}
          style={{
            display: "block",
            marginTop: 30,
            padding: "16px 18px",
            borderRadius: 14,
            background: "#B86F7A",
            color: "#FFFFFF",
            textDecoration: "none",
            fontWeight: 700,
            fontSize: 16,
          }}
        >
          Volver a Aesthetic Studio (App)
        </a>

        <a
          href={WEB_URL}
          style={{
            display: "inline-block",
            marginTop: 16,
            color: "#8A6A72",
            textDecoration: "underline",
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          Continuar en versión Web
        </a>

        <p style={{ marginTop: 26, fontSize: 12, lineHeight: 1.6, color: "#9A8F92" }}>
          Si la app no se abre sola, tocá el botón de arriba. Podés cerrar esta ventana cuando termines.
        </p>
      </div>
    </main>
  );
}
