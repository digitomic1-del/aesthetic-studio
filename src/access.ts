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

function isNavigatorOfflineHint(): boolean {
  if (Platform.OS !== 'web') return false;
  try { return typeof navigator !== 'undefined' && navigator.onLine === false; } catch { return false; }
}

function isTransportError(e: unknown): boolean {
  const msg = String((e as any)?.message || e || '').toLowerCase();
  const name = String((e as any)?.name || '').toLowerCase();
  return name === 'typeerror' || name === 'aborterror' || msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed') || msg.includes('timeout') || msg.includes('abort');
}

async function postAccess(token: string, deviceId: string, appVersion: string, timeoutMs = 12000): Promise<Response> {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch {} }, timeoutMs) : null;
  try {
    return await fetch(`${base}/api/app/access`, {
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
      signal: ctrl?.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function postAccessWithRetry(token: string, deviceId: string, appVersion: string): Promise<Response> {
  const delays = [0, 500, 1500];
  let lastErr: unknown = null;
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
    try {
      // En web siempre intentamos el fetch real. navigator.onLine es solo pista (no bloquea).
      return await postAccess(token, deviceId, appVersion);
    } catch (e) {
      lastErr = e;
      if (!isTransportError(e)) throw e;
    }
  }
  throw lastErr;
}

function transportMessage(e: unknown): string {
  const detail = String((e as any)?.message || e || "error de red").slice(0, 160);
  if (isNavigatorOfflineHint()) {
    return `Sin conexión a internet. Reconectá y la app validará tu acceso automáticamente. (${detail})`;
  }
  return `No se pudo contactar el servidor de verificación. Revisá tu conexión e intentá de nuevo. (${detail})`;
}

async function offlineFallback(userId: string | undefined, reason: string, err?: unknown): Promise<AppAccess> {
  const cached = userId ? await evaluateOfflineAccess(await loadAccessSnapshot(userId)) : null;
  if (cached) return cached;
  const msg = err ? transportMessage(err) : (isNavigatorOfflineHint()
    ? "Sin conexión a internet y no hay una verificación vigente guardada. Reconectá para validar tu acceso."
    : "No se pudo verificar el acceso por un problema de red y no hay una verificación vigente guardada. Revisá tu conexión.");
  return { ok: false, blocked: true, reason, access: reason, message: msg };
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
    res = await postAccessWithRetry(token, deviceId, appVersion);
  } catch (e) {
    return offlineFallback(userId, "offline_network", e);
  }
  let json = await res.json().catch(() => ({}));
  if (res.status === 401) {
    const { data, error } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null }, error: true }));
    const retryToken = !error && data.session?.access_token ? data.session.access_token : "";
    if (retryToken && retryToken !== token) {
      try {
        res = await postAccessWithRetry(retryToken, deviceId, appVersion);
        json = await res.json().catch(() => ({}));
      } catch (e) {
        return offlineFallback(userId, "offline_network", e);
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
    const message = String((json as any)?.message || `No se pudo verificar el acceso (HTTP ${res.status}).`);
    if (res.status === 429 || res.status >= 500) {
      const offline = await offlineFallback(userId, `soft_${reason}`);
      if (offline && offline.ok && !offline.blocked) return offline;
    }
    if (userId) await clearAccessSnapshot(userId);
    return {
      ok: false,
      blocked: true,
      reason,
      message,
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
