import type { Metadata } from "next";
export const metadata: Metadata = { title: "Arrepentimiento / Cancelación - AppCommand Center" };
export default function ArrepentimientoPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)]">
      <div className="max-w-3xl mx-auto card p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Arrepentimiento y cancelación</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 16 de diciembre de 2026</p>
        </div>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">Cancelar suscripción (débito automático)</h2>
          <p>Podés cancelar la renovación automática desde <a className="text-accent hover:underline" href="/dashboard/billing">Mi membresía</a> con el botón “Cancelar renovación automática”. La cancelación evita futuros cobros; el acceso ya abonado se mantiene hasta el fin del período vigente.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">Botón de arrepentimiento / reembolso</h2>
          <p>Para ejercer el derecho de arrepentimiento o solicitar un reembolso (cuando corresponda por normativa aplicable), escribí a <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com?subject=Arrepentimiento%20AppCommand%20Center">digitomic1@gmail.com</a> con asunto “Arrepentimiento AppCommand Center” indicando el email de tu cuenta y el identificador de pago (si lo tenés).</p>
          <p>Los pagos se procesan por Mercado Pago; las gestiones se evaluarán conforme a la normativa aplicable y las condiciones de la plataforma de pago.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/terms">Términos</a><a className="text-accent hover:underline" href="/privacy">Privacidad</a><a className="text-accent hover:underline" href="/login">Volver</a></div>
      </div>
    </main>
  );
}
