import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AppAccess } from './access';

const PREFIX = '@estudio_access_snapshot:';

export type AccessSnapshot = {
  user_id: string;
  ok: boolean;
  blocked: boolean;
  reason: string;
  access_status: string | null;
  subscription_end: string | null;
  last_verified_at: string | null;
  offline_grace_hours: number;
  saved_at: string;
  max_devices?: number;
  device_count?: number;
};

const HARD_BLOCK_REASONS = new Set([
  'kill_switch', 'version_blocked', 'update_required', 'device_limit_reached',
  'device_blocked', 'membership_inactive', 'disabled', 'expired', 'pending_payment',
  'session_expired', 'unauthorized', 'missing_session',
]);

function keyFor(userId: string) {
  return `${PREFIX}${userId}`;
}

export async function saveAccessSnapshot(userId: string, access: AppAccess) {
  try {
    if (!userId || access.ok === false || access.blocked) {
      await AsyncStorage.removeItem(keyFor(userId));
      return;
    }
    const snapshot: AccessSnapshot = {
      user_id: userId,
      ok: true,
      blocked: false,
      reason: String(access.reason || access.access || 'active'),
      access_status: access.access_status || null,
      subscription_end: access.subscription_end || null,
      last_verified_at: access.last_verified_at || new Date().toISOString(),
      offline_grace_hours: Math.max(1, Math.min(720, Number(access.offline_grace_hours || 72) || 72)),
      saved_at: new Date().toISOString(),
      max_devices: access.max_devices,
      device_count: access.device_count,
    };
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(snapshot));
  } catch {}
}

export async function loadAccessSnapshot(userId: string): Promise<AccessSnapshot | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AccessSnapshot;
    return parsed && parsed.user_id === userId ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearAccessSnapshot(userId: string) {
  try { await AsyncStorage.removeItem(keyFor(userId)); } catch {}
}

export function evaluateOfflineAccess(snapshot: AccessSnapshot | null, nowMs = Date.now()): AppAccess | null {
  if (!snapshot || !snapshot.ok || snapshot.blocked) return null;
  const status = String(snapshot.access_status || snapshot.reason || '').toLowerCase();
  if (['pending_payment', 'expired', 'disabled', 'membership_inactive', 'inactive', 'canceled'].includes(status)) return null;
  if (HARD_BLOCK_REASONS.has(status)) return null;
  const verifiedAt = new Date(snapshot.last_verified_at || snapshot.saved_at).getTime();
  if (!Number.isFinite(verifiedAt) || verifiedAt > nowMs + 60_000) return null;
  const graceMs = snapshot.offline_grace_hours * 3600_000;
  if (nowMs - verifiedAt > graceMs) return null;
  if (snapshot.subscription_end) {
    const exp = new Date(snapshot.subscription_end).getTime();
    if (Number.isFinite(exp) && exp <= nowMs) return null;
  }
  return {
    ok: true,
    blocked: false,
    role: 'user',
    mode: 'user',
    reason: 'offline_cached',
    access: 'offline_cached',
    access_status: snapshot.access_status || undefined,
    subscription_end: snapshot.subscription_end || undefined,
    last_verified_at: snapshot.last_verified_at || undefined,
    offline_grace_hours: snapshot.offline_grace_hours,
    max_devices: snapshot.max_devices,
    device_count: snapshot.device_count,
    message: 'Acceso verificado previamente (modo offline temporal).',
  };
}
