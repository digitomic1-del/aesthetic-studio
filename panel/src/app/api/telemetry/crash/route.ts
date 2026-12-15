import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const sb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const { api_key, device_id, message } = body || {};
  if (!api_key || !device_id || !message) return NextResponse.json({ error: "missing fields" }, { status: 400 });
  const { data, error } = await sb().rpc("device_log_crash", {
    p_api_key: api_key,
    p_device_id: device_id,
    p_app_version: body.app_version || "",
    p_severity: body.severity || "error",
    p_message: message,
    p_stacktrace: body.stacktrace || "",
    p_screen: body.screen || "",
    p_context: body.context || {},
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data);
}
