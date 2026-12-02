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

interface VitalTrackAlarmBridgeInterface {
  scheduleDeferredPerpetual(options: {
    id: number;
    rearmAtMs: number;
    notification: Record<string, unknown>;
  }): Promise<void>;
  cancelDeferredPerpetual(options: { id: number }): Promise<void>;
  clearAllDeferredPerpetual(): Promise<void>;
}

const BatteryOptimization = registerPlugin<BatteryOptimizationPluginInterface>(
  'BatteryOptimization',
);
const AlarmBridge = registerPlugin<VitalTrackAlarmBridgeInterface>(
  'VitalTrackAlarmBridge',
);

const CHANNEL_ID = 'vitaltrack_reminders';
const CACHE_PREFIX = 'vitaltrack_local_reminder_cache_';
const HASH_PREFIX = 'vitaltrack_local_reminder_hash_';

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

export function makeNotificationId(columnId: string, dayOffset = 0): number {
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

async function ensureChannel(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Habit & Meal Reminders',
      description: 'Exact offline & Doze-safe recurring reminders for meals, protein, and workouts',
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
      localStorage.removeItem(`${HASH_PREFIX}${userId}`);
    } catch {
      // Ignore
    }
  }
  if (!isNativeCapacitor()) return;
  try {
    await AlarmBridge.clearAllDeferredPerpetual();
  } catch {
    // Ignore
  }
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

function buildScheduleSignature(state: CachedReminderState, todayStr: string): string {
  const activeCols = state.columns
    .filter((c) => !c.isArchived && c.notificationEnabled && c.reminderTime)
    .map((c) => ({
      id: c.id,
      name: c.name,
      cat: c.category,
      time: c.reminderTime,
      start: state.startDates[c.category],
      doneToday: state.completedTodayMap[c.id] === todayStr,
    }));
  return JSON.stringify({
    enabled: state.notificationsEnabled,
    tz: state.timezone,
    todayStr,
    activeCols,
  });
}

export async function scheduleFromState(
  state: CachedReminderState,
  userId?: string,
  force = false,
): Promise<number> {
  if (!isNativeCapacitor()) return 0;

  await ensureChannel();
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') {
    return 0;
  }

  const now = new Date();
  const clock = getClockSnapshot(state.timezone, '24h', now);
  const todayStr = clock.dateStr;

  if (!force && userId) {
    const sig = buildScheduleSignature(state, todayStr);
    const prevSig = localStorage.getItem(`${HASH_PREFIX}${userId}`);
    if (prevSig === sig) {
      const pending = await LocalNotifications.getPending();
      return pending.notifications.length;
    }
    localStorage.setItem(`${HASH_PREFIX}${userId}`, sig);
  }

  // Clear previously scheduled & deferred alarms before writing the authoritative schedule
  await AlarmBridge.clearAllDeferredPerpetual().catch(() => {});
  const existing = await LocalNotifications.getPending();
  if (existing.notifications.length > 0) {
    await LocalNotifications.cancel({
      notifications: existing.notifications.map((n) => ({ id: n.id })),
    });
  }

  if (!state.notificationsEnabled) {
    return 0;
  }

  const toScheduleNow: LocalNotificationSchema[] = [];
  let totalManaged = 0;

  for (const col of state.columns) {
    if (col.isArchived || !col.notificationEnabled || !col.reminderTime) {
      continue;
    }

    const startDate = state.startDates[col.category];
    const [hour, minute] = col.reminderTime.split(':').map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) continue;

    const notifId = makeNotificationId(col.id, 0);
    const msg = formatReminderMessage(col.category, col.name);
    const perpetualSchema: LocalNotificationSchema = {
      id: notifId,
      title: msg.title,
      body: msg.body,
      channelId: CHANNEL_ID,
      schedule: {
        on: { hour, minute },
        repeats: true,
        allowWhileIdle: true,
      },
      extra: {
        url: `/${col.category}`,
        columnId: col.id,
      },
    };

    const [ty, tm, td] = todayStr.split('-').map(Number);
    const todayTrigger = new Date(ty, tm - 1, td, hour, minute, 0, 0);
    const doneToday = state.completedTodayMap[col.id] === todayStr;

    // If startDate is in the future (later this month), defer perpetual activation until startDate 00:01
    if (startDate && todayStr < startDate) {
      const [sy, sm, sd] = startDate.split('-').map(Number);
      const startArmAt = new Date(sy, sm - 1, sd, 0, 1, 0, 0).getTime();
      await AlarmBridge.scheduleDeferredPerpetual({
        id: notifId,
        rearmAtMs: startArmAt,
        notification: perpetualSchema as unknown as Record<string, unknown>,
      });
      totalManaged++;
      continue;
    }

    // If today's task is ALREADY completed AND today's reminder time hasn't passed yet:
    // skip today's reminder, and silently re-arm the infinite daily series 65 seconds after today's HH:MM!
    if (doneToday && now.getTime() < todayTrigger.getTime()) {
      const rearmAtMs = todayTrigger.getTime() + 65_000;
      await AlarmBridge.scheduleDeferredPerpetual({
        id: notifId,
        rearmAtMs,
        notification: perpetualSchema as unknown as Record<string, unknown>,
      });
      totalManaged++;
      continue;
    }

    // Otherwise, arm the infinite daily recurring alarm immediately (today if not yet passed, else tomorrow onward)
    toScheduleNow.push(perpetualSchema);
    totalManaged++;
  }

  if (toScheduleNow.length > 0) {
    await LocalNotifications.schedule({ notifications: toScheduleNow });
  }
  return totalManaged;
}

export async function syncAndroidLocalReminders(
  userId: string,
  force = false,
): Promise<{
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
    const scheduled = await scheduleFromState(state, userId, force);
    return { scheduled, offlineFallback: false };
  } catch {
    const cached = loadCachedReminderState(userId);
    if (!cached) return { scheduled: 0, offlineFallback: true };
    const scheduled = await scheduleFromState(cached, userId, force);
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
        body: 'Offline recurring Android alarms are active! Reminders fire even when the app is closed.',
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
