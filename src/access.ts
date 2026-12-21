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
  access_status?: string;
  reason?: string;
  message?: string;
  subscription_end?: string | null;
  days_left?: number;
  min_supported_version?: string;
};

async function freshAccessToken(): Promise<string> {
  try {
    const { error } = await supabase.auth.getUser();
    if (!error) {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token || "";
      if (token) return token;
    }
  } catch {}
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session?.access_token) return data.session.access_token;
  } catch {}
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || "";
}

async function postAccess(token: string, deviceId: string, appVersion: string): Promise<Response> {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  return fetch(`${base}/api/app/access`, {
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
}

export async function checkAppAccess(): Promise<AppAccess> {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base || !APPCOMMAND_API_KEY || !cloudConfigured) return { ok: true, mode: "user", access: "no_panel" };
  const deviceId = getDeviceId();
  const appVersion = String((Constants.expoConfig as any)?.version || (Constants as any)?.nativeAppVersion || "1.0.0");
  const token = await freshAccessToken().catch(() => "");
  if (!token) return { ok: false, blocked: true, reason: "missing_session", access: "missing_session", message: "Iniciá sesión para usar la app." };

  let res = await postAccess(token, deviceId, appVersion);
  let json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    const { data, error } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null }, error: true }));
    const retryToken = !error && data.session?.access_token ? data.session.access_token : "";
    if (retryToken && retryToken !== token) {
      res = await postAccess(retryToken, deviceId, appVersion);
      json = await res.json().catch(() => ({}));
    }
    if (!res.ok) return {
      ok: false, blocked: true, reason: "session_expired", access: (json as any)?.reason || "unauthorized",
      message: "Tu sesión venció. Iniciá sesión de nuevo.",
    };
  }

  if (!res.ok) {
    const reason = String((json as any)?.reason || (json as any)?.error || `http_${res.status}`);
    const hardBlock = reason === "kill_switch" || reason === "version_blocked" || res.status === 403 || res.status === 426;
    const message = String((json as any)?.message || `No se pudo verificar el acceso (HTTP ${res.status}).`);
    if (!hardBlock) return { ok: true, mode: "user", access: `soft_${reason}`, message };
    return { ok: false, blocked: true, reason, message };
  }
  return json as AppAccess;
}
