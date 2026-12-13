import {
  type CategorySettings,
  type CategoryType,
  type DashboardCategorySummary,
  DEFAULT_EXTENDED_PREFS,
  type DashboardData,
  type ExtendedPreferences,
  type MonthData,
  type ReminderItem,
  type ReminderOccurrence,
  type TrackingColumn,
  type UserProfile,
} from '../types';
import { isNativeCapacitor } from './api';
import { getClockSnapshot } from './date';
import { VitalTrackDb } from './nativePlugins';

export interface SyncQueueRow {
  id: string;
  userId: string;
  entityType:
    | 'preferences'
    | 'category'
    | 'column'
    | 'record'
    | 'dayStatus'
    | 'reminder'
    | 'occurrence';
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface LocalSnapshot {
  user?: UserProfile;
  extendedPreferences: ExtendedPreferences;
  categories: CategorySettings[];
  columns: TrackingColumn[];
  records: {
    id: string;
    category: CategoryType;
    columnId: string;
    recordDate: string;
    completed: boolean;
    dismissed: boolean;
    completedAt: string | null;
    updatedAt: string;
    version: number;
  }[];
  dayStatuses: {
    category: CategoryType;
    recordDate: string;
    noExercise: boolean;
    updatedAt: string;
  }[];
  reminders: ReminderItem[];
  occurrences: ReminderOccurrence[];
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---------- Web / Vitest Fallback Store (IndexedDB + In-Memory Mirror) ----------

const WEB_DB_NAME = 'vitaltrack_local_v2';
const WEB_STORE = 'kv';
const memoryFallback = new Map<string, string>();

function openWebDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(WEB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(WEB_STORE)) {
        req.result.createObjectStore(WEB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function webGet<T>(key: string, fallback: T): Promise<T> {
  const db = await openWebDb();
  if (!db) {
    const raw = memoryFallback.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  }
  return new Promise((resolve) => {
    const tx = db.transaction(WEB_STORE, 'readonly');
    const req = tx.objectStore(WEB_STORE).get(key);
    req.onsuccess = () => resolve(req.result !== undefined ? (req.result as T) : fallback);
    req.onerror = () => resolve(fallback);
  });
}

async function webSet<T>(key: string, val: T): Promise<void> {
  const db = await openWebDb();
  if (!db) {
    memoryFallback.set(key, JSON.stringify(val));
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(WEB_STORE, 'write' as never);
    try {
      tx.objectStore(WEB_STORE).put(val, key);
    } catch {
      // ignore
    }
    resolve();
  });
}

async function webSetClean<T>(key: string, val: T): Promise<void> {
  const db = await openWebDb();
  if (!db) {
    memoryFallback.set(key, JSON.stringify(val));
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(WEB_STORE, 'readwrite');
    tx.objectStore(WEB_STORE).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function webRemove(key: string): Promise<void> {
  memoryFallback.delete(key);
  const db = await openWebDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(WEB_STORE, 'readwrite');
    tx.objectStore(WEB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

// Prevent accidental unused helper
void webSet;

interface WebUserBucket {
  profile: UserProfile;
  extendedPreferences: ExtendedPreferences;
  categories: CategorySettings[];
  columns: TrackingColumn[];
  records: LocalSnapshot['records'];
  dayStatuses: LocalSnapshot['dayStatuses'];
  reminders: ReminderItem[];
  occurrences: ReminderOccurrence[];
  syncQueue: SyncQueueRow[];
}

function emptyBucket(user: UserProfile): WebUserBucket {
  return {
    profile: user,
    extendedPreferences: { ...DEFAULT_EXTENDED_PREFS },
    categories: [
      { category: 'meal', startDate: null, defaultView: null, showStrikethrough: true },
      { category: 'protein', startDate: null, defaultView: null, showStrikethrough: true },
      { category: 'exercise', startDate: null, defaultView: null, showStrikethrough: true },
    ],
    columns: [],
    records: [],
    dayStatuses: [],
    reminders: [],
    occurrences: [],
    syncQueue: [],
  };
}

const webBucketCache = new Map<string, WebUserBucket>();

async function loadWebBucket(userId: string): Promise<WebUserBucket | null> {
  const cached = webBucketCache.get(userId);
  if (cached) return cached;
  const loaded = await webGet<WebUserBucket | null>(`bucket:${userId}`, null);
  if (loaded) webBucketCache.set(userId, loaded);
  return loaded;
}

async function saveWebBucket(userId: string, bucket: WebUserBucket): Promise<void> {
  webBucketCache.set(userId, bucket);
  await webSetClean(`bucket:${userId}`, bucket);
}

// ---------- Auth Session ----------

export async function saveLocalAuthSession(user: UserProfile, token?: string | null): Promise<void> {
  if (isNativeCapacitor()) {
    await VitalTrackDb.saveAuthSession({
      userId: user.id,
      token: token ?? undefined,
      profile: user as unknown as Record<string, unknown>,
    });
    await ensureNativePrefsRow(user);
    return;
  }
  await webSetClean('active_user_id', user.id);
  const existing = await loadWebBucket(user.id);
  if (!existing) {
    await saveWebBucket(user.id, emptyBucket(user));
  } else {
    existing.profile = user;
    await saveWebBucket(user.id, existing);
  }
}

export async function getLocalAuthSession(): Promise<{
  userId: string | null;
  token: string | null;
  profile: UserProfile | null;
}> {
  if (isNativeCapacitor()) {
    const res = await VitalTrackDb.getAuthSession();
    return {
      userId: res.userId || null,
      token: res.token || null,
      profile: (res.profile as unknown as UserProfile) || null,
    };
  }
  const userId = await webGet<string | null>('active_user_id', null);
  const token =
    typeof localStorage !== 'undefined' ? localStorage.getItem('vitaltrack_native_session') : null;
  if (!userId) return { userId: null, token, profile: null };
  const bucket = await loadWebBucket(userId);
  return { userId, token, profile: bucket?.profile || null };
}

export async function clearLocalAuthSession(wipeUserData = false, userId?: string): Promise<void> {
  if (isNativeCapacitor()) {
    await VitalTrackDb.clearAuthSession({ wipeUserData, userId });
    return;
  }
  await webRemove('active_user_id');
  if (wipeUserData && userId) {
    await webRemove(`bucket:${userId}`);
  }
}

// ---------- SQLite / Store Helpers ----------

async function ensureNativePrefsRow(user: UserProfile): Promise<void> {
  const now = new Date().toISOString();
  await VitalTrackDb.executeSql({
    sql: `INSERT OR IGNORE INTO user_preferences (
            user_id, timezone, time_format, date_format, theme, default_view,
            notifications_enabled, show_strikethrough, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      user.id,
      user.timezone,
      user.timeFormat,
      user.dateFormat,
      user.theme,
      user.defaultView,
      user.notificationsEnabled ? 1 : 0,
      user.showStrikethrough ? 1 : 0,
      now,
    ],
  });
}

export async function getExtendedPreferences(userId: string): Promise<ExtendedPreferences> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM user_preferences WHERE user_id = ?',
      params: [userId],
    });
    const r = rows[0];
    if (!r) return { ...DEFAULT_EXTENDED_PREFS };
    return {
      defaultNotificationLevel:
        (r.default_notification_level as 'normal' | 'hard') || 'normal',
      defaultSnoozeMinutes: Number(r.default_snooze_minutes ?? 15),
      normalSoundUri: (r.normal_sound_uri as string) ?? 'system_default',
      normalSoundName: (r.normal_sound_name as string) || 'System Default',
      hardSoundUri: (r.hard_sound_uri as string) ?? 'builtin:vital_alarm',
      hardSoundName: (r.hard_sound_name as string) || 'VitalTrack Alarm',
      normalPlayInSilent: Number(r.normal_play_in_silent ?? 0) === 1,
      hardPlayInSilent: Number(r.hard_play_in_silent ?? 0) === 1,
      reminderVolume: Number(r.reminder_volume ?? 85),
      vibrationEnabled: Number(r.vibration_enabled ?? 1) === 1,
      vibrationPattern:
        (r.vibration_pattern as ExtendedPreferences['vibrationPattern']) || 'default',
      repeatSound: Number(r.repeat_sound ?? 1) === 1,
      ringingDurationSec: Number(r.ringing_duration_sec ?? 45),
      wallpaperType: (r.wallpaper_type as ExtendedPreferences['wallpaperType']) || 'gradient',
      wallpaperValue: (r.wallpaper_value as string) || 'aurora',
      wallpaperBrightness: Number(r.wallpaper_brightness ?? 100),
      wallpaperBlur: Number(r.wallpaper_blur ?? 0),
      wallpaperOverlay: Number(r.wallpaper_overlay ?? 35),
      syncFrequency: (r.sync_frequency as ExtendedPreferences['syncFrequency']) || 'daily',
      syncTime: (r.sync_time as string) || '23:00',
      syncWeekday: Number(r.sync_weekday ?? 0),
      syncNetwork: (r.sync_network as 'wifi' | 'any') || 'any',
      syncChargingOnly: Number(r.sync_charging_only ?? 0) === 1,
      syncWhenOnline: Number(r.sync_when_online ?? 1) === 1,
      syncIncludeReminders: Number(r.sync_include_reminders ?? 1) === 1,
      syncIncludeWallpapers: Number(r.sync_include_wallpapers ?? 0) === 1,
      syncIncludePrefs: Number(r.sync_include_prefs ?? 1) === 1,
      lastSyncAt: (r.last_sync_at as string) || null,
      updatedAt: (r.updated_at as string) || new Date().toISOString(),
    };
  }
  const bucket = await loadWebBucket(userId);
  return bucket?.extendedPreferences ? { ...DEFAULT_EXTENDED_PREFS, ...bucket.extendedPreferences } : { ...DEFAULT_EXTENDED_PREFS };
}

export async function savePreferencesLocal(
  user: UserProfile,
  extendedPatch: Partial<ExtendedPreferences>,
  enqueue = true,
): Promise<ExtendedPreferences> {
  const prevExt = await getExtendedPreferences(user.id);
  const now = new Date().toISOString();
  const nextExt: ExtendedPreferences = { ...prevExt, ...extendedPatch, updatedAt: now };

  if (isNativeCapacitor()) {
    await VitalTrackDb.executeBatch({
      statements: [
        {
          sql: `INSERT OR REPLACE INTO user_accounts (user_id, profile_json, updated_at) VALUES (?, ?, ?)`,
          params: [user.id, JSON.stringify(user), now],
        },
        {
          sql: `INSERT OR REPLACE INTO user_preferences (
                  user_id, timezone, time_format, date_format, theme, default_view,
                  notifications_enabled, show_strikethrough,
                  default_notification_level, default_snooze_minutes,
                  normal_sound_uri, normal_sound_name, hard_sound_uri, hard_sound_name,
                  normal_play_in_silent, hard_play_in_silent,
                  reminder_volume, vibration_enabled, vibration_pattern,
                  repeat_sound, ringing_duration_sec,
                  wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
                  sync_frequency, sync_time, sync_weekday, sync_network, sync_charging_only, sync_when_online,
                  sync_include_reminders, sync_include_wallpapers, sync_include_prefs, last_sync_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            user.id,
            user.timezone,
            user.timeFormat,
            user.dateFormat,
            user.theme,
            user.defaultView,
            user.notificationsEnabled ? 1 : 0,
            user.showStrikethrough ? 1 : 0,
            nextExt.defaultNotificationLevel,
            nextExt.defaultSnoozeMinutes,
            nextExt.normalSoundUri,
            nextExt.normalSoundName,
            nextExt.hardSoundUri,
            nextExt.hardSoundName,
            nextExt.normalPlayInSilent ? 1 : 0,
            nextExt.hardPlayInSilent ? 1 : 0,
            nextExt.reminderVolume,
            nextExt.vibrationEnabled ? 1 : 0,
            nextExt.vibrationPattern,
            nextExt.repeatSound ? 1 : 0,
            nextExt.ringingDurationSec,
            nextExt.wallpaperType,
            nextExt.wallpaperValue,
            nextExt.wallpaperBrightness,
            nextExt.wallpaperBlur,
            nextExt.wallpaperOverlay,
            nextExt.syncFrequency,
            nextExt.syncTime,
            nextExt.syncWeekday,
            nextExt.syncNetwork,
            nextExt.syncChargingOnly ? 1 : 0,
            nextExt.syncWhenOnline ? 1 : 0,
            nextExt.syncIncludeReminders ? 1 : 0,
            nextExt.syncIncludeWallpapers ? 1 : 0,
            nextExt.syncIncludePrefs ? 1 : 0,
            nextExt.lastSyncAt,
            now,
          ],
        },
      ],
    });
  } else {
    const bucket = (await loadWebBucket(user.id)) || emptyBucket(user);
    bucket.profile = user;
    bucket.extendedPreferences = nextExt;
    await saveWebBucket(user.id, bucket);
  }

  if (enqueue) {
    await enqueueSync(user.id, 'preferences', 'prefs', {
      theme: user.theme,
      timezone: user.timezone,
      timeFormat: user.timeFormat,
      dateFormat: user.dateFormat,
      defaultView: user.defaultView,
      notificationsEnabled: user.notificationsEnabled,
      showStrikethrough: user.showStrikethrough,
      ...nextExt,
    });
  }
  return nextExt;
}

// ---------- Sync Queue ----------

function emitQueueUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vitaltrack:queue-updated'));
  }
}

export async function enqueueSync(
  userId: string,
  entityType: SyncQueueRow['entityType'],
  entityId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const now = new Date().toISOString();
  if (isNativeCapacitor()) {
    await VitalTrackDb.executeBatch({
      statements: [
        {
          sql: 'DELETE FROM sync_queue WHERE user_id = ? AND entity_type = ? AND entity_id = ?',
          params: [userId, entityType, entityId],
        },
        {
          sql: 'INSERT INTO sync_queue (id, user_id, entity_type, entity_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          params: [generateUuid(), userId, entityType, entityId, JSON.stringify(payload), now],
        },
      ],
    });
    emitQueueUpdated();
    return;
  }
  const bucket = await loadWebBucket(userId);
  if (!bucket) return;
  bucket.syncQueue = bucket.syncQueue.filter(
    (q) => !(q.entityType === entityType && q.entityId === entityId),
  );
  bucket.syncQueue.push({
    id: generateUuid(),
    userId,
    entityType,
    entityId,
    payload,
    createdAt: now,
  });
  await saveWebBucket(userId, bucket);
  emitQueueUpdated();
}

export async function getSyncQueue(userId: string): Promise<SyncQueueRow[]> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<{
      id: string;
      user_id: string;
      entity_type: SyncQueueRow['entityType'];
      entity_id: string;
      payload_json: string;
      created_at: string;
    }>({
      sql: 'SELECT id, user_id, entity_type, entity_id, payload_json, created_at FROM sync_queue WHERE user_id = ? ORDER BY created_at ASC',
      params: [userId],
    });
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: JSON.parse(r.payload_json),
      createdAt: r.created_at,
    }));
  }
  const bucket = await loadWebBucket(userId);
  return bucket?.syncQueue || [];
}

