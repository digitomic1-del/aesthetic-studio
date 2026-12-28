import { resolveDeviceId } from './device';
import { APPCOMMAND_API_KEY, PANEL_URL } from './config';
import { supabase, cloudConfigured } from './cloud';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { clearAccessSnapshot, evaluateOfflineAccess, loadAccessSnapshot, saveAccessSnapshot } from './accessCache';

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
  hours_left?: number;
  min_supported_version?: string;
  update_url?: string | null;
  offline_grace_hours?: number;
  last_verified_at?: string | null;
  max_devices?: number;
  device_count?: number;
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
    body: JSON.stringify({
      device_id: deviceId,
      app_version: appVersion,
      api_key: APPCOMMAND_API_KEY,
      app: "aesthetic-studio",
      device_kind: "mobile",
      platform: Platform.OS,
    }),
  });
}

async function offlineFallback(userId: string | undefined, reason: string): Promise<AppAccess> {
  if (!userId) return { ok: false, blocked: true, reason, access: reason, message: "Sin conexión y sin verificación previa." };
  const cached = evaluateOfflineAccess(await loadAccessSnapshot(userId));
  if (cached) return cached;
  return { ok: false, blocked: true, reason, access: reason, message: "Sin conexión. Tu verificación de acceso venció; reconectá para validar." };
}

export async function checkAppAccess(userId?: string): Promise<AppAccess> {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base || !APPCOMMAND_API_KEY || !cloudConfigured) return { ok: true, mode: "user", access: "no_panel" };
  const deviceId = await resolveDeviceId();
  const appVersion = String((Constants.expoConfig as any)?.version || (Constants as any)?.nativeAppVersion || "1.0.0");
  const token = await freshAccessToken().catch(() => "");
  if (!token) {
    if (userId) await clearAccessSnapshot(userId);
    return { ok: false, blocked: true, reason: "missing_session", access: "missing_session", message: "Iniciá sesión para usar la app." };
  }

  let res: Response;
  try {
    res = await postAccess(token, deviceId, appVersion);
  } catch {
    return offlineFallback(userId, "offline_network");
  }
  let json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    const { data, error } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null }, error: true }));
    const retryToken = !error && data.session?.access_token ? data.session.access_token : "";
    if (retryToken && retryToken !== token) {
      try {
        res = await postAccess(retryToken, deviceId, appVersion);
        json = await res.json().catch(() => ({}));
      } catch {
        return offlineFallback(userId, "offline_network");
      }
    }
    if (!res.ok) {
      if (userId) await clearAccessSnapshot(userId);
      return {
        ok: false, blocked: true, reason: "session_expired", access: (json as any)?.reason || "unauthorized",
        message: "Tu sesión venció. Iniciá sesión de nuevo.",
      };
    }
  }

  if (!res.ok) {
    const reason = String((json as any)?.reason || (json as any)?.error || `http_${res.status}`);
    const hardBlock = reason === "kill_switch" || reason === "version_blocked" || reason === "update_required" || res.status === 403 || res.status === 426;
    const message = String((json as any)?.message || `No se pudo verificar el acceso (HTTP ${res.status}).`);
    if (!hardBlock) {
      if (res.status === 429 || res.status >= 500) return offlineFallback(userId, `soft_${reason}`);
      return { ok: true, mode: "user", access: `soft_${reason}`, message };
    }
    if (userId) await clearAccessSnapshot(userId);
    return {
      ok: false, blocked: true, reason, message,
      update_url: (json as any)?.update_url || null,
      min_supported_version: (json as any)?.min_supported_version,
    };
  }
  const access = json as AppAccess;
  if (userId) {
    if (access.ok && !access.blocked) await saveAccessSnapshot(userId, access);
    else await clearAccessSnapshot(userId);
  }
  return access;
}
