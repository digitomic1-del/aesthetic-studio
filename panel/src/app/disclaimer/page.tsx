import type { Metadata } from "next";
export const metadata: Metadata = { title: "Descargo de Responsabilidad Integral - Aesthetic Studio" };
export default function DisclaimerPage() {
  return (
    <main className="min-h-screen p-6 bg-[radial-gradient(ellipse_at_top,#172554_0%,#090d14_55%)] text-text">
      <div className="max-w-3xl mx-auto card p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">Descargo de Responsabilidad Integral</h1>
          <p className="text-sm text-muted mt-1">Última actualización: 29 de diciembre de 2026 · República Argentina</p>
        </div>
        <p className="text-sm text-muted">
          El presente descargo integra y complementa los <a className="text-accent hover:underline" href="/terms">Términos y Condiciones</a> y la <a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a> de <strong>Aesthetic Studio</strong>, y resulta vinculante para quienes acceden o utilizan la plataforma en cualquier superficie (aplicación móvil, PWA, portal público de reservas y AppCommand Center), conforme al Código Civil y Comercial de la Nación, la Ley 25.326 de Protección de Datos Personales y la Ley 24.240 de Defensa del Consumidor.
        </p>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">1. Exclusividad SaaS y ajenidad a servicios estéticos o médicos</h2>
          <p><strong>Aesthetic Studio provee únicamente una plataforma tecnológica SaaS de gestión</strong> (agenda, reservas, fichas técnicas, consentimientos, stock, comisiones, facturación administrativa y asistentes operativos). No es centro estético, clínica, consultorio ni establecimiento sanitario; no presta tratamientos, procedimientos, diagnósticos, prescripciones ni asesoramiento médico o dermatológico, ni comercializa productos para aplicación sobre personas. La relación entre cada estudio y sus clientas es ajena a Aesthetic Studio, que no responde por la idoneidad profesional del centro, las técnicas empleadas, los productos utilizados, las reacciones adversas ni los resultados estéticos obtenidos.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">2. Asistentes de Inteligencia Artificial: carácter orientativo</h2>
          <p>Las sugerencias, textos y resúmenes generados por los asistentes de Inteligencia Artificial tienen finalidad <strong>exclusivamente orientativa y de apoyo administrativo</strong>, se emiten sin evaluación clínica y pueden contener imprecisiones. Su uso requiere <strong>revisión y validación humana obligatoria</strong> por parte de la profesional responsable antes de incorporarlos a fichas técnicas, comunicaciones con clientas o cualquier decisión operativa o sanitaria. Aesthetic Studio no garantiza exactitud, actualidad ni aptitud de dichos contenidos para fines diagnósticos o terapéuticos.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">3. Custodia de datos personales, imágenes y datos financieros (Ley 25.326)</h2>
          <p>Conforme a la Ley 25.326, <strong>cada estudio profesional actúa como Responsable del Tratamiento</strong> de los datos personales, imágenes &ldquo;antes y después&rdquo;, firmas de consentimiento y registros de sus clientas, mientras que Aesthetic Studio actúa como Encargado del Tratamiento y proveedor tecnológico. El estudio es responsable de obtener los consentimientos informados válidos y de ejercer los derechos de acceso, rectificación y supresión de las titulares.</p>
          <p><strong>Zero-Card-Data:</strong> Aesthetic Studio no solicita, procesa, transmite ni almacena números de tarjeta, códigos CVV/CVC ni fechas de vencimiento; todo cobro de membresías y señas se realiza íntegramente mediante <strong>Mercado Pago</strong> bajo su certificación PCI-DSS. Los alias, CBU/CVU, cuentas bancarias y demás datos de liquidación ingresados por el estudio se protegen con RLS estricto por propietario (<code className="text-accent">auth.uid() = owner/user_id</code>), cifrado en tránsito, enmascaramiento parcial en listados operativos y exclusión total de consultas públicas y registros de auditoría. Los logs y webhooks sanitizan automáticamente Bearers, claves, correos, teléfonos, documentos y cuentas, sin registrar datos de pago de las clientas.</p>
        </section>
        <section className="space-y-2 text-sm text-muted">
          <h2 className="text-base font-medium text-text">4. Limitación de responsabilidad, indemnidad y jurisdicción</h2>
          <p>En la máxima medida permitida por el derecho argentino, Aesthetic Studio no responde por daños indirectos, lucro cesante, pérdida de datos derivada de fallas de terceros (Mercado Pago, WhatsApp, Resend, conectividad, servicios cloud o proveedores de IA), ni por interrupciones ajenas a su control directo. La responsabilidad civil total acumulada de Aesthetic Studio frente a cada estudio, por cualquier concepto, queda limitada al <strong>monto efectivamente abonado en concepto de la última mensualidad de suscripción</strong> inmediatamente anterior al hecho generador, sin perjuicio de normas imperativas de orden público que no puedan ser renunciadas.</p>
          <p>El usuario se obliga a indemnizar y mantener indemne a Aesthetic Studio ante cualquier reclamo, sanción o daño originado en servicios prestados a clientas, contenido de fichas o imágenes cargadas, incumplimiento de obligaciones de consentimiento o uso indebido de la plataforma. Toda controversia se somete a los <strong>Tribunales Ordinarios de San Miguel de Tucumán, provincia de Tucumán, Argentina</strong>, con renuncia expresa a cualquier otro fuero o jurisdicción.</p>
        </section>
        <div className="pt-2 text-sm flex gap-4"><a className="text-accent hover:underline" href="/terms">Términos y Condiciones</a><a className="text-accent hover:underline" href="/privacy">Política de Privacidad</a><a className="text-accent hover:underline" href="/arrepentimiento">Arrepentimiento</a><a className="text-accent hover:underline" href="/login">Volver al inicio</a></div>
      </div>
    </main>
  );
}
