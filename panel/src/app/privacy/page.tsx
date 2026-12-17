import type { Metadata } from "next";
export const metadata: Metadata = { title: "Política de Privacidad - AppCommand Center" };
export default function PrivacyPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)]">
      <div className="max-w-3xl mx-auto card p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Política de Privacidad</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 16 de diciembre de 2026</p>
        </div>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">1. Responsable</h2>
          <p>Responsable: Digi Touch / AppCommand Center. Contacto: <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">2. Datos que tratamos</h2>
          <p>Cuenta: email y credenciales de acceso (gestionadas por Supabase Auth). Membresía: estado, fechas de inicio/fin, tipo de pago e identificadores de transacción/preaprobación de Mercado Pago. Datos técnicos básicos (IP/logs) para seguridad y operación.</p>
          <p>No almacenamos números completos de tarjeta; los pagos los procesa Mercado Pago.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">3. Finalidad y base de tratamiento</h2>
          <p>Prestar el servicio, gestionar acceso/prueba/membresía, procesar pagos y cancelaciones, prevenir fraude/abuso, soporte y cumplimiento legal.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">4. Terceros y transferencias</h2>
          <p>Usamos Supabase (autenticación/base de datos), Vercel (hosting) y Mercado Pago (procesamiento de pagos). Estos proveedores pueden procesar datos fuera de Argentina bajo sus medidas de seguridad.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">5. Conservación y derechos</h2>
          <p>Conservamos datos mientras la cuenta esté activa o sea necesario para el servicio/obligaciones legales. Podés solicitar acceso, rectificación o eliminación escribiendo a <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>.</p>
          <p>Aplica la Ley 25.326 (Argentina). Podés reclamar ante la AAIP.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">6. Seguridad</h2>
          <p>Usamos HTTPS, autenticación, controles de acceso por rol (RLS/guards) y mínimos privilegios. Ningún sistema es infalible; reportá incidentes al email de contacto.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/terms">Términos</a><a className="text-accent hover:underline" href="/login">Volver</a></div>
      </div>
    </main>
  );
}
