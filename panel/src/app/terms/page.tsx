import type { Metadata } from "next";
export const metadata: Metadata = { title: "Términos del Servicio - AppCommand Center" };
export default function TermsPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)]">
      <div className="max-w-3xl mx-auto card p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Términos del Servicio</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 16 de diciembre de 2026</p>
        </div>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">1. Servicio</h2>
          <p>AppCommand Center (Digi Touch) es un panel de control y gestión de aplicaciones. Al crear una cuenta o usar el servicio, aceptás estos términos y la Política de Privacidad.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">2. Cuenta y prueba gratuita</h2>
          <p>Las cuentas nuevas pueden acceder a una prueba gratuita si está habilitada por el administrador (cantidad de días configurable). Al finalizar la prueba, o si no hay prueba habilitada, se requiere una membresía activa para continuar. Sos responsable de tu cuenta y credenciales.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">3. Pagos, suscripción, cancelación y arrepentimiento</h2>
          <p>Los pagos se procesan mediante Mercado Pago. Modalidades: pago único (30 días, sin renovación automática) y débito automático mensual (renovable cada 30 días al precio vigente). El precio se muestra en ARS antes de pagar.</p>
          <p>Podés cancelar la renovación automática en cualquier momento desde “Mi membresía” (botón “Cancelar renovación automática”) o solicitándolo a <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>. La cancelación evita futuros cobros; el acceso ya abonado se mantiene hasta el fin del período vigente, salvo norma aplicable.</p>
          <p>Para ejercer arrepentimiento/reembolso cuando corresponda por normativa aplicable, usá la página de <a className="text-accent hover:underline" href="/arrepentimiento">Arrepentimiento y cancelación</a>. Las gestiones se tratan según la normativa aplicable y condiciones de Mercado Pago.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">4. Uso permitido</h2>
          <p>No está permitido usar el servicio para fines ilícitos, interferir con su funcionamiento, acceder a datos ajenos o eludir controles de seguridad/acceso.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">5. Disponibilidad y responsabilidad</h2>
          <p>El servicio se ofrece según disponibilidad. Puede haber mantenimiento o cambios. En la medida permitida por ley, no respondemos por interrupciones de terceros (internet, Mercado Pago, Supabase, Vercel). Nada limita derechos irrenunciables del consumidor (Ley 24.240, Argentina).</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">6. Datos y privacidad</h2>
          <p>El tratamiento de datos personales se rige por la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a>.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">7. Contacto</h2>
          <p>Responsable: Digi Touch / AppCommand Center. Contacto: <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/arrepentimiento">Arrepentimiento</a><a className="text-accent hover:underline" href="/login">Volver</a></div>
      </div>
    </main>
  );
}
