import { Platform } from 'react-native';

const CREATOR_ANDROID_IDS = new Set([
  '6984eb5d4ec7b6d3',
]);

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

export function isCreatorHardware(): boolean {
  const id = getDeviceId();
  return !!id && CREATOR_ANDROID_IDS.has(id);
}

export function isCreatorDevice(): boolean {
  return isCreatorHardware();
}
