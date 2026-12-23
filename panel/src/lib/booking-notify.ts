import { createAdminClient } from "@/lib/supabase/admin";

type NotifyResult = { ok: boolean; skipped?: string; error?: string };

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] || c));
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("es-AR", {
      weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
      timeZone: "America/Argentina/Buenos_Aires",
    });
  } catch { return iso; }
}

export async function sendBookingConfirmationEmail(args: { appointmentId: string; ownerId?: string | null }): Promise<NotifyResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, skipped: "missing_resend_api_key" };

  const admin = createAdminClient();
  let q = admin.from("appointment_requests")
    .select("id,owner,public_slug,client_name,customer_email,service_name,services,staff_name,starts_at,slot_starts_at,booking_code,status,approval_status,deposit_status")
    .eq("id", args.appointmentId);
  if (args.ownerId) q = q.eq("owner", args.ownerId);
  const { data: appt, error } = await q.maybeSingle();
  if (error || !appt) return { ok: false, error: "appointment_not_found" };

  const to = String((appt as any).customer_email || "").trim().toLowerCase();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, skipped: "no_customer_email" };

  const status = String((appt as any).status || "");
  const approved = String((appt as any).approval_status || "") === "approved" || status === "accepted" || status === "confirmed";
  if (!approved) return { ok: false, skipped: "not_confirmed" };

  const { data: profile } = await admin.from("profiles").select("business_name,slug").eq("id", (appt as any).owner).maybeSingle();
  const business = String((profile as any)?.business_name || "Tu estudio").trim() || "Tu estudio";
  const slug = String((appt as any).public_slug || (profile as any)?.slug || "").trim();
  const site = (process.env.NEXT_PUBLIC_APP_URL || "https://panel-five-ecru.vercel.app").replace(/\/$/, "");
  const manageUrl = slug ? `${site}/reservar/${encodeURIComponent(slug)}` : site;
  const when = fmtDate((appt as any).starts_at || (appt as any).slot_starts_at);
  const service = String((appt as any).service_name || (Array.isArray((appt as any).services) ? (appt as any).services[0] : "") || "Turno");
  const staff = String((appt as any).staff_name || "").trim();
  const code = String((appt as any).booking_code || "").trim();
  const client = String((appt as any).client_name || "Hola").trim();

  const subject = `Turno confirmado - ${business}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f4f2;font-family:Arial,sans-serif;color:#2b2b2b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #eee;padding:28px;">
      <tr><td>
        <div style="font-size:12px;letter-spacing:1px;color:#a07c6a;text-transform:uppercase;font-weight:700;">Comprobante de turno</div>
        <h1 style="margin:10px 0 6px;font-size:24px;line-height:1.2;color:#1f1f1f;">${esc(business)}</h1>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.6;">Hola ${esc(client)}, tu turno qued\u00f3 confirmado.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.7;">
          <tr><td style="padding:8px 0;color:#777;width:140px;">Servicio</td><td style="padding:8px 0;font-weight:600;">${esc(service)}</td></tr>
          ${staff ? `<tr><td style="padding:8px 0;color:#777;">Profesional</td><td style="padding:8px 0;font-weight:600;">${esc(staff)}</td></tr>` : ""}
          <tr><td style="padding:8px 0;color:#777;">Fecha y hora</td><td style="padding:8px 0;font-weight:600;">${esc(when)}</td></tr>
          ${code ? `<tr><td style="padding:8px 0;color:#777;">C\u00f3digo</td><td style="padding:8px 0;font-weight:600;">${esc(code)}</td></tr>` : ""}
        </table>
        <div style="margin:22px 0;">
          <a href="${manageUrl}" style="display:inline-block;background:#c89b7b;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:700;font-size:14px;">Ver o gestionar mi turno</a>
        </div>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#777;">Si necesit\u00e1s reprogramar o cancelar, us\u00e1 el bot\u00f3n de autogesti\u00f3n. Este mensaje fue enviado autom\u00e1ticamente.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;

  const from = process.env.RESEND_FROM_EMAIL || "Aesthetic Studio <onboarding@resend.dev>";
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    return { ok: false, error: `resend_${resp.status}:${detail.slice(0, 200)}` };
  }
  return { ok: true };
}
