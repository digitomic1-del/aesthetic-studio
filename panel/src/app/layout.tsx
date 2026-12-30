import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppCommand Center",
  description: "Monitoreo, telemetría y control remoto multi-app",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className="dark antialiased">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
