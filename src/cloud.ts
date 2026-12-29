import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as aesjs from 'aes-js';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config';

export const cloudConfigured = !SUPABASE_URL.includes('TU-PROYECTO') && !SUPABASE_ANON_KEY.startsWith('TU_');

/**
 * La sesión se guarda CIFRADA (AES-256): la clave vive en el almacén seguro del sistema
 * (Keystore/Keychain) y el contenido cifrado en AsyncStorage (la sesión es más grande que el límite del almacén seguro).
 */
class EncryptedStorage {
  private async enc(key: string, value: string) {
    const k = (globalThis as any).crypto.getRandomValues(new Uint8Array(32)) as Uint8Array;
    const cipher = new aesjs.ModeOfOperation.ctr(k, new aesjs.Counter(1));
    const bytes = cipher.encrypt(aesjs.utils.utf8.toBytes(value));
    await SecureStore.setItemAsync(key, aesjs.utils.hex.fromBytes(k));
    return aesjs.utils.hex.fromBytes(bytes);
  }
  private async dec(key: string, value: string) {
    const hex = await SecureStore.getItemAsync(key);
    if (!hex) return null;
    const cipher = new aesjs.ModeOfOperation.ctr(aesjs.utils.hex.toBytes(hex), new aesjs.Counter(1));
    return aesjs.utils.utf8.fromBytes(cipher.decrypt(aesjs.utils.hex.toBytes(value)));
  }
  async getItem(key: string) {
    const v = await AsyncStorage.getItem(key);
    return v ? this.dec(key, v) : null;
  }
  async setItem(key: string, value: string) {
    await AsyncStorage.setItem(key, await this.enc(key, value));
  }
  async removeItem(key: string) {
    await AsyncStorage.removeItem(key);
    await SecureStore.deleteItemAsync(key);
  }
}

const isWeb = Platform.OS === 'web';

const webLocalStorage = {
  getItem: (key: string): string | null => {
    try { return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null; } catch { return null; }
  },
  setItem: (key: string, value: string): void => {
    try { if (typeof window !== 'undefined') window.localStorage.setItem(key, value); } catch {}
  },
  removeItem: (key: string): void => {
    try { if (typeof window !== 'undefined') window.localStorage.removeItem(key); } catch {}
  },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: isWeb ? webLocalStorage : new EncryptedStorage(),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: isWeb,
    flowType: 'implicit',
  },
});

export async function ensureSupabaseSession(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session?.access_token || !session?.refresh_token) return session?.user?.id ?? null;
    await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token }).catch(() => undefined);
    return session.user?.id ?? null;
  } catch {
    return null;
  }
}

export async function resolveOwnerId(fallback?: string | null): Promise<string | null> {
  if (fallback) return fallback;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id ?? null;
  } catch {
    return null;
  }
}

AppState.addEventListener('change', (s) => {
  if (!cloudConfigured) return;
  if (s === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