export async function clearSyncQueueIds(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (isNativeCapacitor()) {
    const placeholders = ids.map(() => '?').join(',');
    await VitalTrackDb.executeSql({
      sql: `DELETE FROM sync_queue WHERE user_id = ? AND id IN (${placeholders})`,
      params: [userId, ...ids],
    });
    emitQueueUpdated();
    return;
  }
  const bucket = await loadWebBucket(userId);
  if (!bucket) return;
  const set = new Set(ids);
  bucket.syncQueue = bucket.syncQueue.filter((q) => !set.has(q.id));
  await saveWebBucket(userId, bucket);
  emitQueueUpdated();
}

export async function getLocalStorageStats(
  userId: string,
): Promise<{ sizeBytes: number; pendingSyncCount: number }> {
  if (isNativeCapacitor()) {
    return VitalTrackDb.getDbStats({ userId });
  }
  const bucket = await loadWebBucket(userId);
  const bytes = bucket ? JSON.stringify(bucket).length * 2 : 0;
  return { sizeBytes: bytes, pendingSyncCount: bucket?.syncQueue.length || 0 };
}

// ---------- Tracking Reads & Mutations ----------

function formatMonthDates(year: number, month: number): {
  daysInMonth: number;
  dates: string[];
  monthStart: string;
  monthEnd: string;
} {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const dates: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dates.push(`${ym}-${String(d).padStart(2, '0')}`);
  }
  return { daysInMonth, dates, monthStart: dates[0], monthEnd: dates[dates.length - 1] };
}

