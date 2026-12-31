import AsyncStorage from '@react-native-async-storage/async-storage';
import { cloudConfigured, supabase } from './cloud';

export type DiagKind = 'error' | 'suggestion' | 'log' | 'crash';

const PREF_KEY = 'telemetry_enabled_v1';
let cachedEnabled = true;
let lastSignal: string | null = null;

export function telemetryEnabled(): boolean {
  return cachedEnabled;
}

export async function loadTelemetryPref(): Promise<boolean> {
  try {
    const local = await AsyncStorage.getItem(PREF_KEY);
    if (local === '0' || local === '1') {
      cachedEnabled = local === '1';
      return cachedEnabled;
    }
  } catch (err) {
    console.warn('[telemetryCompat] load local pref falló:', err instanceof Error ? err.message : String(err));
  }
  if (!cloudConfigured) return cachedEnabled;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return cachedEnabled;
    const { data: profile } = await supabase.from('profiles').select('telemetry_enabled').eq('id', user.id).maybeSingle();
    cachedEnabled = (profile as any)?.telemetry_enabled !== false;
    await AsyncStorage.setItem(PREF_KEY, cachedEnabled ? '1' : '0').catch(() => {});
  } catch (err) {
    console.warn('[telemetryCompat] load remote pref falló:', err instanceof Error ? err.message : String(err));
  }
  return cachedEnabled;
}

export async function setTelemetryEnabled(v: boolean): Promise<void> {
  cachedEnabled = !!v;
  try { await AsyncStorage.setItem(PREF_KEY, cachedEnabled ? '1' : '0'); } catch {}
  if (!cloudConfigured) return;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    await supabase.from('profiles').upsert({ id: user.id, telemetry_enabled: cachedEnabled });
  } catch (err) {
    console.warn('[telemetryCompat] guardar pref falló:', err instanceof Error ? err.message : String(err));
  }
}

export function getTelemetrySignal(): string | null {
  return lastSignal;
}

export async function purgeTelemetryQueue(): Promise<void> {
  // no-op: la cola en memoria se limpia con el proceso
}

export async function reportEvent(kind: DiagKind, message: string): Promise<void> {
  const msg = String(message || '').trim();
  if (!msg) return;
  lastSignal = `${kind}:${Date.now()}`;
  if (!cloudConfigured) return;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    await supabase.from('crash_logs').insert({
      user_id: user.id,
      app_version: '1.3.0',
      platform: 'app',
      channel: 'manual',
      runtime_version: 'manual',
      update_id: null,
      message: `[${kind}] ${msg}`.slice(0, 2000),
      stack: '',
    });
  } catch (err) {
    console.warn('[telemetryCompat] reportEvent falló:', err instanceof Error ? err.message : String(err));
  }
}
