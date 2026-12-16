import { getDeviceId, isCreatorHardware } from "./device";
import { SUPABASE_ANON_KEY, SUPABASE_URL, APPCOMMAND_API_KEY } from "./config";
import Constants from "expo-constants";
import * as Application from "expo-application";
import { Platform } from "react-native";

const DEVICE_KEY = "appcommand_device_id";
const SESSION_KEY = "appcommand_session_id";

let sessionId: string | null = null;
let timer: any = null;
let currentScreen = "";
let started = false;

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
  if (!APPCOMMAND_API_KEY) return null;
  try {
    const deviceId = await getOrCreateDeviceId();
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    if (!sessionId) sessionId = await AsyncStorage.getItem(SESSION_KEY);
    const data = await postRpc("device_heartbeat", {
      p_api_key: APPCOMMAND_API_KEY,
      p_device_id: deviceId,
      p_role: "user",
      p_model: (Constants as any)?.deviceName || "",
      p_brand: Platform.OS === "android" ? "Android" : "Apple",
      p_os_version: String(Platform.Version ?? ""),
      p_sdk_int: typeof Platform.Version === "number" ? Platform.Version : null,
      p_app_version: appVersion(),
      p_build_number: buildNumber(),
      p_screen: currentScreen,
      p_battery: null,
      p_network: "",
      p_session_id: sessionId,
      p_metadata: { reason, platform: Platform.OS, creator_hardware: isCreatorHardware() },
    });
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
  if (!APPCOMMAND_API_KEY) return;
  try {
    const deviceId = await getOrCreateDeviceId();
    await postRpc("device_log_crash", {
      p_api_key: APPCOMMAND_API_KEY,
      p_device_id: deviceId,
      p_app_version: appVersion(),
      p_severity: severity,
      p_message: String(message || "").slice(0, 2000),
      p_stacktrace: String(stacktrace || "").slice(0, 8000),
      p_screen: currentScreen,
      p_context: { platform: Platform.OS },
    });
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

export function appCommandEnabled() { return APPCOMMAND_API_KEY.length > 10; }
