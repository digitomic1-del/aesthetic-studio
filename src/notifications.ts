import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';
import { JobItem, getReminderHours } from './db';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const CHANNEL = 'aesthetic-studio-turnos';

export async function enableReminders(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Recordatorios de turnos',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#D89AAC',
      });
      const alarm = await Notifications.getExactAlarmPermissionsAsync();
      if (!alarm.granted) await Notifications.requestExactAlarmPermissionsAsync();
    }
    const current = await Notifications.getPermissionsAsync();
    const granted = current.granted || current.ios?.status === IosAuthorizationStatus.PROVISIONAL;
    if (granted) return true;
    const next = await Notifications.requestPermissionsAsync();
    return next.granted || next.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  } catch {
    return false;
  }
}

export async function scheduleJobReminders(jobs: JobItem[]): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of existing) {
      if (n.content.data?.kind === 'turno') await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
    const hours = await getReminderHours();
    const now = Date.now();
    for (const job of jobs) {
      if (job.voided || job.status !== 'scheduled') continue;
      const at = new Date(job.date).getTime();
      if (!isFinite(at) || at <= now) continue;
      const label = job.client_name ?? 'Clienta';
      const offsets = [Math.max(hours, 1), 2];
      for (const offset of [...new Set(offsets)]) {
        const when = new Date(at - offset * 3600000);
        if (when.getTime() <= now) continue;
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Turno próximo',
            body: `${label} · ${new Date(job.date).toLocaleString('es-AR')}`,
            sound: true,
            data: { kind: 'turno', jobId: job.id },
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNEL },
        });
      }
    }
  } catch {}
}

export async function clearJobReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of existing) {
      if (n.content.data?.kind === 'turno') await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  } catch {}
}
