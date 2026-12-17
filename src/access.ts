import { getDeviceId } from "./device";
import { APPCOMMAND_API_KEY, PANEL_URL } from "./config";
import { supabase, cloudConfigured } from "./cloud";
import Constants from "expo-constants";

export type AppAccess = {
  ok: boolean;
  blocked?: boolean;
  role?: "developer" | "user";
  mode?: "developer" | "user";
  access?: string;
  reason?: string;
  message?: string;
  subscription_end?: string | null;
  days_left?: number;
  min_supported_version?: string;
};

export async function checkAppAccess(): Promise<AppAccess> {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base || !APPCOMMAND_API_KEY || !cloudConfigured) return { ok: true, mode: "user", access: "no_panel" };
  const deviceId = getDeviceId();
  const appVersion = String((Constants.expoConfig as any)?.version || (Constants as any)?.nativeAppVersion || "1.0.0");
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token || "";
  if (!token) return { ok: true, mode: "user", access: "no_session" };
  const res = await fetch(`${base}/api/app/access`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
      "x-app-version": appVersion,
      "x-device-id": deviceId,
      "x-app-key": APPCOMMAND_API_KEY,
    },
    body: JSON.stringify({ device_id: deviceId, app_version: appVersion, api_key: APPCOMMAND_API_KEY, app: "aesthetic-studio" }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, blocked: true, reason: (json as any)?.reason || (json as any)?.error || "access_error", message: (json as any)?.message || `HTTP ${res.status}`, ...(json as any) };
  return json as AppAccess;
}
