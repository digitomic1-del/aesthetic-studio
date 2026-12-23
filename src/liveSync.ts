import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { cloudConfigured, supabase } from "./cloud";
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

    const onVis = () => { if (typeof document !== "undefined" && document.visibilityState === "visible") void refreshAll("visible"); };
    const onFocus = () => { void refreshAll("focus"); };
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") void refreshAll("active"); });
    const timer = setInterval(() => { void refreshAll("poll"); }, 60000);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVis);
    }

    let channel: any = null;
    if (cloudConfigured) {
      channel = supabase.channel(`live-app-${userId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "apps" }, () => { cbRef.current.onData?.(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "app_memberships", filter: `user_id=eq.${userId}` }, () => { cbRef.current.onMembership?.(); cbRef.current.onData?.(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "app_devices", filter: `user_id=eq.${userId}` }, () => { cbRef.current.onMembership?.(); cbRef.current.onData?.(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "public_services", filter: `owner=eq.${userId}` }, () => { cbRef.current.onServices?.(); cbRef.current.onData?.(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "appointment_requests", filter: `owner=eq.${userId}` }, () => { cbRef.current.onAppointments?.(); cbRef.current.onData?.(); })
        .subscribe();
    }

    return () => {
      sub.remove();
      clearInterval(timer);
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVis);
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, refreshAll]);
}
