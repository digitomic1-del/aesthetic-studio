import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { api_key, device_id } = body || {};
  if (!api_key || !device_id) return NextResponse.json({ error: "missing api_key/device_id" }, { status: 400 });
  const { data, error } = await sb().rpc("device_heartbeat", {
    p_api_key: api_key,
    p_device_id: device_id,
    p_role: body.role || "user",
    p_model: body.model || "",
    p_brand: body.brand || "",
    p_os_version: body.os_version || "",
    p_sdk_int: body.sdk_int ?? null,
    p_app_version: body.app_version || "",
    p_build_number: body.build_number || "",
    p_screen: body.screen || "",
    p_battery: body.battery ?? null,
    p_network: body.network || "",
    p_session_id: body.session_id || null,
    p_metadata: body.metadata || {},
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data);
}
