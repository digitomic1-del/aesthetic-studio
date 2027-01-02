import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPrimaryApp } from "@/lib/primary-app";
import { rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function normalizeSponsorUrl(raw: string | null | undefined) {
  const v = String(raw || "").trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  return `https://${v}`;
}

export async function GET(req: NextRequest) {
  const rl = rateLimitByIp(req, "booking-profile", 90, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiadas consultas. Probá en un minuto." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.retryAfterMs || 60_000) / 1000)) } },
    );
  }
  const slug = String(new URL(req.url).searchParams.get("slug") || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{6,64}$/.test(slug)) return NextResponse.json({ error: "enlace_invalido" }, { status: 404 });

  const admin = createAdminClient();
  const { data: rows, error } = await admin.rpc("get_public_booking_profile", { p_slug: slug });
  if (error) return NextResponse.json({ error: "perfil_no_disponible" }, { status: 404 });
  const prof = Array.isArray(rows) ? rows[0] : null;
  if (!prof?.owner) return NextResponse.json({ error: "enlace_invalido" }, { status: 404 });
  if (prof.booking_enabled === false) return NextResponse.json({ error: "reservas_pausadas" }, { status: 403 });

  const [{ data: services }, { data: staffRows }, primaryApp, { data: appByMembership }] = await Promise.all([
    admin.from("public_services").select("id,local_id,name,description,price,duration_minutes").eq("owner", prof.owner).eq("active", true).order("name"),
    admin.rpc("get_public_booking_staff", { p_slug: slug }),
    getPrimaryApp(admin).catch(() => null),
    admin.from("app_memberships").select("app_id").eq("user_id", prof.owner).maybeSingle(),
  ]);
  let apps: any = primaryApp || null;
  if (!apps && (appByMembership as any)?.app_id) {
    const { data: byId } = await admin.from("apps").select("*").eq("id", (appByMembership as any).app_id).maybeSingle();
    apps = byId || null;
  }
  if (!apps) {
    const { data: fallback } = await admin.from("apps").select("*").order("created_at", { ascending: true }).limit(1).maybeSingle();
    apps = fallback || null;
  }

  const sponsorUrl = normalizeSponsorUrl(apps?.sponsor_url);
  const data = {
    profile: {
      owner: prof.owner,
      slug: prof.slug,
      business_name: prof.business_name,
      logo_url: prof.logo_url || null,
      deposit_percent: Number(prof.deposit_percent ?? 30),
      deposit_mode: String(prof.deposit_mode || "percent"),
      refund_window_hours: Number(prof.refund_window_hours ?? 24),
      auto_accept_deposits: Boolean(prof.auto_accept_deposits),
      reschedule_enabled: prof.reschedule_enabled !== false,
      cancel_enabled: prof.cancel_enabled !== false,
      booking_enabled: prof.booking_enabled !== false,
      booking_fee_enabled: Boolean(apps?.booking_fee_enabled),
      address_text: prof.address_text || null,
      google_maps_url: prof.google_maps_url || null,
      instagram_url: prof.instagram_url || null,
      whatsapp_contact: prof.whatsapp_contact || null,
      schedule_summary: prof.schedule_summary || null,
      bio_description: prof.bio_description || null,
    },
    staff: (Array.isArray(staffRows) ? staffRows : []).map((s: any) => ({
      id: String(s.id),
      name: String(s.name || ""),
      role_label: String(s.role_label || ""),
    })),
    services: (services || []).map((s: any) => ({
      id: s.id,
      local_id: s.local_id,
      name: s.name,
      description: s.description || "",
      price: Number(s.price || 0),
      duration_minutes: Number(s.duration_minutes || 60),
    })),
    sponsor: apps?.sponsor_enabled && apps?.sponsor_show_in_booking && sponsorUrl ? {
      title: apps.sponsor_title || "Marca aliada",
      rubro: apps.sponsor_rubro || "",
      cta_type: apps.sponsor_cta_type || "catalogo",
      cta_text: apps.sponsor_cta_text || (apps.sponsor_cta_type === "whatsapp" ? "WhatsApp" : apps.sponsor_cta_type === "instagram" ? "Instagram" : "Ver catálogo"),
      url: sponsorUrl,
    } : null,
  };

  return NextResponse.json(data, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
