/**
 * AppCommand Center SDK - React Native / Expo (TypeScript)
 * ---------------------------------------------------------
 * Requisitos: @react-native-async-storage/async-storage, expo-constants, expo-device, expo-application.
 * Uso:
 *   const ac = new AppCommandClient({ baseUrl: "https://<project>.supabase.co/rest/v1", apiKey: "<API_KEY>", appVersion: "1.0.0" });
 *   await ac.init();
 *   ac.trackScreen("home");
 *   ac.onBlocked((blocked, message) => setBlocked({ blocked, message }));
 *   ac.onUpdate((release) => showUpdateModal(release));
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Application from "expo-application";
import { Platform } from "react-native";

export type RemoteRelease = { version: string; apk_url: string; release_notes: string; force_update: boolean; min_supported_version: string };
export type PendingCommand = { id: string; type: string; title: string; body: string; payload: any };
export type HeartbeatResponse = {
  ok: boolean; device_row_id: string; session_id: string; is_blocked: boolean; block_message: string;
  role: "user" | "developer"; latest_release: RemoteRelease | null; remote_config: any; pending_command: PendingCommand | null; server_time: string;
};

export type AppCommandOptions = {
  baseUrl: string; // Supabase REST base: https://xxx.supabase.co/rest/v1  (o proxy /api/telemetry)
  apiKey: string;  // apps.api_key
  appVersion: string;
  buildNumber?: string;
  heartbeatMs?: number; // default 60000
  getAuthToken?: () => Promise<string | null>; // opcional: Supabase anon key para llamar RPC via PostgREST
  anonKey?: string; // alternativa a getAuthToken
  storageKey?: string;
};

const DEVICE_ID_KEY = "appcommand_device_id";
const SESSION_KEY = "appcommand_session_id";

export class AppCommandClient {
  private opts: Required<Pick<AppCommandOptions, "heartbeatMs" | "storageKey">> & AppCommandOptions;
  private deviceId = "";
  private sessionId: string | null = null;
  private timer: any = null;
  private currentScreen = "";
  private blockedHandlers: Array<(blocked: boolean, message: string) => void> = [];
  private updateHandlers: Array<(release: RemoteRelease) => void> = [];
  private commandHandlers: Array<(cmd: PendingCommand) => void> = [];
  private configHandlers: Array<(config: any) => void> = [];
  private lastReleaseVersion = "";

  constructor(opts: AppCommandOptions) {
    this.opts = { heartbeatMs: 60000, storageKey: DEVICE_ID_KEY, ...opts };
  }

  async init() {
    this.deviceId = await this.getOrCreateDeviceId();
    this.sessionId = await AsyncStorage.getItem(SESSION_KEY);
    await this.heartbeat("open");
    this.start();
    this.installGlobalErrorHandler();
    return this;
  }

  private async getOrCreateDeviceId() {
    const existing = await AsyncStorage.getItem(this.opts.storageKey);
    if (existing) return existing;
    const id = (Application.getAndroidId?.() || (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`));
    await AsyncStorage.setItem(this.opts.storageKey, id);
    return id;
  }

  private headers() {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    const key = this.opts.anonKey;
    if (key) { h["apikey"] = key; h["Authorization"] = `Bearer ${key}`; }
    return h;
  }

  private async callRpc<T>(fn: string, body: any): Promise<T> {
    const res = await fetch(`${this.opts.baseUrl.replace(/\/$/, "")}/rpc/${fn}`, {
      method: "POST", headers: this.headers(), body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
    return json as T;
  }

  async heartbeat(reason = "heartbeat") {
    try {
      const data = await this.callRpc<HeartbeatResponse>("device_heartbeat", {
        p_api_key: this.opts.apiKey,
        p_device_id: this.deviceId,
        p_role: "user", // nunca auto-promover; el panel asigna developer
        p_model: Device.modelName || "",
        p_brand: Device.brand || "",
        p_os_version: String(Platform.Version ?? ""),
        p_sdk_int: typeof Platform.Version === "number" ? Platform.Version : null,
        p_app_version: this.opts.appVersion,
        p_build_number: this.opts.buildNumber || String(Application.nativeBuildVersion || ""),
        p_screen: this.currentScreen,
        p_battery: null,
        p_network: "",
        p_session_id: this.sessionId,
        p_metadata: { reason, os: Platform.OS, device_year: Device.deviceYearClass || null },
      });
      if (data?.session_id) { this.sessionId = data.session_id; await AsyncStorage.setItem(SESSION_KEY, data.session_id); }
      this.blockedHandlers.forEach(fn => fn(!!data.is_blocked, data.block_message || ""));
      if (data?.remote_config) this.configHandlers.forEach(fn => fn(data.remote_config));
      if (data?.latest_release && data.latest_release.version && data.latest_release.version !== this.lastReleaseVersion) {
        if (this.isUpdateAvailable(this.opts.appVersion, data.latest_release)) {
          this.lastReleaseVersion = data.latest_release.version;
          this.updateHandlers.forEach(fn => fn(data.latest_release!));
        }
      }
      if (data?.pending_command) {
        this.commandHandlers.forEach(fn => fn(data.pending_command!));
        await this.ackCommand(data.pending_command.id).catch(() => {});
      }
      return data;
    } catch (e) {
      // silencioso: no romper la app por telemetrÃ­a
      return null;
    }
  }

  trackScreen(screen: string) {
    this.currentScreen = screen;
    this.heartbeat("screen").catch(() => {});
    this.callRpc("device_event", { p_api_key: this.opts.apiKey, p_device_id: this.deviceId, p_session_id: this.sessionId, p_event_type: "screen", p_screen: screen, p_payload: {} }).catch(() => {});
  }

  async logCrash(message: string, stacktrace = "", severity: "fatal" | "error" | "warn" | "info" = "error", context: any = {}) {
    try {
      await this.callRpc("device_log_crash", {
        p_api_key: this.opts.apiKey, p_device_id: this.deviceId, p_app_version: this.opts.appVersion,
        p_severity: severity, p_message: message, p_stacktrace: stacktrace, p_screen: this.currentScreen, p_context: context,
      });
    } catch {}
  }

  async ackCommand(commandId: string) {
    return this.callRpc("device_ack_command", { p_api_key: this.opts.apiKey, p_device_id: this.deviceId, p_command_id: commandId });
  }

  onBlocked(fn: (blocked: boolean, message: string) => void) { this.blockedHandlers.push(fn); return () => { this.blockedHandlers = this.blockedHandlers.filter(x => x !== fn); }; }
  onUpdate(fn: (release: RemoteRelease) => void) { this.updateHandlers.push(fn); return () => { this.updateHandlers = this.updateHandlers.filter(x => x !== fn); }; }
  onCommand(fn: (cmd: PendingCommand) => void) { this.commandHandlers.push(fn); return () => { this.commandHandlers = this.commandHandlers.filter(x => x !== fn); }; }
  onConfig(fn: (config: any) => void) { this.configHandlers.push(fn); return () => { this.configHandlers = this.configHandlers.filter(x => x !== fn); }; }

  start() { this.stop(); this.timer = setInterval(() => this.heartbeat("interval"), this.opts.heartbeatMs); }
  stop() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  private installGlobalErrorHandler() {
    const g: any = globalThis as any;
    const prev = g.ErrorUtils?.getGlobalHandler?.();
    g.ErrorUtils?.setGlobalHandler?.((error: any, isFatal?: boolean) => {
      this.logCrash(String(error?.message || error), String(error?.stack || ""), isFatal ? "fatal" : "error").catch(() => {});
      if (typeof prev === "function") prev(error, isFatal);
    });
  }

  private isUpdateAvailable(current: string, release: RemoteRelease) {
    const cmp = (a: string, b: string) => {
      const pa = a.split(".").map(n => parseInt(n, 10) || 0);
      const pb = b.split(".").map(n => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const da = pa[i] || 0, db = pb[i] || 0; if (da !== db) return da - db; }
      return 0;
    };
    if (cmp(current, release.version) >= 0) return false;
    if (release.min_supported_version && cmp(current, release.min_supported_version) < 0) return true;
    return true; // hay versiÃ³n nueva
  }

  /**
   * Envia una orden de voz/dictado a la PC (solo dispositivos developer).
   * La PC la ejecuta aunque estuviera apagada: queda pendiente en Supabase.
   */
  async sendVoiceCommandToPC(transcribedText: string, actionType = "voice_task") {
    const text = String(transcribedText || "").trim();
    if (!text) throw new Error("Texto vacio");
    return this.callRpc<{ ok: boolean; id: string; status: string }>("device_send_pc_command", {
      p_api_key: this.opts.apiKey,
      p_device_id: this.deviceId,
      p_command_text: text,
      p_action_type: actionType || "voice_task",
    });
  }
}
