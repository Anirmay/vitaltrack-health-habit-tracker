import { registerPlugin } from '@capacitor/core';
import {
  LocalNotifications,
  type LocalNotificationSchema,
} from '@capacitor/local-notifications';
import type { CategoryType, DashboardData, TrackingColumn } from '../types';
import { apiRequest, isNativeCapacitor } from './api';
import { getClockSnapshot } from './date';

interface BatteryOptimizationPluginInterface {
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
}

const BatteryOptimization = registerPlugin<BatteryOptimizationPluginInterface>(
  'BatteryOptimization',
);

const CHANNEL_ID = 'vitaltrack_reminders';
const SCHEDULE_DAYS_AHEAD = 14;
const CACHE_PREFIX = 'vitaltrack_local_reminder_cache_';

interface CachedReminderState {
  timezone: string;
  notificationsEnabled: boolean;
  startDates: Record<CategoryType, string | null>;
  columns: TrackingColumn[];
  completedTodayMap: Record<string, string>; // columnId -> YYYY-MM-DD last completed
}

export interface LocalReminderDiagnostics {
  supported: boolean;
  notificationPermission: string;
  exactAlarmStatus: string;
  ignoringBatteryOptimizations: boolean;
  pendingCount: number;
}

export function makeNotificationId(columnId: string, dayOffset: number): number {
  let hash = 2166136261;
  for (let i = 0; i < columnId.length; i++) {
    hash ^= columnId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positiveBase = (Math.abs(hash) % 100000000) * 20;
  return 10000 + positiveBase + dayOffset;
}

function formatReminderMessage(category: CategoryType, name: string): {
  title: string;
  body: string;
} {
  switch (category) {
    case 'meal':
      return {
        title: 'Meal Reminder',
        body: `Meal Reminder: It's time for your ${name}.`,
      };
    case 'protein':
      return {
        title: 'Protein Reminder',
        body: `Protein Reminder: Don't forget to eat your ${name} today.`,
      };
    case 'exercise':
      return {
        title: 'Exercise Reminder',
        body: `Exercise Reminder: It's time for your ${name} workout.`,
      };
  }
}

function addDaysYmd(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate(),
  ).padStart(2, '0')}`;
}

async function ensureChannel(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Habit & Meal Reminders',
      description: 'Exact offline & Doze-safe reminders for meals, protein, and workouts',
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // Only required on Android 8+
  }
}

export function saveCachedReminderState(userId: string, state: CachedReminderState): void {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadCachedReminderState(userId: string): CachedReminderState | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as CachedReminderState) : null;
  } catch {
    return null;
  }
}

export function updateCachedTaskCompletion(
  userId: string,
  columnId: string,
  recordDate: string,
  completed: boolean,
): void {
  const cached = loadCachedReminderState(userId);
  if (!cached) return;
  if (completed) {
    cached.completedTodayMap[columnId] = recordDate;
  } else if (cached.completedTodayMap[columnId] === recordDate) {
    delete cached.completedTodayMap[columnId];
  }
  saveCachedReminderState(userId, cached);
}

export async function cancelAllAndroidLocalReminders(userId?: string | null): Promise<void> {
  if (userId) {
    try {
      localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
    } catch {
      // Ignore
    }
  }
  if (!isNativeCapacitor()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
  } catch {
    // Ignore
  }
}

export async function scheduleFromState(state: CachedReminderState): Promise<number> {
  if (!isNativeCapacitor()) return 0;

  await ensureChannel();
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') {
    return 0;
  }

  // Clear previously scheduled alarms before writing the authoritative schedule
  const existing = await LocalNotifications.getPending();
  if (existing.notifications.length > 0) {
    await LocalNotifications.cancel({
      notifications: existing.notifications.map((n) => ({ id: n.id })),
    });
  }

  if (!state.notificationsEnabled) {
    return 0;
  }

  const now = new Date();
  const clock = getClockSnapshot(state.timezone, '24h', now);
  const todayStr = clock.dateStr;
  const toSchedule: LocalNotificationSchema[] = [];

  for (const col of state.columns) {
    if (col.isArchived || !col.notificationEnabled || !col.reminderTime) {
      continue;
    }

    const startDate = state.startDates[col.category];
    const [hour, minute] = col.reminderTime.split(':').map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) continue;

    const msg = formatReminderMessage(col.category, col.name);

    for (let dayOffset = 0; dayOffset < SCHEDULE_DAYS_AHEAD; dayOffset++) {
      const targetDateStr = addDaysYmd(todayStr, dayOffset);
      if (startDate && targetDateStr < startDate) {
        continue;
      }
      if (dayOffset === 0 && state.completedTodayMap[col.id] === todayStr) {
        continue;
      }

      const [ty, tm, td] = targetDateStr.split('-').map(Number);
      const triggerAt = new Date(ty, tm - 1, td, hour, minute, 0, 0);
      if (triggerAt.getTime() <= now.getTime() + 1000) {
        continue;
      }

      toSchedule.push({
        id: makeNotificationId(col.id, dayOffset),
        title: msg.title,
        body: msg.body,
        channelId: CHANNEL_ID,
        schedule: {
          at: triggerAt,
          allowWhileIdle: true,
        },
        extra: {
          url: `/${col.category}`,
          columnId: col.id,
          localDate: targetDateStr,
        },
      });
    }
  }

  if (toSchedule.length > 0) {
    await LocalNotifications.schedule({ notifications: toSchedule });
  }
  return toSchedule.length;
}

export async function syncAndroidLocalReminders(userId: string): Promise<{
  scheduled: number;
  offlineFallback: boolean;
}> {
  if (!isNativeCapacitor()) return { scheduled: 0, offlineFallback: false };

  try {
    const [settingsRes, dashRes] = await Promise.all([
      apiRequest<{
        user: { timezone: string; notificationsEnabled: boolean };
        categories: { category: CategoryType; startDate: string | null }[];
        columns: TrackingColumn[];
      }>('/api/settings'),
      apiRequest<DashboardData>('/api/dashboard'),
    ]);

    const startDates: Record<CategoryType, string | null> = {
      meal: null,
      protein: null,
      exercise: null,
    };
    for (const c of settingsRes.categories) {
      startDates[c.category] = c.startDate;
    }

    const completedTodayMap: Record<string, string> = {};
    for (const cat of ['meal', 'protein', 'exercise'] as const) {
      for (const col of dashRes.categories[cat].activeColumns) {
        if (col.completedToday) {
          completedTodayMap[col.id] = dashRes.localToday;
        }
      }
    }

    const state: CachedReminderState = {
      timezone: settingsRes.user.timezone,
      notificationsEnabled: settingsRes.user.notificationsEnabled,
      startDates,
      columns: settingsRes.columns,
      completedTodayMap,
    };

    saveCachedReminderState(userId, state);
    const scheduled = await scheduleFromState(state);

    // Ensure duplicate server-side FCM token is cleared when native local alarms are active
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'granted') {
      apiRequest('/api/notifications/fcm/register', {
        method: 'DELETE',
        body: JSON.stringify({}),
      }).catch(() => {});
    }

    return { scheduled, offlineFallback: false };
  } catch {
    const cached = loadCachedReminderState(userId);
    if (!cached) return { scheduled: 0, offlineFallback: true };
    const scheduled = await scheduleFromState(cached);
    return { scheduled, offlineFallback: true };
  }
}

export async function getLocalReminderDiagnostics(): Promise<LocalReminderDiagnostics> {
  if (!isNativeCapacitor()) {
    return {
      supported: false,
      notificationPermission: 'unsupported',
      exactAlarmStatus: 'unsupported',
      ignoringBatteryOptimizations: true,
      pendingCount: 0,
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

  let ignoringBatteryOptimizations = true;
  try {
    const bat = await BatteryOptimization.isIgnoringBatteryOptimizations();
    ignoringBatteryOptimizations = bat.ignoring;
  } catch {
    ignoringBatteryOptimizations = false;
  }

  const pending = await LocalNotifications.getPending();

  return {
    supported: true,
    notificationPermission: perm.display,
    exactAlarmStatus,
    ignoringBatteryOptimizations,
    pendingCount: pending.notifications.length,
  };
}

export async function requestNativeLocalPermissions(): Promise<boolean> {
  if (!isNativeCapacitor()) return false;
  await ensureChannel();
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

export async function sendTestLocalNotification(): Promise<void> {
  if (!isNativeCapacitor()) return;
  await ensureChannel();
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') {
    perm = await LocalNotifications.requestPermissions();
  }
  if (perm.display !== 'granted') {
    throw new Error('Android notification permission was denied.');
  }

  await LocalNotifications.schedule({
    notifications: [
      {
        id: 999999,
        title: 'VitalTrack Test Alarm',
        body: 'Offline exact Android alarms are active! Reminders will fire even when the app is closed.',
        channelId: CHANNEL_ID,
        schedule: {
          at: new Date(Date.now() + 2000),
          allowWhileIdle: true,
        },
        extra: { url: '/' },
      },
    ],
  });
}
