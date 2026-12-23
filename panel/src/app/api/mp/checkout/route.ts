import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMembershipConfig } from "@/lib/auth-profile";
import { rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";

function baseUrl(req: Request) {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}

export async function GET(req: Request) {
  const rl = rateLimitByIp(req, "mp-checkout", 20, 60_000);
  if (!rl.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.ceil((rl.retryAfterMs || 60000) / 1000)) } });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));

  const url = new URL(req.url);
  const type = url.searchParams.get("type") === "recurring" ? "recurring" : "one_time";
  const cfg = await getMembershipConfig();
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) return NextResponse.redirect(new URL("/dashboard/billing?status=error&reason=mp_not_configured", req.url));

  const amount = Number(cfg.price);
  const site = baseUrl(req);
  const payerEmail = user.email || "";

  try {
    if (type === "recurring") {
      if (!cfg.allow_recurring_subscription) return NextResponse.redirect(new URL("/dashboard/billing?status=disabled", req.url));
      const body = {
        reason: "Membresía AppCommand Center",
        auto_recurring: {
          frequency: cfg.billing_cycle_days,
          frequency_type: "days",
          transaction_amount: amount,
          currency_id: cfg.currency || "ARS",
        },
        back_url: `${site}/dashboard/billing?status=approved&type=recurring`,
        payer_email: payerEmail,
        external_reference: user.id,
        status: "pending",
      };
      const r = await fetch("https://api.mercadopago.com/preapproval", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=mp_${encodeURIComponent(String(j?.message || r.status))}`, req.url));
      const admin = createAdminClient();
      await admin.from("panel_profiles").update({ mp_preapproval_id: String(j.id || ""), updated_at: new Date().toISOString() }).eq("id", user.id);
      const init = j.init_point || j.sandbox_init_point;
      return NextResponse.redirect(init || new URL("/dashboard/billing?status=error&reason=no_init_point", req.url));
    }

    if (!cfg.allow_one_time_payment) return NextResponse.redirect(new URL("/dashboard/billing?status=disabled", req.url));
    const body = {
      items: [{ id: "membership-1m", title: "Membresía Mensual AppCommand Center", quantity: 1, unit_price: amount, currency_id: cfg.currency || "ARS" }],
      payer: payerEmail ? { email: payerEmail } : undefined,
      external_reference: user.id,
      back_urls: {
        success: `${site}/dashboard/billing?status=approved&type=one_time`,
        pending: `${site}/dashboard/billing?status=pending&type=one_time`,
        failure: `${site}/dashboard/billing?status=failure&type=one_time`,
      },
      auto_return: "approved",
      notification_url: `${site}/api/mp/webhook`,
      statement_descriptor: "APPCOMMAND",
      metadata: { user_id: user.id, kind: "one_time" },
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=mp_${encodeURIComponent(String(j?.message || r.status))}`, req.url));
    const init = j.init_point || j.sandbox_init_point;
    return NextResponse.redirect(init || new URL("/dashboard/billing?status=error&reason=no_init_point", req.url));
  } catch (e: any) {
    return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=${encodeURIComponent(e?.message || "checkout_error")}`, req.url));
  }
}