export async function listAllColumnsLocal(userId: string): Promise<TrackingColumn[]> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: `SELECT * FROM tracking_columns WHERE user_id = ? AND is_deleted = 0
            ORDER BY category, is_archived ASC, display_order ASC, created_at ASC`,
      params: [userId],
    });
    return rows.map((c) => ({
      id: String(c.id),
      category: c.category as CategoryType,
      name: String(c.name),
      color: String(c.color),
      displayOrder: Number(c.display_order || 0),
      reminderTime: (c.reminder_time as string) || null,
      notificationEnabled: Number(c.notification_enabled || 0) === 1,
      notificationLevel: ((c.notification_level as string) === 'hard' ? 'hard' : 'normal'),
      soundUri: (c.sound_uri as string) || null,
      soundName: (c.sound_name as string) || null,
      playInSilent: c.play_in_silent == null ? null : Number(c.play_in_silent) === 1,
      vibrationEnabled: c.vibration_enabled == null ? null : Number(c.vibration_enabled) === 1,
      ringingDurationSec: c.ringing_duration_sec == null ? null : Number(c.ringing_duration_sec),
      snoozeMinutes: c.snooze_minutes == null ? null : Number(c.snooze_minutes),
      wallpaperType: (c.wallpaper_type as 'gradient' | 'solid' | 'image') || null,
      wallpaperValue: (c.wallpaper_value as string) || null,
      wallpaperBrightness: c.wallpaper_brightness == null ? null : Number(c.wallpaper_brightness),
      wallpaperBlur: c.wallpaper_blur == null ? null : Number(c.wallpaper_blur),
      wallpaperOverlay: c.wallpaper_overlay == null ? null : Number(c.wallpaper_overlay),
      isDefault: Number(c.is_default || 0) === 1,
      isArchived: Number(c.is_archived || 0) === 1,
      isDeleted: false,
      version: Number(c.version || 1),
      updatedAt: (c.updated_at as string) || undefined,
    }));
  }
  const bucket = await loadWebBucket(userId);
  return (bucket?.columns || [])
    .filter((c) => !c.isDeleted)
    .sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.displayOrder - b.displayOrder);
}

export async function listCategorySettingsLocal(userId: string): Promise<CategorySettings[]> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM category_settings WHERE user_id = ?',
      params: [userId],
    });
    return rows.map((r) => ({
      category: r.category as CategoryType,
      startDate: (r.start_date as string) || null,
      defaultView: (r.default_view as 'table' | 'calendar' | null) || null,
      showStrikethrough: Number(r.show_strikethrough ?? 1) === 1,
      updatedAt: (r.updated_at as string) || undefined,
    }));
  }
  const bucket = await loadWebBucket(userId);
  return bucket?.categories || [];
}

