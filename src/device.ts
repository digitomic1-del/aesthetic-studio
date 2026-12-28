import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const CREATOR_ANDROID_IDS = new Set([
  '6984eb5d4ec7b6d3',
]);

const DEVICE_ID_KEY = '@estudio_device_id';

export function getDeviceId(): string {
  try {
    if (Platform.OS === 'android') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Application = require('expo-application') as typeof import('expo-application');
      return String(Application.getAndroidId?.() || '');
    }
  } catch {}
  return '';
}

export async function resolveDeviceId(): Promise<string> {
  const hardware = getDeviceId();
  if (hardware) return hardware;
  try {
    const saved = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (saved) return saved;
  } catch {}
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try { await AsyncStorage.setItem(DEVICE_ID_KEY, id); } catch {}
  return id;
}

export function isCreatorHardware(): boolean {
  const id = getDeviceId();
  return !!id && CREATOR_ANDROID_IDS.has(id);
}

export function isCreatorDevice(): boolean {
  return isCreatorHardware();
}
