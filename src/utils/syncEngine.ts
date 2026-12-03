import { apiRequest, isNativeCapacitor } from './api';
import {
  applySnapshotToLocal,
  clearSyncQueueIds,
  getExtendedPreferences,
  getSyncQueue,
  type LocalSnapshot,
  savePreferencesLocal,
} from './localDb';
import { DEFAULT_EXTENDED_PREFS, type ExtendedPreferences } from '../types';
import { SyncBridge, VitalTrackAlarmBridge } from './nativePlugins';

export interface SyncResult {
  pushed: number;
  pulled: boolean;
  lastSyncAt: string | null;
  error?: string;
}

export async function syncWithCloud(
  userId: string,
  mode: 'normal' | 'restore-from-cloud' = 'normal',
): Promise<SyncResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pushed: 0, pulled: false, lastSyncAt: null, error: 'Device is offline.' };
  }

  let pushed = 0;
  try {
    const extPrefs = await getExtendedPreferences(userId);
    if (mode !== 'restore-from-cloud') {
      const queue = await getSyncQueue(userId);
      if (queue.length > 0) {
        const payload: Record<string, unknown> = {};
        const categories: unknown[] = [];
        const columns: unknown[] = [];
        const records: unknown[] = [];
        const dayStatuses: unknown[] = [];
        const reminders: unknown[] = [];
        const occurrences: unknown[] = [];

        for (const item of queue) {
          if (item.entityType === 'preferences' && extPrefs.syncIncludePrefs) {
            payload.preferences = item.payload;
          } else if (item.entityType === 'category') {
            categories.push(item.payload);
          } else if (item.entityType === 'column') {
            columns.push(item.payload);
          } else if (item.entityType === 'record') {
            records.push(item.payload);
          } else if (item.entityType === 'dayStatus') {
            dayStatuses.push(item.payload);
          } else if (item.entityType === 'reminder' && extPrefs.syncIncludeReminders) {
            reminders.push(item.payload);
          } else if (item.entityType === 'occurrence' && extPrefs.syncIncludeReminders) {
            occurrences.push(item.payload);
          }
        }

        if (categories.length) payload.categories = categories;
        if (columns.length) payload.columns = columns;
        if (records.length) payload.records = records;
        if (dayStatuses.length) payload.dayStatuses = dayStatuses;
        if (reminders.length) payload.reminders = reminders;
        if (occurrences.length) payload.occurrences = occurrences;

        await apiRequest('/api/sync/push', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await clearSyncQueueIds(
          userId,
          queue.map((q) => q.id),
        );
        pushed = queue.length;
      }
    }

    const remote = await apiRequest<LocalSnapshot & { serverTime?: string }>('/api/sync/pull');
    const mergedExt: ExtendedPreferences = {
      ...DEFAULT_EXTENDED_PREFS,
      ...(mode === 'normal' ? extPrefs : {}),
      ...(remote.extendedPreferences || {}),
      lastSyncAt: remote.serverTime || new Date().toISOString(),
    };

    await applySnapshotToLocal(
      userId,
      {
        ...remote,
        extendedPreferences: mergedExt,
      },
      mode === 'restore-from-cloud' ? 'replace' : 'merge',
    );

    if (remote.user) {
      await savePreferencesLocal(remote.user, { lastSyncAt: mergedExt.lastSyncAt }, false);
    }

    if (isNativeCapacitor()) {
      await VitalTrackAlarmBridge.rescheduleAll({ userId });
    }
    window.dispatchEvent(new CustomEvent('vitaltrack:synced'));

    return {
      pushed,
      pulled: true,
      lastSyncAt: mergedExt.lastSyncAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cloud sync paused until connection resumes.';
    return {
      pushed,
      pulled: false,
      lastSyncAt: null,
      error: msg,
    };
  }
}

export async function configureNativeSyncSchedule(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await SyncBridge.configureSyncSchedule();
  } catch {
    // Ignore on unsupported runtime
  }
}

export function formatNextSyncLabel(prefs: ExtendedPreferences): string {
  if (prefs.syncFrequency === 'disabled') return 'Automatic sync disabled';
  if (prefs.syncFrequency === 'manual') return 'Manual only';
  if (prefs.syncFrequency === 'daily') return `Daily around ${prefs.syncTime || '23:00'}`;
  if (prefs.syncFrequency === 'weekly') {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return `Weekly (${days[prefs.syncWeekday] || 'Sunday'} around ${prefs.syncTime || '23:00'})`;
  }
  if (prefs.syncFrequency === 'monthly') return 'Monthly background sync';
  return 'Every 6 hours when conditions match';
}