export async function updateCategorySettingsLocal(
  userId: string,
  category: CategoryType,
  patch: Partial<CategorySettings>,
  enqueue = true,
): Promise<CategorySettings> {
  const all = await listCategorySettingsLocal(userId);
  const current = all.find((c) => c.category === category) || {
    category,
    startDate: null,
    defaultView: null,
    showStrikethrough: true,
  };
  const now = new Date().toISOString();
  const next: CategorySettings = {
    category,
    startDate: patch.startDate !== undefined ? patch.startDate : current.startDate,
    defaultView: patch.defaultView !== undefined ? patch.defaultView : current.defaultView,
    showStrikethrough:
      patch.showStrikethrough !== undefined ? patch.showStrikethrough : current.showStrikethrough,
    updatedAt: now,
  };

  if (isNativeCapacitor()) {
    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO category_settings (user_id, category, start_date, default_view, show_strikethrough, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [
        userId,
        category,
        next.startDate,
        next.defaultView,
        next.showStrikethrough ? 1 : 0,
        now,
      ],
    });
  } else {
    const bucket = await loadWebBucket(userId);
    if (bucket) {
      bucket.categories = bucket.categories.filter((c) => c.category !== category);
      bucket.categories.push(next);
      await saveWebBucket(userId, bucket);
    }
  }

  if (enqueue) {
    await enqueueSync(userId, 'category', category, {
      category,
      startDate: next.startDate,
      defaultView: next.defaultView,
      showStrikethrough: next.showStrikethrough,
      updatedAt: now,
    });
  }
  return next;
}

export async function upsertColumnLocal(
  userId: string,
  col: TrackingColumn,
  enqueue = true,
): Promise<TrackingColumn> {
  const now = new Date().toISOString();
  const next: TrackingColumn = {
    ...col,
    notificationLevel: col.notificationLevel || 'normal',
    soundUri: col.soundUri ?? null,
    soundName: col.soundName ?? null,
    playInSilent: col.playInSilent ?? null,
    vibrationEnabled: col.vibrationEnabled ?? null,
    ringingDurationSec: col.ringingDurationSec ?? null,
    snoozeMinutes: col.snoozeMinutes ?? null,
    wallpaperType: col.wallpaperType ?? null,
    wallpaperValue: col.wallpaperValue ?? null,
    wallpaperBrightness: col.wallpaperBrightness ?? null,
    wallpaperBlur: col.wallpaperBlur ?? null,
    wallpaperOverlay: col.wallpaperOverlay ?? null,
    isDeleted: Boolean(col.isDeleted),
    version: (col.version || 0) + 1,
    updatedAt: now,
  };

  if (isNativeCapacitor()) {
    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO tracking_columns (
              id, user_id, category, name, color, display_order, reminder_time,
              notification_enabled, notification_level, sound_uri, sound_name, play_in_silent,
              vibration_enabled, ringing_duration_sec, snooze_minutes,
              wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
              is_default, is_archived, is_deleted, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM tracking_columns WHERE id = ?), ?), ?)`,
      params: [
        next.id,
        userId,
        next.category,
        next.name,
        next.color,
        next.displayOrder,
        next.reminderTime,
        next.notificationEnabled ? 1 : 0,
        next.notificationLevel,
        next.soundUri,
        next.soundName,
        next.playInSilent == null ? null : next.playInSilent ? 1 : 0,
        next.vibrationEnabled == null ? null : next.vibrationEnabled ? 1 : 0,
        next.ringingDurationSec ?? null,
        next.snoozeMinutes ?? null,
        next.wallpaperType ?? null,
        next.wallpaperValue ?? null,
        next.wallpaperBrightness ?? null,
        next.wallpaperBlur ?? null,
        next.wallpaperOverlay ?? null,
        next.isDefault ? 1 : 0,
        next.isArchived ? 1 : 0,
        next.isDeleted ? 1 : 0,
        next.version,
        next.id,
        now,
        now,
      ],
    });
  } else {
    const bucket = await loadWebBucket(userId);
    if (bucket) {
      bucket.columns = bucket.columns.filter((c) => c.id !== next.id);
      bucket.columns.push(next);
      await saveWebBucket(userId, bucket);
    }
  }

  if (enqueue) {
    await enqueueSync(userId, 'column', next.id, {
      ...next,
      updatedAt: now,
    });
  }
  return next;
}

export async function toggleRecordLocal(
  userId: string,
  category: CategoryType,
  columnId: string,
  recordDate: string,
  completed: boolean,
  dismissed = false,
  enqueue = true,
): Promise<void> {
  const now = new Date().toISOString();
  const completedAt = completed ? now : null;
  const effectiveDismissed = completed ? false : dismissed;

  if (isNativeCapacitor()) {
    const existing = await VitalTrackDb.querySql<{ id: string; version: number }>({
      sql: 'SELECT id, version FROM daily_records WHERE user_id = ? AND column_id = ? AND record_date = ?',
      params: [userId, columnId, recordDate],
    });
    const recId = existing.rows[0]?.id || generateUuid();
    const nextVersion = Number(existing.rows[0]?.version || 0) + 1;

    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO daily_records (
              id, user_id, category, column_id, record_date, completed, dismissed, completed_at, version, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        recId,
        userId,
        category,
        columnId,
        recordDate,
        completed ? 1 : 0,
        effectiveDismissed ? 1 : 0,
        completedAt,
        nextVersion,
        now,
      ],
    });

    if (category === 'exercise' && completed) {
      await setNoExerciseLocal(userId, recordDate, false, enqueue);
    }

    if (enqueue) {
      await enqueueSync(userId, 'record', `${columnId}:${recordDate}`, {
        id: recId,
        category,
        columnId,
        recordDate,
        completed,
        dismissed: effectiveDismissed,
        completedAt,
        version: nextVersion,
        updatedAt: now,
      });
    }
    return;
  }

  const bucket = await loadWebBucket(userId);
  if (!bucket) return;
  const idx = bucket.records.findIndex(
    (r) => r.columnId === columnId && r.recordDate === recordDate,
  );
  const recId = idx >= 0 ? bucket.records[idx].id : generateUuid();
  const nextVer = (idx >= 0 ? bucket.records[idx].version : 0) + 1;
  const row = {
    id: recId,
    category,
    columnId,
    recordDate,
    completed,
    dismissed: effectiveDismissed,
    completedAt,
    updatedAt: now,
    version: nextVer,
  };
  if (idx >= 0) bucket.records[idx] = row;
  else bucket.records.push(row);

  if (category === 'exercise' && completed) {
    const dsIdx = bucket.dayStatuses.findIndex(
      (s) => s.category === 'exercise' && s.recordDate === recordDate,
    );
    const dsRow = { category: 'exercise' as const, recordDate, noExercise: false, updatedAt: now };
    if (dsIdx >= 0) bucket.dayStatuses[dsIdx] = dsRow;
    else bucket.dayStatuses.push(dsRow);
  }
  await saveWebBucket(userId, bucket);

  if (enqueue) {
    await enqueueSync(userId, 'record', `${columnId}:${recordDate}`, row);
    if (category === 'exercise' && completed) {
      await enqueueSync(userId, 'dayStatus', `exercise:${recordDate}`, {
        category: 'exercise',
        recordDate,
        noExercise: false,
        updatedAt: now,
      });
    }
  }
}

export async function setNoExerciseLocal(
  userId: string,
  recordDate: string,
  noExercise: boolean,
  enqueue = true,
): Promise<void> {
  const now = new Date().toISOString();
  if (isNativeCapacitor()) {
    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO daily_day_statuses (user_id, category, record_date, no_exercise, updated_at)
            VALUES (?, 'exercise', ?, ?, ?)`,
      params: [userId, recordDate, noExercise ? 1 : 0, now],
    });
  } else {
    const bucket = await loadWebBucket(userId);
    if (bucket) {
      bucket.dayStatuses = bucket.dayStatuses.filter(
        (s) => !(s.category === 'exercise' && s.recordDate === recordDate),
      );
      bucket.dayStatuses.push({
        category: 'exercise',
        recordDate,
        noExercise,
        updatedAt: now,
      });
      await saveWebBucket(userId, bucket);
    }
  }
  if (enqueue) {
    await enqueueSync(userId, 'dayStatus', `exercise:${recordDate}`, {
      category: 'exercise',
      recordDate,
      noExercise,
      updatedAt: now,
    });
  }
}

