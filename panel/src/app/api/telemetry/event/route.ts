import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { api_key, device_id, event_type, screen, session_id, payload } = body || {};
  if (!api_key || !device_id) return NextResponse.json({ error: "missing api_key/device_id" }, { status: 400 });
  const { data, error } = await sb().rpc("device_event", {
    p_api_key: api_key,
    p_device_id: device_id,
    p_session_id: session_id || null,
    p_event_type: event_type || "custom",
    p_screen: screen || "",
    p_payload: payload || {},
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data);
}
