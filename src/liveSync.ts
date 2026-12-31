import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { cloudConfigured } from "./cloud";
import { createRealtimeChannel } from "./realtime";
import { syncPublicServicesFromCloud } from "./publicServicesSync";
import { listJobs } from "./db";
import { scheduleJobReminders } from "./notifications";

type Opts = {
  userId?: string | null;
  onData?: () => void;
  onMembership?: () => void;
  onServices?: () => void;
  onAppointments?: () => void;
};

export function useLiveAppSync({ userId, onData, onMembership, onServices, onAppointments }: Opts) {
  const cbRef = useRef({ onData, onMembership, onServices, onAppointments });
  const busy = useRef(false);

  useEffect(() => {
    cbRef.current = { onData, onMembership, onServices, onAppointments };
  }, [onData, onMembership, onServices, onAppointments]);

  const refreshAll = useCallback(async (reason: string) => {
    if (!userId || busy.current) return;
    busy.current = true;
    try {
      await syncPublicServicesFromCloud(userId).catch(() => {});
      cbRef.current.onServices?.();
      cbRef.current.onMembership?.();
      cbRef.current.onAppointments?.();
      cbRef.current.onData?.();
      try { await scheduleJobReminders(await listJobs()); } catch {}
      if (__DEV__) console.log("[live-sync]", reason);
    } finally {
      busy.current = false;
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void refreshAll("mount");

    const HIDDEN_SUSPEND_MS = 3 * 60 * 1000;
    let cleanupChannel: (() => void) | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let suspendTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenSince: number | null = null;
    let suspended = false;

    const connect = () => {
      if (!cloudConfigured || cleanupChannel) return;
      cleanupChannel = createRealtimeChannel(`live-app-${userId}`, (ch) =>
        ch
          .on("postgres_changes", { event: "*", schema: "public", table: "apps" }, () => { cbRef.current.onData?.(); })
          .on("postgres_changes", { event: "*", schema: "public", table: "app_memberships", filter: `user_id=eq.${userId}` }, () => { cbRef.current.onMembership?.(); cbRef.current.onData?.(); })
          .on("postgres_changes", { event: "*", schema: "public", table: "app_devices", filter: `user_id=eq.${userId}` }, () => { cbRef.current.onMembership?.(); cbRef.current.onData?.(); })
          .on("postgres_changes", { event: "*", schema: "public", table: "public_services", filter: `owner=eq.${userId}` }, () => { cbRef.current.onServices?.(); cbRef.current.onData?.(); })
          .on("postgres_changes", { event: "*", schema: "public", table: "appointment_requests", filter: `owner=eq.${userId}` }, () => { cbRef.current.onAppointments?.(); cbRef.current.onData?.(); })
      );
      suspended = false;
    };

    const disconnect = () => {
      if (cleanupChannel) {
        const cleanup = cleanupChannel;
        cleanupChannel = null;
        try { cleanup(); } catch (err) { console.warn('[live-sync] cleanup realtime falló:', err instanceof Error ? err.message : String(err)); }
      }
      suspended = true;
    };

    const startPoll = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => { void refreshAll("poll"); }, 60000);
    };

    const stopPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const suspendIfStillHidden = () => {
      suspendTimer = null;
      if (hiddenSince === null || Date.now() - hiddenSince < HIDDEN_SUSPEND_MS) return;
      disconnect();
      stopPoll();
      if (__DEV__) console.log("[live-sync] realtime suspended after background");
    };

    const goHidden = () => {
      if (hiddenSince !== null) return;
      hiddenSince = Date.now();
      if (suspendTimer) clearTimeout(suspendTimer);
      suspendTimer = setTimeout(suspendIfStillHidden, HIDDEN_SUSPEND_MS);
    };

    const goActive = (reason: string) => {
      const wasHidden = hiddenSince !== null;
      const wasSuspended = suspended;
      hiddenSince = null;
      if (suspendTimer) {
        clearTimeout(suspendTimer);
        suspendTimer = null;
      }
      if (wasSuspended) {
        connect();
        startPoll();
      }
      if (wasHidden || wasSuspended) void refreshAll(reason);
    };

    const onVis = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "visible") goActive("visible");
      else goHidden();
    };
    const onFocus = () => { void refreshAll("focus"); };
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") goActive("active");
      else goHidden();
    });
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVis);
    }

    connect();
    startPoll();

    return () => {
      sub.remove();
      stopPoll();
      if (suspendTimer) clearTimeout(suspendTimer);
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVis);
      }
      disconnect();
    };
  }, [userId, refreshAll]);
}