export async function getLocalMonthData(
  userId: string,
  category: CategoryType,
  year: number,
  month: number,
  timezone: string,
): Promise<MonthData> {
  const snap = getClockSnapshot(timezone, '24h');
  const { daysInMonth, dates, monthStart, monthEnd } = formatMonthDates(year, month);
  const allSettings = await listCategorySettingsLocal(userId);
  const settings = allSettings.find((s) => s.category === category) || {
    startDate: null,
    defaultView: null,
    showStrikethrough: true,
  };
  const allCols = (await listAllColumnsLocal(userId)).filter((c) => c.category === category);

  let rawRecs: LocalSnapshot['records'] = [];
  let rawStatuses: LocalSnapshot['dayStatuses'] = [];

  if (isNativeCapacitor()) {
    const recQ = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: `SELECT * FROM daily_records WHERE user_id = ? AND category = ? AND record_date >= ? AND record_date <= ?`,
      params: [userId, category, monthStart, monthEnd],
    });
    rawRecs = recQ.rows.map((r) => ({
      id: String(r.id),
      category: r.category as CategoryType,
      columnId: String(r.column_id),
      recordDate: String(r.record_date),
      completed: Number(r.completed) === 1,
      dismissed: Number(r.dismissed) === 1,
      completedAt: (r.completed_at as string) || null,
      updatedAt: String(r.updated_at),
      version: Number(r.version || 1),
    }));

    const stQ = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: `SELECT * FROM daily_day_statuses WHERE user_id = ? AND category = ? AND record_date >= ? AND record_date <= ?`,
      params: [userId, category, monthStart, monthEnd],
    });
    rawStatuses = stQ.rows.map((s) => ({
      category: s.category as CategoryType,
      recordDate: String(s.record_date),
      noExercise: Number(s.no_exercise) === 1,
      updatedAt: String(s.updated_at),
    }));
  } else {
    const bucket = await loadWebBucket(userId);
    rawRecs = (bucket?.records || []).filter(
      (r) => r.category === category && r.recordDate >= monthStart && r.recordDate <= monthEnd,
    );
    rawStatuses = (bucket?.dayStatuses || []).filter(
      (s) => s.category === category && s.recordDate >= monthStart && s.recordDate <= monthEnd,
    );
  }

  const recordColIdsWithHistory = new Set(rawRecs.map((r) => r.columnId));
  const columns = allCols.filter((c) => !c.isArchived || recordColIdsWithHistory.has(c.id));

  const records: Record<string, Record<string, boolean>> = {};
  const dismissedRecords: Record<string, Record<string, boolean>> = {};
  for (const r of rawRecs) {
    if (!records[r.recordDate]) records[r.recordDate] = {};
    records[r.recordDate][r.columnId] = r.completed;
    if (r.dismissed && !r.completed) {
      if (!dismissedRecords[r.recordDate]) dismissedRecords[r.recordDate] = {};
      dismissedRecords[r.recordDate][r.columnId] = true;
    }
  }

  const dayStatuses: Record<string, { noExercise: boolean }> = {};
  for (const s of rawStatuses) {
    dayStatuses[s.recordDate] = { noExercise: s.noExercise };
  }

  return {
    category,
    year,
    month,
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
    daysInMonth,
    dates,
    localToday: snap.dateStr,
    currentYearMonth: snap.yearMonth,
    settings: {
      startDate: settings.startDate,
      defaultView: settings.defaultView,
      showStrikethrough: settings.showStrikethrough,
    },
    columns,
    records,
    dismissedRecords,
    dayStatuses,
  };
}

