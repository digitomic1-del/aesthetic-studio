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

  const admin = createAdminClient();
  const { data: plan } = await admin
    .from("app_plans")
    .select("code,name,price,currency,duration_days,is_active")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("price", { ascending: true })
    .limit(1)
    .maybeSingle();
  const amount = Number((plan as any)?.price ?? 0);
  const currency = String((plan as any)?.currency || cfg.currency || "ARS");
  const durationDays = Math.max(1, Number((plan as any)?.duration_days ?? cfg.billing_cycle_days ?? 30));
  const planName = String((plan as any)?.name || "Membresía");
  const planCode = String((plan as any)?.code || "plan");
  if (!plan || !Number.isFinite(amount) || amount <= 0) return NextResponse.redirect(new URL("/dashboard/billing?status=error&reason=invalid_plan_price", req.url));

  const site = baseUrl(req);
  const payerEmail = user.email || "";

  try {
    if (type === "recurring") {
      if (!cfg.allow_recurring_subscription) return NextResponse.redirect(new URL("/dashboard/billing?status=disabled", req.url));
      const body = {
        reason: `Membresía AppCommand Center - ${planName}`,
        auto_recurring: {
          frequency: durationDays,
          frequency_type: "days",
          transaction_amount: amount,
          currency_id: currency,
        },
        back_url: `${site}/dashboard/billing?status=approved&type=recurring`,
        payer_email: payerEmail,
        external_reference: `appm:${user.id}:${planCode}:`,
        status: "pending",
      };
      const r = await fetch("https://api.mercadopago.com/preapproval", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({} as any));
      if (!r.ok) return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=mp_${encodeURIComponent(String((j as any)?.message || r.status))}`, req.url));
      await admin.from("panel_profiles").update({ mp_preapproval_id: String((j as any).id || ""), updated_at: new Date().toISOString() }).eq("id", user.id);
      const init = (j as any).init_point || (j as any).sandbox_init_point;
      return NextResponse.redirect(init || new URL("/dashboard/billing?status=error&reason=no_init_point", req.url));
    }

    if (!cfg.allow_one_time_payment) return NextResponse.redirect(new URL("/dashboard/billing?status=disabled", req.url));
    const body = {
      items: [{ id: planCode, title: `Membresía ${planName} - AppCommand Center (${durationDays} días)`, quantity: 1, unit_price: amount, currency_id: currency }],
      payer: payerEmail ? { email: payerEmail } : undefined,
      external_reference: `appm:${user.id}:${planCode}:`,
      back_urls: {
        success: `${site}/dashboard/billing?status=approved&type=one_time`,
        pending: `${site}/dashboard/billing?status=pending&type=one_time`,
        failure: `${site}/dashboard/billing?status=failure&type=one_time`,
      },
      auto_return: "approved",
      notification_url: `${site}/api/mp/webhook`,
      statement_descriptor: "APPCOMMAND",
      metadata: { user_id: user.id, kind: "one_time", plan_code: planCode, plan_name: planName, duration_days: durationDays },
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({} as any));
    if (!r.ok) return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=mp_${encodeURIComponent(String((j as any)?.message || r.status))}`, req.url));
    const init = (j as any).init_point || (j as any).sandbox_init_point;
    return NextResponse.redirect(init || new URL("/dashboard/billing?status=error&reason=no_init_point", req.url));
  } catch (e: any) {
    return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=${encodeURIComponent(e?.message || "checkout_error")}`, req.url));
  }
}
