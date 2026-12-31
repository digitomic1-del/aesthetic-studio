import type { RealtimeChannel, REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import { cloudConfigured, supabase } from './cloud';

let seq = 0;
const teardownTimers = new WeakMap<RealtimeChannel, ReturnType<typeof setTimeout>>();

export function uniqueRealtimeTopic(topicBase: string): string {
  seq += 1;
  const clean = String(topicBase || 'rt').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 80).replace(/[_-]+$/, '');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${clean || 'rt'}-${seq.toString(36)}-${rand}`;
}

export function removeRealtimeChannel(ch: RealtimeChannel | null | undefined): void {
  if (!ch) return;
  const prevTimer = teardownTimers.get(ch);
  if (prevTimer) {
    clearTimeout(prevTimer);
    teardownTimers.delete(ch);
  }
  try {
    const pending = supabase.removeChannel(ch);
    if (pending && typeof pending.catch === 'function') {
      void pending.catch((err) => {
        console.warn('[realtime] removeChannel falló:', err instanceof Error ? err.message : String(err));
      });
    }
  } catch (err) {
    console.warn('[realtime] removeChannel lanzó error:', err instanceof Error ? err.message : String(err));
  }
  try {
    const timer = setTimeout(() => {
      teardownTimers.delete(ch);
      try {
        ch.teardown();
      } catch (err) {
        console.warn('[realtime] teardown diferido lanzó error:', err instanceof Error ? err.message : String(err));
      }
    }, 12000);
    const maybeTimer = timer as unknown as { unref?: () => void };
    if (maybeTimer && typeof maybeTimer.unref === 'function') maybeTimer.unref();
    teardownTimers.set(ch, timer);
  } catch (err) {
    console.warn('[realtime] no se pudo agendar teardown diferido:', err instanceof Error ? err.message : String(err));
  }
}

export function createRealtimeChannel(
  topicBase: string,
  bind: (ch: RealtimeChannel) => RealtimeChannel | void,
  onStatus?: (status: REALTIME_SUBSCRIBE_STATES) => void,
): (() => void) | null {
  if (!cloudConfigured) return null;
  const topic = uniqueRealtimeTopic(topicBase);
  let ch: RealtimeChannel | null = null;
  try {
    ch = supabase.channel(topic);
    bind(ch);
    ch.subscribe((status, err) => {
      try {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn(`[realtime] canal ${topicBase} estado ${status}:`, err?.message || 'sin detalle');
        }
        if (onStatus) onStatus(status);
      } catch (cbErr) {
        console.warn(`[realtime] callback de estado de ${topicBase} falló:`, cbErr instanceof Error ? cbErr.message : String(cbErr));
      }
    });
    return () => { if (ch) removeRealtimeChannel(ch); };
  } catch (err) {
    console.warn(`[realtime] alta de canal ${topicBase} abortada de forma segura:`, err instanceof Error ? err.message : String(err));
    if (ch) removeRealtimeChannel(ch);
    return null;
  }
}