export async function getLocalDashboardData(
  userId: string,
  timezone: string,
): Promise<DashboardData> {
  const snap = getClockSnapshot(timezone, '24h');
  const [mealMd, proteinMd, exerciseMd] = await Promise.all([
    getLocalMonthData(userId, 'meal', snap.year, snap.month, timezone),
    getLocalMonthData(userId, 'protein', snap.year, snap.month, timezone),
    getLocalMonthData(userId, 'exercise', snap.year, snap.month, timezone),
  ]);

  const monthByCat: Record<CategoryType, MonthData> = {
    meal: mealMd,
    protein: proteinMd,
    exercise: exerciseMd,
  };

  const buildSummary = (cat: CategoryType): DashboardCategorySummary => {
    const md = monthByCat[cat];
    const activeColumns = md.columns.filter((c) => !c.isArchived);
    const todayRec = md.records[snap.dateStr] || {};
    const noExerciseToday = Boolean(md.dayStatuses[snap.dateStr]?.noExercise);
    const notStarted = !md.settings.startDate || snap.dateStr < md.settings.startDate;

    const todayCompleted = notStarted
      ? 0
      : activeColumns.filter((c) => Boolean(todayRec[c.id])).length;
    const todayTotal = notStarted ? 0 : activeColumns.length;
    const todayPct =
      notStarted || todayTotal === 0
        ? 0
        : cat === 'exercise' && todayCompleted > 0
          ? 100
          : Math.round((todayCompleted / todayTotal) * 100);

    let trackedDays = 0;
    let fullyCompletedDays = 0;
    let partiallyCompletedDays = 0;
    let missedDays = 0;

    if (md.settings.startDate) {
      for (const d of md.dates) {
        if (d < md.settings.startDate || d > snap.dateStr) continue;
        trackedDays++;
        const rec = md.records[d] || {};
        const doneCount = activeColumns.filter((c) => Boolean(rec[c.id])).length;
        const noEx = Boolean(md.dayStatuses[d]?.noExercise);
        if (cat === 'exercise') {
          if (!noEx && doneCount > 0) fullyCompletedDays++;
          else if (d < snap.dateStr || noEx) missedDays++;
        } else {
          if (activeColumns.length > 0 && doneCount === activeColumns.length) {
            fullyCompletedDays++;
          } else if (doneCount > 0) {
            partiallyCompletedDays++;
          } else if (d < snap.dateStr) {
            missedDays++;
          }
        }
      }
    }

    return {
      category: cat,
      startDate: md.settings.startDate,
      activeColumns: activeColumns.map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        completedToday: Boolean(todayRec[c.id]),
        dismissedToday:
          !todayRec[c.id] && Boolean(md.dismissedRecords?.[snap.dateStr]?.[c.id]),
        reminderTime: c.reminderTime,
        notificationEnabled: c.notificationEnabled,
      })),
      todayCompleted,
      todayTotal,
      todayPct,
      noExerciseToday,
      monthlyStats: {
        trackedDays,
        fullyCompletedDays,
        partiallyCompletedDays,
        missedDays,
      },
    };
  };

  const meal = buildSummary('meal');
  const protein = buildSummary('protein');
  const exercise = buildSummary('exercise');

  const overallTodayCompleted =
    meal.todayCompleted + protein.todayCompleted + exercise.todayCompleted;
  const overallTodayTotal = meal.todayTotal + protein.todayTotal + exercise.todayTotal;
  const overallTodayPct =
    overallTodayTotal > 0 ? Math.round((overallTodayCompleted / overallTodayTotal) * 100) : 0;

  // Build 14-day chart ending today
  const chartData: DashboardData['chartData'] = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 86_400_000);
    const dSnap = getClockSnapshot(timezone, '24h', dt);
    const dStr = dSnap.dateStr;
    const label = `${dStr.slice(8, 10)}/${dStr.slice(5, 7)}`;

    const dayPctFor = (cat: CategoryType) => {
      const md = monthByCat[cat];
      if (!md.settings.startDate || dStr < md.settings.startDate) return 0;
      const cols = md.columns.filter((c) => !c.isArchived);
      if (cols.length === 0) return 0;
      const done = cols.filter((c) => Boolean(md.records[dStr]?.[c.id])).length;
      if (cat === 'exercise' && done > 0) return 100;
      return Math.round((done / cols.length) * 100);
    };

    const mPct = dayPctFor('meal');
    const pPct = dayPctFor('protein');
    const ePct = dayPctFor('exercise');
    chartData.push({
      date: dStr,
      label,
      meal: mPct,
      protein: pPct,
      exercise: ePct,
      overall: Math.round((mPct + pPct + ePct) / 3),
    });
  }

  let currentStreak = 0;
  for (let i = chartData.length - 1; i >= 0; i--) {
    if (chartData[i].overall > 0) currentStreak++;
    else if (i < chartData.length - 1) break;
  }

  const upcomingReminders: DashboardData['upcomingReminders'] = [];
  for (const cat of ['meal', 'protein', 'exercise'] as const) {
    for (const col of monthByCat[cat].columns) {
      if (
        !col.isArchived &&
        col.notificationEnabled &&
        col.reminderTime &&
        col.reminderTime >= snap.hhmm
      ) {
        upcomingReminders.push({
          columnId: col.id,
          category: cat,
          name: col.name,
          color: col.color,
          reminderTime: col.reminderTime,
        });
      }
    }
  }
  upcomingReminders.sort((a, b) => a.reminderTime.localeCompare(b.reminderTime));

  return {
    localToday: snap.dateStr,
    currentYearMonth: snap.yearMonth,
    currentHHMM: snap.hhmm,
    overallTodayCompleted,
    overallTodayTotal,
    overallTodayPct,
    currentStreak,
    longestStreak: currentStreak,
    categories: { meal, protein, exercise },
    upcomingReminders,
    chartData,
  };
}

// ---------- Independent Reminders & Occurrences ----------

export async function listRemindersLocal(userId: string): Promise<ReminderItem[]> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM independent_reminders WHERE user_id = ? AND is_deleted = 0 ORDER BY reminder_time ASC, created_at DESC',
      params: [userId],
    });
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      description: (r.description as string) || null,
      startDate: String(r.start_date),
      reminderTime: String(r.reminder_time),
      notificationLevel: (r.notification_level as 'normal' | 'hard') || 'normal',
      repeatType: (r.repeat_type as ReminderItem['repeatType']) || 'daily',
      repeatWeekdays: r.repeat_weekdays ? JSON.parse(String(r.repeat_weekdays)) : null,
      repeatDates: r.repeat_dates ? JSON.parse(String(r.repeat_dates)) : null,
      repeatIntervalDays: r.repeat_interval_days != null ? Number(r.repeat_interval_days) : null,
      repeatUntilDate: (r.repeat_until_date as string) || null,
      soundUri: (r.sound_uri as string) || null,
      soundName: (r.sound_name as string) || null,
      vibrationEnabled: Number(r.vibration_enabled ?? 1) === 1,
      playInSilent: r.play_in_silent == null ? null : Number(r.play_in_silent) === 1,
      wallpaperType: (r.wallpaper_type as ReminderItem['wallpaperType']) || null,
      wallpaperValue: (r.wallpaper_value as string) || null,
      wallpaperBrightness: r.wallpaper_brightness != null ? Number(r.wallpaper_brightness) : null,
      wallpaperBlur: r.wallpaper_blur != null ? Number(r.wallpaper_blur) : null,
      wallpaperOverlay: r.wallpaper_overlay != null ? Number(r.wallpaper_overlay) : null,
      enabled: Number(r.enabled ?? 1) === 1,
      isDeleted: false,
      version: Number(r.version || 1),
      createdAt: (r.created_at as string) || undefined,
      updatedAt: String(r.updated_at),
    }));
  }
  const bucket = await loadWebBucket(userId);
  return (bucket?.reminders || [])
    .filter((r) => !r.isDeleted)
    .sort((a, b) => a.reminderTime.localeCompare(b.reminderTime));
}

