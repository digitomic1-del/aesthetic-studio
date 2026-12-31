import AsyncStorage from '@react-native-async-storage/async-storage';
import { setDbOwner } from './db';
import { clearJobReminders } from './notifications';
import { resetAppCommandSession } from './appCommand';
import { purgeTelemetryQueue } from './telemetryCompat';

export const SIM_END_USER_KEY = 'aesthetic-dev-sim-end-user';

export async function applyAccountIsolation(uid: string | null): Promise<void> {
  await resetAppCommandSession();
  await clearJobReminders();
  await purgeTelemetryQueue();
  if (!uid) {
    try { await AsyncStorage.removeItem(SIM_END_USER_KEY); } catch {}
  }
  await setDbOwner(uid);
}
