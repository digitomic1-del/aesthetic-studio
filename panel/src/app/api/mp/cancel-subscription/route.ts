import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

async function mpCancelPreapproval(preapprovalId: string) {
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) throw new Error("mp_not_configured");
  const r = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(preapprovalId)}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "cancelled" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j?.message || `mp_${r.status}`));
  return j;
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));

  const admin = createAdminClient();
  const { data: profile } = await admin.from("panel_profiles").select("id,mp_preapproval_id,payment_type").eq("id", user.id).maybeSingle();
  const preapprovalId = profile?.mp_preapproval_id ? String(profile.mp_preapproval_id) : "";
  if (!preapprovalId) return NextResponse.redirect(new URL("/dashboard/billing?status=error&reason=no_subscription", req.url));

  try {
    await mpCancelPreapproval(preapprovalId);
  } catch (e: any) {
    const msg = String(e?.message || "");
    if (!/cancel|not.?found|already/i.test(msg)) {
      return NextResponse.redirect(new URL(`/dashboard/billing?status=error&reason=${encodeURIComponent(msg || "cancel_error")}`, req.url));
    }
  }

  await admin.from("panel_profiles").update({ updated_at: new Date().toISOString() }).eq("id", user.id);
  await admin.from("panel_payment_logs").insert({
    user_id: user.id,
    user_email: user.email || "",
    payment_type: "recurring",
    amount: 0,
    currency: "ARS",
    status: "cancelled",
    mp_transaction_id: `cancel:${preapprovalId}:${Date.now()}`,
    payment_date: new Date().toISOString(),
    valid_until: null,
    raw: { action: "cancel_subscription", mp_preapproval_id: preapprovalId },
  });

  return NextResponse.redirect(new URL("/dashboard/billing?status=cancelled_subscription", req.url));
}

export async function GET() {
  return NextResponse.json({ ok: true, hint: "POST to cancel recurring subscription" });
}