export async function upsertReminderLocal(
  userId: string,
  item: ReminderItem,
  enqueue = true,
): Promise<ReminderItem> {
  const now = new Date().toISOString();
  const next: ReminderItem = {
    ...item,
    version: (item.version || 0) + 1,
    createdAt: item.createdAt || now,
    updatedAt: now,
  };

  if (isNativeCapacitor()) {
    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO independent_reminders (
              id, user_id, title, description, start_date, reminder_time, notification_level,
              repeat_type, repeat_weekdays, repeat_dates, repeat_interval_days, repeat_until_date,
              sound_uri, sound_name, vibration_enabled, play_in_silent, wallpaper_type, wallpaper_value,
              wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
              enabled, is_deleted, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        next.id,
        userId,
        next.title,
        next.description,
        next.startDate,
        next.reminderTime,
        next.notificationLevel,
        next.repeatType,
        next.repeatWeekdays ? JSON.stringify(next.repeatWeekdays) : null,
        next.repeatDates ? JSON.stringify(next.repeatDates) : null,
        next.repeatIntervalDays,
        next.repeatUntilDate,
        next.soundUri,
        next.soundName,
        next.vibrationEnabled ? 1 : 0,
        next.playInSilent == null ? null : next.playInSilent ? 1 : 0,
        next.wallpaperType,
        next.wallpaperValue,
        next.wallpaperBrightness ?? null,
        next.wallpaperBlur ?? null,
        next.wallpaperOverlay ?? null,
        next.enabled ? 1 : 0,
        next.isDeleted ? 1 : 0,
        next.version,
        next.createdAt,
        next.updatedAt,
      ],
    });
  } else {
    const bucket = await loadWebBucket(userId);
    if (bucket) {
      bucket.reminders = bucket.reminders.filter((r) => r.id !== next.id);
      bucket.reminders.push(next);
      await saveWebBucket(userId, bucket);
    }
  }

  if (enqueue) {
    await enqueueSync(userId, 'reminder', next.id, next as unknown as Record<string, unknown>);
  }
  return next;
}

export async function listOccurrencesLocal(userId: string): Promise<ReminderOccurrence[]> {
  if (isNativeCapacitor()) {
    const { rows } = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM reminder_occurrences WHERE user_id = ? ORDER BY scheduled_date DESC, scheduled_time DESC',
      params: [userId],
    });
    return rows.map((o) => ({
      id: String(o.id),
      sourceType: o.source_type as 'reminder' | 'task',
      sourceId: String(o.source_id),
      category: (o.category as string) || null,
      scheduledDate: String(o.scheduled_date),
      scheduledTime: String(o.scheduled_time),
      status: o.status as ReminderOccurrence['status'],
      snoozeUntil: (o.snooze_until as string) || null,
      actionAt: (o.action_at as string) || null,
      updatedAt: String(o.updated_at),
    }));
  }
  const bucket = await loadWebBucket(userId);
  return bucket?.occurrences || [];
}

export async function upsertOccurrenceLocal(
  userId: string,
  occ: Omit<ReminderOccurrence, 'id' | 'updatedAt'> & { id?: string },
  enqueue = true,
): Promise<ReminderOccurrence> {
  const now = new Date().toISOString();
  const next: ReminderOccurrence = {
    id: occ.id || generateUuid(),
    sourceType: occ.sourceType,
    sourceId: occ.sourceId,
    category: occ.category ?? null,
    scheduledDate: occ.scheduledDate,
    scheduledTime: occ.scheduledTime,
    status: occ.status,
    snoozeUntil: occ.snoozeUntil ?? null,
    actionAt: occ.actionAt ?? now,
    updatedAt: now,
  };

  if (isNativeCapacitor()) {
    await VitalTrackDb.executeSql({
      sql: `INSERT OR REPLACE INTO reminder_occurrences (
              id, user_id, source_type, source_id, category, scheduled_date,
              scheduled_time, status, snooze_until, action_at, updated_at
            ) VALUES (
              COALESCE((SELECT id FROM reminder_occurrences WHERE user_id = ? AND source_type = ? AND source_id = ? AND scheduled_date = ?), ?),
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )`,
      params: [
        userId,
        next.sourceType,
        next.sourceId,
        next.scheduledDate,
        next.id,
        userId,
        next.sourceType,
        next.sourceId,
        next.category,
        next.scheduledDate,
        next.scheduledTime,
        next.status,
        next.snoozeUntil,
        next.actionAt,
        next.updatedAt,
      ],
    });
  } else {
    const bucket = await loadWebBucket(userId);
    if (bucket) {
      bucket.occurrences = bucket.occurrences.filter(
        (o) =>
          !(
            o.sourceType === next.sourceType &&
            o.sourceId === next.sourceId &&
            o.scheduledDate === next.scheduledDate
          ),
      );
      bucket.occurrences.push(next);
      await saveWebBucket(userId, bucket);
    }
  }

  if (enqueue) {
    await enqueueSync(
      userId,
      'occurrence',
      `${next.sourceType}:${next.sourceId}:${next.scheduledDate}`,
      next as unknown as Record<string, unknown>,
    );
  }
  return next;
}

// ---------- Cloud-to-Local Migration & Full Export Snapshot ----------

