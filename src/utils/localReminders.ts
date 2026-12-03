import { registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { isNativeCapacitor } from './api';
import { getExtendedPreferences } from './localDb';
import {
  type AlarmDiagnosticEntry,
  type AlarmDiagnosticLogRow,
  SoundPicker,
  VitalTrackAlarmBridge,
} from './nativePlugins';

interface BatteryOptimizationPluginInterface {
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
}

const BatteryOptimization = registerPlugin<BatteryOptimizationPluginInterface>(
  'BatteryOptimization',
);

export interface LocalReminderDiagnostics {
  supported: boolean;
  notificationPermission: string;
  exactAlarmStatus: string;
  fullScreenIntentGranted: boolean;
  ignoringBatteryOptimizations: boolean;
  ringerMode: 'normal' | 'vibrate' | 'silent';
  dndFilter: number;
  dndPolicyAccess: boolean;
  pendingCount: number;
  entries?: AlarmDiagnosticEntry[];
  logs?: AlarmDiagnosticLogRow[];
  androidSdk?: number;
  deviceModel?: string;
}

export function makeNotificationId(columnId: string, dayOffset = 0): number {
  let hash = 2166136261;
  for (let i = 0; i < columnId.length; i++) {
    hash ^= columnId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positiveBase = (Math.abs(hash) % 100000000) * 20;
  return 10000 + positiveBase + dayOffset;
}

export function updateCachedTaskCompletion(
  _userId: string,
  _columnId: string,
  _recordDate: string,
  _completed: boolean,
): void {
  // Maintained via SQLite daily_records + VitalTrackAlarmBridge.rescheduleAll
}

export async function syncAndroidLocalReminders(
  userId: string,
  _force = false,
): Promise<{ scheduled: number; offlineFallback: boolean }> {
  if (!isNativeCapacitor()) {
    return { scheduled: 0, offlineFallback: false };
  }

  try {
    try {
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length > 0) {
        await LocalNotifications.cancel({
          notifications: pending.notifications.map((n) => ({ id: n.id })),
        });
      }
    } catch {
      // ignore
    }

    await VitalTrackAlarmBridge.rescheduleAll({ userId });
    return { scheduled: 1, offlineFallback: false };
  } catch {
    return { scheduled: 0, offlineFallback: true };
  }
}

export async function getLocalReminderDiagnostics(
  userId?: string,
): Promise<LocalReminderDiagnostics> {
  if (!isNativeCapacitor()) {
    return {
      supported: false,
      notificationPermission: 'unsupported',
      exactAlarmStatus: 'unsupported',
      fullScreenIntentGranted: true,
      ignoringBatteryOptimizations: true,
      ringerMode: 'normal',
      dndFilter: 1,
      dndPolicyAccess: false,
      pendingCount: 0,
      entries: [],
      logs: [],
    };
  }

  const perm = await LocalNotifications.checkPermissions();
  let exactAlarmStatus = 'granted';
  try {
    const exact = await LocalNotifications.checkExactNotificationSetting();
    exactAlarmStatus = exact.exact_alarm;
  } catch {
    exactAlarmStatus = 'unknown';
  }

  let fullScreenIntentGranted = true;
  let ringerMode: 'normal' | 'vibrate' | 'silent' = 'normal';
  let dndFilter = 1;
  let dndPolicyAccess = false;
  try {
    const nativeStatus = await SoundPicker.getPermissionStatus();
    fullScreenIntentGranted = nativeStatus.fullScreenIntentGranted;
    exactAlarmStatus = nativeStatus.exactAlarmGranted ? 'granted' : 'denied';
    ringerMode = nativeStatus.ringerMode || 'normal';
    dndFilter = nativeStatus.dndFilter ?? 1;
    dndPolicyAccess = Boolean(nativeStatus.dndPolicyAccess);
  } catch {
    fullScreenIntentGranted = true;
  }

  let ignoringBatteryOptimizations = true;
  try {
    const bat = await BatteryOptimization.isIgnoringBatteryOptimizations();
    ignoringBatteryOptimizations = bat.ignoring;
  } catch {
    ignoringBatteryOptimizations = false;
  }

  let entries: AlarmDiagnosticEntry[] = [];
  let logs: AlarmDiagnosticLogRow[] = [];
  let androidSdk: number | undefined;
  let deviceModel: string | undefined;
  if (userId) {
    try {
      const diag = await VitalTrackAlarmBridge.getDiagnostics({ userId });
      entries = diag.entries || [];
      logs = diag.logs || [];
      androidSdk = diag.androidSdk;
      deviceModel = diag.deviceModel;
    } catch {
      // ignore
    }
  }

  const pendingCount = entries.filter((e) => e.schedule_status.startsWith('scheduled')).length;

  return {
    supported: true,
    notificationPermission: perm.display,
    exactAlarmStatus,
    fullScreenIntentGranted,
    ignoringBatteryOptimizations,
    ringerMode,
    dndFilter,
    dndPolicyAccess,
    pendingCount,
    entries,
    logs,
    androidSdk,
    deviceModel,
  };
}

export async function requestNativeLocalPermissions(): Promise<boolean> {
  if (!isNativeCapacitor()) return false;
  const perm = await LocalNotifications.requestPermissions();
  return perm.display === 'granted';
}

export async function openExactAlarmSettings(): Promise<void> {
  if (!isNativeCapacitor()) return;
  await LocalNotifications.changeExactNotificationSetting();
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  if (!isNativeCapacitor()) return;
  await BatteryOptimization.requestIgnoreBatteryOptimizations();
}

export async function openFullScreenIntentSettings(): Promise<void> {
  if (!isNativeCapacitor()) return;
  await SoundPicker.openFullScreenIntentSettings();
}

export async function openDndPolicySettings(): Promise<void> {
  if (!isNativeCapacitor()) return;
  await SoundPicker.openDndSettings();
}

export async function triggerTestReminderPreview(
  userId: string,
  level: 'normal' | 'hard',
): Promise<void> {
  if (!isNativeCapacitor()) {
    throw new Error('Native reminder preview is available inside the Android APK.');
  }
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') {
    const req = await LocalNotifications.requestPermissions();
    if (req.display !== 'granted') {
      throw new Error('Notification permission is required.');
    }
  }
  const ext = await getExtendedPreferences(userId);
  await VitalTrackAlarmBridge.triggerTestReminder({
    userId,
    level,
    title: level === 'hard' ? 'Hard Reminder Preview' : 'Normal Reminder Preview',
    description:
      level === 'hard'
        ? 'Full-screen alarm overlay with Complete, Dismiss, and adjustable Snooze.'
        : 'Standard notification alert with Complete, Dismiss, and Snooze quick actions.',
    soundUri: (level === 'hard' ? ext.hardSoundUri : ext.normalSoundUri) || undefined,
    playInSilent: level === 'hard' ? ext.hardPlayInSilent : ext.normalPlayInSilent,
    wallpaperType: ext.wallpaperType,
    wallpaperValue: ext.wallpaperValue,
    wallpaperBrightness: ext.wallpaperBrightness,
    wallpaperBlur: ext.wallpaperBlur,
    wallpaperOverlay: ext.wallpaperOverlay,
  });
}

export async function sendTestLocalNotification(): Promise<void> {
  if (!isNativeCapacitor()) return;
  const perm = await LocalNotifications.requestPermissions();
  if (perm.display !== 'granted') {
    throw new Error('Android notification permission was denied.');
  }
  await VitalTrackAlarmBridge.triggerTestReminder({
    level: 'normal',
    title: 'VitalTrack Test Alarm',
    description: 'Offline recurring Android alarms are active!',
  });
}

export async function cancelAllAndroidLocalReminders(userId: string): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
    await VitalTrackAlarmBridge.rescheduleAll({ userId });
  } catch {
    // ignore
  }
}
