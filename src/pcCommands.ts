import { getDeviceId } from "./device";
import { APPCOMMAND_API_KEY, SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

export function pcCommandsEnabled() {
  return APPCOMMAND_API_KEY.length > 10;
}

export async function sendVoiceCommandToPC(transcribedText: string, actionType = "voice_task") {
  const text = String(transcribedText || "").trim();
  if (!text) throw new Error("Texto vacio");
  if (!APPCOMMAND_API_KEY) throw new Error("Falta APPCOMMAND_API_KEY");
  const deviceId = getDeviceId() || "unknown-device";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/device_send_pc_command`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify({ p_api_key: APPCOMMAND_API_KEY, p_device_id: deviceId, p_command_text: text, p_action_type: actionType || "voice_task" }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
  return json as { ok: boolean; id: string; status: string };
}
