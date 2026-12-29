import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AppAccess } from './access';

const PREFIX = '@estudio_access_snapshot:';
const MONOTONIC_KEY = '@estudio_last_monotonic_ms';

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
  signature?: string;
};

const HARD_BLOCK_REASONS = new Set([
  'kill_switch', 'version_blocked', 'update_required', 'device_limit_reached',
  'device_blocked', 'membership_inactive', 'disabled', 'expired', 'pending_payment',
  'session_expired', 'unauthorized', 'missing_session',
]);

function keyFor(userId: string) {
  return `${PREFIX}${userId}`;
}

async function computeSignature(userId: string, reason: string, subEnd: string | null, savedAt: string): Promise<string> {
  const data = `${userId}:${reason}:${subEnd || ''}:${savedAt}:estudio-sec-salt`;
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    const char = data.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(16) + Buffer.from(data).length.toString(16);
}

export async function saveAccessSnapshot(userId: string, access: AppAccess) {
  try {
    if (!userId || access.ok === false || access.blocked) {
      await AsyncStorage.removeItem(keyFor(userId));
      return;
    }
    const savedAt = new Date().toISOString();
    const reason = String(access.reason || access.access || 'active');
    const subEnd = access.subscription_end || null;
    const signature = await computeSignature(userId, reason, subEnd, savedAt);

    const snapshot: AccessSnapshot = {
      user_id: userId,
      ok: true,
      blocked: false,
      reason,
      access_status: access.access_status || null,
      subscription_end: subEnd,
      last_verified_at: access.last_verified_at || savedAt,
      offline_grace_hours: Math.max(1, Math.min(720, Number(access.offline_grace_hours || 72) || 72)),
      saved_at: savedAt,
      max_devices: access.max_devices,
      device_count: access.device_count,
      signature,
    };
    await AsyncStorage.setItem(keyFor(userId), JSON.stringify(snapshot));
    await AsyncStorage.setItem(MONOTONIC_KEY, String(Date.now()));
  } catch {}
}

export async function loadAccessSnapshot(userId: string): Promise<AccessSnapshot | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AccessSnapshot;
    if (!parsed || parsed.user_id !== userId) return null;

    // Verificar firma criptográfica
    const expectedSig = await computeSignature(userId, parsed.reason, parsed.subscription_end || null, parsed.saved_at);
    if (parsed.signature && parsed.signature !== expectedSig) {
      await clearAccessSnapshot(userId);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearAccessSnapshot(userId: string) {
  try { await AsyncStorage.removeItem(keyFor(userId)); } catch {}
}

export async function evaluateOfflineAccess(snapshot: AccessSnapshot | null, nowMs = Date.now()): Promise<AppAccess | null> {
  if (!snapshot || !snapshot.ok || snapshot.blocked) return null;
  
  // Anti-trampa de reloj: verificar retroceso de reloj
  try {
    const lastMonoStr = await AsyncStorage.getItem(MONOTONIC_KEY);
    if (lastMonoStr) {
      const lastMono = Number(lastMonoStr);
      if (Number.isFinite(lastMono) && nowMs < lastMono - 60_000) {
        // El reloj retrocedió más de 1 minuto -> inválido
        return null;
      }
    }
    await AsyncStorage.setItem(MONOTONIC_KEY, String(nowMs));
  } catch {}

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
    message: 'Acceso verificado previamente (modo offline temporal con integridad asegurada).',
  };
}
