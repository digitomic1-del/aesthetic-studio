import type { Metadata } from "next";
export const metadata: Metadata = { title: "Términos del Servicio - Aesthetic Studio" };
export default function TermsPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)] text-text">
      <div className="max-w-3xl mx-auto card p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Términos y Condiciones del Servicio</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 29 de diciembre de 2026</p>
        </div>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">1. Objeto y Naturaleza de la Plataforma</h2>
          <p><strong>Aesthetic Studio</strong> es una plataforma <strong>SaaS exclusivamente de gestión administrativa y operativa</strong>, diseñada para centros de estética, estudios de uñas, pestañas, cejas, cosmetología y bienestar. No presta servicios estéticos, cosméticos, médicos ni sanitarios, ni vende productos aplicables a personas. La solución incluye agenda de turnos, portal público de reservas blindado, fichas técnicas con evolución fotográfica, consentimientos informados digitales con firma táctil, control de insumos y stock, gift cards, cuponeras y paquetes prepagos, liquidación de comisiones por profesional, cálculo de rentabilidad real y herramientas de asistencia operativa asistidas por Inteligencia Artificial.</p>
          <p>El uso de la plataforma implica la aceptación vinculante de estos Términos, la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a> y el <a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad Integral</a>, conforme al Código Civil y Comercial de la Nación y la Ley 25.326.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">2. Cuenta, Prueba Gratuita y Acceso</h2>
          <p>Las cuentas nuevas pueden acceder a un período de prueba gratuito (cuando esté habilitado) o iniciar con plan pendiente de pago. El uso continuado de la plataforma requiere una membresía activa conforme a los planes vigentes en el SSOT (<code className="text-accent">app_plans</code>). Sos responsable de la seguridad de tus credenciales y de limitar el acceso de tu personal mediante los roles autorizados.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">3. Suscripciones, Pagos, Tarifas y Cancelaciones</h2>
          <p>Los pagos y débitos automáticos se procesan de forma segura a través de <strong>Mercado Pago</strong> bajo su propio cumplimiento PCI-DSS. <strong>Política Zero-Card-Data:</strong> Aesthetic Studio jamás solicita, procesa, transmite ni almacena números de tarjeta, códigos CVV/CVC ni fechas de vencimiento; toda operación se concreta en el entorno de pago de Mercado Pago. Las modalidades incluyen pagos únicos por período y suscripciones con débito automático mensual. Las tarifas pueden actualizarse con previo aviso en la plataforma.</p>
          <p>Podés cancelar tu suscripción o débito automático en cualquier momento desde la sección de ajustes de la app o el panel de control, o solicitándolo a <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>. La cancelación detiene futuros cobros manteniendo el acceso hasta la finalización del período abonado.</p>
          <p>Para arrepentimientos y reembolsos, consultá nuestra sección de <a className="text-accent hover:underline" href="/arrepentimiento">Arrepentimiento</a> conforme a la Ley 24.240 y normativas aplicables en la República Argentina.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">4. Deslinde Médico y Clínico</h2>
          <p><strong>Aviso importante:</strong> Aesthetic Studio y sus herramientas de asistencia por Inteligencia Artificial son de uso estrictamente operativo, administrativo y de gestión estética. Ninguna función de la plataforma constituye diagnóstico, consejo, tratamiento ni prescripción médica o dermatológica profesional. Los asistentes IA tienen carácter <strong>orientativo</strong> y requieren revisión humana obligatoria antes de ser utilizados en fichas, comunicaciones o decisiones. Los profesionales del centro son los únicos responsables de la atención prestada a sus clientas, de los productos aplicados y de los resultados obtenidos.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">5. Responsabilidad, Límite Indemnizatorio y Jurisdicción</h2>
          <p>El tratamiento de datos personales e imágenes se rige por la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a> bajo la Ley 25.326, y el alcance completo de responsabilidad, exclusión de garantías, límite al último período mensual abonado, indemnidad y jurisdicción de los Tribunales Ordinarios de San Miguel de Tucumán, Tucumán, Argentina, se detallan en el <a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad Integral</a>, que forma parte integrante de estos términos.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a><a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad</a><a className="text-accent hover:underline" href="/arrepentimiento">Arrepentimiento</a><a className="text-accent hover:underline" href="/login">Volver al inicio</a></div>
      </div>
    </main>
  );
}
