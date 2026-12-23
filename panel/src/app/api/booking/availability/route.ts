import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimitByIp } from "@/lib/security";

export const runtime = "nodejs";

function parseDay(dateKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return null;
  const start = new Date(Date.UTC(y, m - 1, d, 3, 0, 0));
  const end = new Date(start.getTime() + 86_400_000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function GET(req: NextRequest) {
  const rl = rateLimitByIp(req, "booking-availability", 90, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiadas consultas. Probá en un minuto." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.retryAfterMs || 60_000) / 1000)) } },
    );
  }
  const params = new URL(req.url).searchParams;
  const slug = String(params.get("slug") || "").trim().toLowerCase();
  const dateKey = String(params.get("date") || "").trim();
  if (!/^[a-z0-9-]{6,64}$/.test(slug)) return NextResponse.json({ error: "enlace_invalido" }, { status: 404 });
  const day = parseDay(dateKey);
  if (!day) return NextResponse.json({ error: "fecha_invalida" }, { status: 400 });

  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("get_public_booking_profile", { p_slug: slug });
  const prof = Array.isArray(rows) ? rows[0] : null;
  if (!prof?.owner) return NextResponse.json({ error: "enlace_invalido" }, { status: 404 });

  const nowIso = new Date().toISOString();
  const [{ data: booked }, { data: slots }] = await Promise.all([
    admin.from("appointment_requests")
      .select("starts_at")
      .eq("owner", prof.owner)
      .not("starts_at", "is", null)
      .gte("starts_at", day.start)
      .lt("starts_at", day.end)
      .not("status", "in", "(cancelled,rejected)")
      .limit(200),
    admin.from("slots")
      .select("id,starts_at")
      .eq("owner", prof.owner)
      .eq("status", "open")
      .gte("starts_at", nowIso)
      .lt("starts_at", day.end)
      .order("starts_at")
      .limit(120),
  ]);

  const occupied = Array.from(new Set(
    (booked || [])
      .map((r: any) => String(r?.starts_at || ""))
      .filter((iso) => iso && iso >= day.start && iso < day.end),
  )).sort();

  const occupiedSet = new Set(occupied);
  const openSlots = (slots || [])
    .map((s: any) => ({ id: String(s.id), starts_at: String(s.starts_at) }))
    .filter((s) => s.starts_at >= day.start && s.starts_at < day.end && !occupiedSet.has(s.starts_at));

  return NextResponse.json(
    { date: dateKey, occupied, slots: openSlots },
    { headers: { "Cache-Control": "no-store" } },
  );
}
