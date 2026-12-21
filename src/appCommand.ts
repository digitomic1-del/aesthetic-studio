import { getDeviceId, isCreatorHardware } from "./device";
import { SUPABASE_ANON_KEY, SUPABASE_URL, APPCOMMAND_API_KEY, PANEL_URL, APP_SIGNATURE_SECRET } from "./config";
import Constants from "expo-constants";
import * as Application from "expo-application";
import { Platform } from "react-native";

const DEVICE_KEY = "appcommand_device_id";
const SESSION_KEY = "appcommand_session_id";

let sessionId: string | null = null;
let timer: any = null;
let currentScreen = "";
let started = false;
let blockedReason: string | null = null;

async function getOrCreateDeviceId() {
  const existing = getDeviceId();
  if (existing) return existing;
  try {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    const saved = await AsyncStorage.getItem(DEVICE_KEY);
    if (saved) return saved;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function appVersion() {
  return String((Constants.expoConfig as any)?.version || (Constants as any)?.nativeAppVersion || "1.0.0");
}
function buildNumber() {
  return String(Application.nativeBuildVersion || (Constants.expoConfig as any)?.android?.versionCode || "");
}

async function hmacHex(secret: string, message: string) {
  // Minimal HMAC-SHA256 using Web Crypto when available.
  const g: any = globalThis as any;
  if (g.crypto?.subtle) {
    const enc = new TextEncoder();
    const key = await g.crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await g.crypto.subtle.sign("HMAC", key, enc.encode(message));
    return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "";
}

async function signedHeaders(deviceId: string) {
  const version = appVersion();
  const ts = String(Date.now());
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  headers["x-app-version"] = version;
  headers["x-app-timestamp"] = ts;
  headers["x-device-id"] = deviceId;
  if (APP_SIGNATURE_SECRET) {
    const sig = await hmacHex(APP_SIGNATURE_SECRET, `${ts}.${version}.${deviceId}`);
    if (sig) headers["x-app-signature"] = sig;
  }
  return headers;
}

async function postPanel(path: string, body: any) {
  const base = (PANEL_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("no_panel_url");
  const deviceId = String(body?.device_id || body?.p_device_id || "");
  const res = await fetch(`${base}${path}`, { method: "POST", headers: await signedHeaders(deviceId), body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403 || res.status === 426) {
    blockedReason = String((json as any)?.message || (json as any)?.error || "blocked");
    throw new Error(blockedReason);
  }
  if (!res.ok) throw new Error((json as any)?.message || (json as any)?.error || `HTTP ${res.status}`);
  return json;
}

async function postRpc(fn: string, body: any) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
  return json;
}

export async function appCommandHeartbeat(reason = "heartbeat") {
  if (!APPCOMMAND_API_KEY || blockedReason) return null;
  try {
    const deviceId = await getOrCreateDeviceId();
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    if (!sessionId) sessionId = await AsyncStorage.getItem(SESSION_KEY);
    const payload = {
      api_key: APPCOMMAND_API_KEY,
      device_id: deviceId,
      role: "user",
      model: (Constants as any)?.deviceName || "",
      brand: Platform.OS === "android" ? "Android" : "Apple",
      os_version: String(Platform.Version ?? ""),
      sdk_int: typeof Platform.Version === "number" ? Platform.Version : null,
      app_version: appVersion(),
      build_number: buildNumber(),
      screen: currentScreen,
      battery: null,
      network: "",
      session_id: sessionId,
      metadata: { reason, platform: Platform.OS, creator_hardware: isCreatorHardware() },
    };
    const data = (PANEL_URL ? await postPanel("/api/telemetry/heartbeat", payload) : await postRpc("device_heartbeat", {
      p_api_key: payload.api_key, p_device_id: payload.device_id, p_role: payload.role, p_model: payload.model, p_brand: payload.brand,
      p_os_version: payload.os_version, p_sdk_int: payload.sdk_int, p_app_version: payload.app_version, p_build_number: payload.build_number,
      p_screen: payload.screen, p_battery: payload.battery, p_network: payload.network, p_session_id: payload.session_id, p_metadata: payload.metadata,
    }));
    if (data?.session_id) { sessionId = data.session_id; await AsyncStorage.setItem(SESSION_KEY, data.session_id); }
    return data;
  } catch {
    return null;
  }
}

export function trackAppCommandScreen(screen: string) {
  currentScreen = screen;
  void appCommandHeartbeat("screen");
}

export async function logAppCommandCrash(message: string, stacktrace = "", severity: "fatal" | "error" | "warn" | "info" = "error") {
  if (!APPCOMMAND_API_KEY || blockedReason) return;
  try {
    const deviceId = await getOrCreateDeviceId();
    const body = { api_key: APPCOMMAND_API_KEY, device_id: deviceId, app_version: appVersion(), severity, message: String(message || "").slice(0, 2000), stacktrace: String(stacktrace || "").slice(0, 8000), screen: currentScreen, context: { platform: Platform.OS } };
    if (PANEL_URL) await postPanel("/api/telemetry/crash", body);
    else await postRpc("device_log_crash", { p_api_key: body.api_key, p_device_id: body.device_id, p_app_version: body.app_version, p_severity: body.severity, p_message: body.message, p_stacktrace: body.stacktrace, p_screen: body.screen, p_context: body.context });
  } catch {}
}

export function startAppCommand() {
  if (started || !APPCOMMAND_API_KEY) return;
  started = true;
  void appCommandHeartbeat("open");
  timer = setInterval(() => { void appCommandHeartbeat("interval"); }, 60000);
}

export function stopAppCommand() {
  if (timer) { clearInterval(timer); timer = null; }
  started = false;
}

export async function resetAppCommandSession() {
  stopAppCommand();
  sessionId = null;
  currentScreen = "";
  blockedReason = null;
  try {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.removeItem(SESSION_KEY);
  } catch {}
}

export function appCommandEnabled() { return APPCOMMAND_API_KEY.length > 10; }
export function appCommandBlockedReason() { return blockedReason; }