export async function exportFullLocalSnapshot(userId: string): Promise<LocalSnapshot> {
  const [extPrefs, categories, allCols, reminders, occurrences] = await Promise.all([
    getExtendedPreferences(userId),
    listCategorySettingsLocal(userId),
    listAllColumnsLocal(userId),
    listRemindersLocal(userId),
    listOccurrencesLocal(userId),
  ]);

  let records: LocalSnapshot['records'] = [];
  let dayStatuses: LocalSnapshot['dayStatuses'] = [];
  let user: UserProfile | undefined;

  if (isNativeCapacitor()) {
    const acc = await VitalTrackDb.querySql<{ profile_json: string }>({
      sql: 'SELECT profile_json FROM user_accounts WHERE user_id = ?',
      params: [userId],
    });
    if (acc.rows[0]?.profile_json) user = JSON.parse(acc.rows[0].profile_json);

    const recQ = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM daily_records WHERE user_id = ?',
      params: [userId],
    });
    records = recQ.rows.map((r) => ({
      id: String(r.id),
      category: r.category as CategoryType,
      columnId: String(r.column_id),
      recordDate: String(r.record_date),
      completed: Number(r.completed) === 1,
      dismissed: Number(r.dismissed) === 1,
      completedAt: (r.completed_at as string) || null,
      updatedAt: String(r.updated_at),
      version: Number(r.version || 1),
    }));

    const dsQ = await VitalTrackDb.querySql<Record<string, unknown>>({
      sql: 'SELECT * FROM daily_day_statuses WHERE user_id = ?',
      params: [userId],
    });
    dayStatuses = dsQ.rows.map((s) => ({
      category: s.category as CategoryType,
      recordDate: String(s.record_date),
      noExercise: Number(s.no_exercise) === 1,
      updatedAt: String(s.updated_at),
    }));
  } else {
    const bucket = await loadWebBucket(userId);
    user = bucket?.profile;
    records = bucket?.records || [];
    dayStatuses = bucket?.dayStatuses || [];
  }

  return {
    user,
    extendedPreferences: extPrefs,
    categories,
    columns: allCols,
    records,
    dayStatuses,
    reminders,
    occurrences,
  };
}

export async function applySnapshotToLocal(
  userId: string,
  snapshot: LocalSnapshot,
  mode: 'merge' | 'replace',
): Promise<void> {
  if (mode === 'replace') {
    if (isNativeCapacitor()) {
      await VitalTrackDb.executeBatch({
        statements: [
          { sql: 'DELETE FROM category_settings WHERE user_id = ?', params: [userId] },
          { sql: 'DELETE FROM tracking_columns WHERE user_id = ?', params: [userId] },
          { sql: 'DELETE FROM daily_records WHERE user_id = ?', params: [userId] },
          { sql: 'DELETE FROM daily_day_statuses WHERE user_id = ?', params: [userId] },
          { sql: 'DELETE FROM independent_reminders WHERE user_id = ?', params: [userId] },
          { sql: 'DELETE FROM reminder_occurrences WHERE user_id = ?', params: [userId] },
        ],
      });
    } else {
      const existing = await loadWebBucket(userId);
      if (existing) {
        const fresh = emptyBucket(snapshot.user || existing.profile);
        await saveWebBucket(userId, fresh);
      }
    }
  }

  const session = await getLocalAuthSession();
  const baseUser = snapshot.user || session.profile;
  if (baseUser) {
    await savePreferencesLocal(
      baseUser,
      { ...DEFAULT_EXTENDED_PREFS, ...snapshot.extendedPreferences },
      false,
    );
  }

  if (snapshot.categories?.length) {
    const existingCats = mode === 'merge' ? await listCategorySettingsLocal(userId) : [];
    for (const c of snapshot.categories) {
      if (!c.category) continue;
      if (mode === 'merge') {
        const existing = existingCats.find((x) => x.category === c.category);
        if (isLocalSameOrNewer(existing?.updatedAt, c.updatedAt)) {
          continue;
        }
      }
      await updateCategorySettingsLocal(userId, c.category, c, false);
    }
  }

  const existingCols = await listAllColumnsLocal(userId);
  for (const col of snapshot.columns || []) {
    if (mode === 'merge') {
      const match = existingCols.find((x) => x.id === col.id);
      if (isLocalSameOrNewer(match?.updatedAt, col.updatedAt)) continue;
    }
    await upsertColumnLocal(userId, col, false);
  }

  const pendingRecordKeys = new Set<string>();
  if (mode === 'merge') {
    if (isNativeCapacitor()) {
      const qRows = await VitalTrackDb.querySql<{ entity_id: string }>({
        sql: `SELECT entity_id FROM sync_queue WHERE user_id = ? AND entity_type = 'record'`,
        params: [userId],
      });
      for (const q of qRows.rows) pendingRecordKeys.add(String(q.entity_id));
    } else {
      const bucket = await loadWebBucket(userId);
      for (const q of bucket?.syncQueue || []) {
        if (q.entityType === 'record') pendingRecordKeys.add(q.entityId);
      }
    }
  }

  for (const rec of snapshot.records || []) {
    if (mode === 'merge' && pendingRecordKeys.has(`${rec.columnId}:${rec.recordDate}`)) {
      continue;
    }
    await toggleRecordLocal(
      userId,
      rec.category,
      rec.columnId,
      rec.recordDate,
      Boolean(rec.completed),
      Boolean(rec.dismissed),
      false,
    );
  }

  for (const ds of snapshot.dayStatuses || []) {
    await setNoExerciseLocal(userId, ds.recordDate, Boolean(ds.noExercise), false);
  }

  const existingRems = await listRemindersLocal(userId);
  for (const rem of snapshot.reminders || []) {
    if (mode === 'merge') {
      const match = existingRems.find((x) => x.id === rem.id);
      if (isLocalSameOrNewer(match?.updatedAt, rem.updatedAt)) continue;
      const resolvedDates =
        rem.repeatType === 'dates' && (!rem.repeatDates || rem.repeatDates.length === 0) && match?.repeatDates?.length
          ? match.repeatDates
          : rem.repeatDates;
      await upsertReminderLocal(userId, { ...rem, repeatDates: resolvedDates }, false);
      continue;
    }
    await upsertReminderLocal(userId, rem, false);
  }

  for (const occ of snapshot.occurrences || []) {
    await upsertOccurrenceLocal(userId, occ, false);
  }
}

function isLocalSameOrNewer(localIso?: string | null, remoteIso?: string | null): boolean {
  if (!localIso || !remoteIso) return false;
  const l = Date.parse(localIso);
  const r = Date.parse(remoteIso);
  if (Number.isFinite(l) && Number.isFinite(r)) return l >= r;
  return localIso >= remoteIso;
}
