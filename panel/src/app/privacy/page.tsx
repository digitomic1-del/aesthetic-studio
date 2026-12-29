import type { Metadata } from "next";
export const metadata: Metadata = { title: "Política de Privacidad - Aesthetic Studio" };
export default function PrivacyPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)] text-text">
      <div className="max-w-3xl mx-auto card p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Política de Privacidad y Protección de Datos</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 29 de diciembre de 2026</p>
        </div>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">1. Delimitación de Roles (Ley 25.326 Argentina)</h2>
          <p>En el marco de la Ley 25.326 de Protección de Datos Personales, el centro de estética o estudio profesional que utiliza la plataforma actúa como <strong>Responsable del Tratamiento</strong> de los datos de sus clientas (agenda, fichas técnicas, fotografías y consentimientos). <strong>Aesthetic Studio</strong> actúa exclusivamente como <strong>Encargado del Tratamiento</strong> y proveedor tecnológico, albergando la información bajo estrictas medidas de seguridad y cifrado.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">2. Datos Recopilados y Confidencialidad de Multimedia</h2>
          <p>Recopilamos datos mínimos necesarios: nombre y WhatsApp en el portal público de reservas (sin correo ni notas obligatorias), datos de cuenta y credenciales de autenticación (Supabase Auth), registros de membresía y transacciones procesadas por Mercado Pago. Las fichas técnicas, fotografías estéticas &ldquo;antes y después&rdquo; y firmas digitales de consentimientos se almacenan en contenedores privados aislados con acceso restringido por inquilino (tenant isolation) y URLs firmadas de expiración temporal.</p>
          <p><strong>Datos financieros sensibles (cuentas, alias, CBU/CVU):</strong> cuando el estudio registra instrucciones de cobro o transferencia, se conservan únicamente bajo RLS de propietario y se exponen de forma parcialmente enmascarada en listados operativos. <strong>Política Zero-Card-Data:</strong> Aesthetic Studio jamás solicita, procesa, transmite ni almacena números de tarjeta, CVV/CVC ni vencimientos; los pagos se rigen exclusivamente por Mercado Pago bajo estándar PCI-DSS.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">3. Seguridad Zero-Trust, Enmascaramiento y Retención</h2>
          <p>Implementamos arquitectura de seguridad Zero-Trust con Row Level Security (RLS) estricto en todas las tablas (políticas <code className="text-accent">USING</code> y <code className="text-accent">WITH CHECK</code> por <code className="text-accent">auth.uid() = owner/user_id</code>), aislamiento anti-IDOR, tokens cifrados y control de sesiones por dispositivo. Los registros de auditoría, webhooks y eventos sanitizan automáticamente correos, teléfonos, documentos, alias/CBU/CVU, Bearers y claves; las vistas operativas muestran datos parcialmente enmascarados y las consultas públicas jamás exponen PII ni cuentas bancarias. Los datos se conservan durante la vigencia contractual de la cuenta del estudio o conforme a las obligaciones legales aplicables.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">4. Derechos del Titular (Acceso, Rectificación y Supresión)</h2>
          <p>Los titulares de los datos pueden ejercer en todo momento sus derechos de acceso, rectificación y supresión enviando su solicitud a <a className="text-accent hover:underline" href="mailto:digitomic1@gmail.com">digitomic1@gmail.com</a>. La Agencia de Acceso a la Información Pública (AAIP), Órgano de Control de la Ley 25.326, tiene la atribución de atender denuncias y reclamos.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/terms">Términos y Condiciones</a><a className="text-accent hover:underline" href="/disclaimer">Descargo de Responsabilidad</a><a className="text-accent hover:underline" href="/login">Volver al inicio</a></div>
      </div>
    </main>
  );
}
