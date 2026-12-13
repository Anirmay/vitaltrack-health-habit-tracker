import { query, withTransaction } from '../db/pool.js';
import { getUserProfileById } from './authService.js';

export interface SyncPushPayload {
  preferences?: Record<string, unknown>;
  categories?: {
    category: 'meal' | 'protein' | 'exercise';
    startDate: string | null;
    defaultView: 'table' | 'calendar' | null;
    showStrikethrough: boolean;
    updatedAt: string;
  }[];
  columns?: {
    id: string;
    category: 'meal' | 'protein' | 'exercise';
    name: string;
    color: string;
    displayOrder: number;
    reminderTime: string | null;
    notificationEnabled: boolean;
    notificationLevel: 'normal' | 'hard';
    soundUri: string | null;
    soundName: string | null;
    playInSilent?: boolean | null;
    vibrationEnabled?: boolean | null;
    ringingDurationSec?: number | null;
    snoozeMinutes?: number | null;
    wallpaperType?: 'gradient' | 'solid' | 'image' | null;
    wallpaperValue?: string | null;
    wallpaperBrightness?: number | null;
    wallpaperBlur?: number | null;
    wallpaperOverlay?: number | null;
    isDefault: boolean;
    isArchived: boolean;
    isDeleted: boolean;
    updatedAt: string;
    version?: number;
  }[];
  records?: {
    id?: string;
    category: 'meal' | 'protein' | 'exercise';
    columnId: string;
    recordDate: string;
    completed: boolean;
    dismissed: boolean;
    completedAt: string | null;
    updatedAt: string;
    version?: number;
  }[];
  dayStatuses?: {
    category: 'meal' | 'protein' | 'exercise';
    recordDate: string;
    noExercise: boolean;
    updatedAt: string;
  }[];
  reminders?: {
    id: string;
    title: string;
    description: string | null;
    startDate: string;
    reminderTime: string;
    notificationLevel: 'normal' | 'hard';
    repeatType: string;
    repeatWeekdays: number[] | null;
    repeatDates?: string[] | null;
    repeatIntervalDays: number | null;
    repeatUntilDate: string | null;
    soundUri: string | null;
    soundName: string | null;
    vibrationEnabled: boolean;
    playInSilent?: boolean | null;
    wallpaperType: string | null;
    wallpaperValue: string | null;
    wallpaperBrightness?: number | null;
    wallpaperBlur?: number | null;
    wallpaperOverlay?: number | null;
    enabled: boolean;
    isDeleted: boolean;
    createdAt?: string;
    updatedAt: string;
    version?: number;
  }[];
  occurrences?: {
    id?: string;
    sourceType: 'reminder' | 'task';
    sourceId: string;
    category: string | null;
    scheduledDate: string;
    scheduledTime: string;
    status: 'upcoming' | 'completed' | 'dismissed' | 'missed' | 'snoozed';
    snoozeUntil: string | null;
    actionAt: string | null;
    updatedAt: string;
  }[];
}

export async function pullFullUserSnapshot(userId: string) {
  const user = await getUserProfileById(userId);

  const prefRes = await query(
    `SELECT * FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  const p = prefRes.rows[0] || {};

  const categories = (
    await query(
      `SELECT category, start_date, default_view, show_strikethrough, updated_at
       FROM category_settings WHERE user_id = $1`,
      [userId],
    )
  ).rows.map((r) => ({
    category: r.category,
    startDate: r.start_date,
    defaultView: r.default_view,
    showStrikethrough: r.show_strikethrough,
    updatedAt: r.updated_at,
  }));

  const columns = (
    await query(
      `SELECT id, category, name, color, display_order, reminder_time, notification_enabled,
              notification_level, sound_uri, sound_name, play_in_silent,
              vibration_enabled, ringing_duration_sec, snooze_minutes,
              wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
              is_default, is_archived, is_deleted, updated_at, version
       FROM tracking_columns
       WHERE user_id = $1
       ORDER BY category, display_order ASC, created_at ASC`,
      [userId],
    )
  ).rows.map((c) => ({
    id: c.id,
    category: c.category,
    name: c.name,
    color: c.color,
    displayOrder: c.display_order,
    reminderTime: c.reminder_time,
    notificationEnabled: c.notification_enabled,
    notificationLevel: c.notification_level || 'normal',
    soundUri: c.sound_uri || null,
    soundName: c.sound_name || null,
    playInSilent: c.play_in_silent ?? null,
    vibrationEnabled: c.vibration_enabled ?? null,
    ringingDurationSec: c.ringing_duration_sec ?? null,
    snoozeMinutes: c.snooze_minutes ?? null,
    wallpaperType: c.wallpaper_type ?? null,
    wallpaperValue: c.wallpaper_value ?? null,
    wallpaperBrightness: c.wallpaper_brightness ?? null,
    wallpaperBlur: c.wallpaper_blur ?? null,
    wallpaperOverlay: c.wallpaper_overlay ?? null,
    isDefault: c.is_default,
    isArchived: c.is_archived,
    isDeleted: Boolean(c.is_deleted),
    updatedAt: c.updated_at,
    version: c.version || 1,
  }));

  const records = (
    await query(
      `SELECT id, category, column_id, record_date, completed, dismissed, completed_at, updated_at, version
       FROM daily_records WHERE user_id = $1`,
      [userId],
    )
  ).rows.map((r) => ({
    id: r.id,
    category: r.category,
    columnId: r.column_id,
    recordDate: r.record_date,
    completed: r.completed,
    dismissed: Boolean(r.dismissed),
    completedAt: r.completed_at,
    updatedAt: r.updated_at,
    version: r.version || 1,
  }));

  const dayStatuses = (
    await query(
      `SELECT category, record_date, no_exercise, updated_at
       FROM daily_day_statuses WHERE user_id = $1`,
      [userId],
    )
  ).rows.map((s) => ({
    category: s.category,
    recordDate: s.record_date,
    noExercise: s.no_exercise,
    updatedAt: s.updated_at,
  }));

  const reminders = (
    await query(
      `SELECT id, title, description, start_date, reminder_time, notification_level,
              repeat_type, repeat_weekdays, repeat_dates, repeat_interval_days, repeat_until_date,
              sound_uri, sound_name, vibration_enabled, play_in_silent, wallpaper_type, wallpaper_value,
              wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
              enabled, is_deleted, version, created_at, updated_at
       FROM independent_reminders WHERE user_id = $1`,
      [userId],
    )
  ).rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    startDate: r.start_date,
    reminderTime: r.reminder_time,
    notificationLevel: r.notification_level,
    repeatType: r.repeat_type,
    repeatWeekdays: r.repeat_weekdays,
    repeatDates: r.repeat_dates ?? null,
    repeatIntervalDays: r.repeat_interval_days,
    repeatUntilDate: r.repeat_until_date,
    soundUri: r.sound_uri,
    soundName: r.sound_name,
    vibrationEnabled: r.vibration_enabled,
    playInSilent: r.play_in_silent ?? null,
    wallpaperType: r.wallpaper_type,
    wallpaperValue: r.wallpaper_value,
    wallpaperBrightness: r.wallpaper_brightness ?? null,
    wallpaperBlur: r.wallpaper_blur ?? null,
    wallpaperOverlay: r.wallpaper_overlay ?? null,
    enabled: r.enabled,
    isDeleted: r.is_deleted,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const occurrences = (
    await query(
      `SELECT id, source_type, source_id, category, scheduled_date, scheduled_time,
              status, snooze_until, action_at, updated_at
       FROM reminder_occurrences WHERE user_id = $1`,
      [userId],
    )
  ).rows.map((o) => ({
    id: o.id,
    sourceType: o.source_type,
    sourceId: o.source_id,
    category: o.category,
    scheduledDate: o.scheduled_date,
    scheduledTime: o.scheduled_time,
    status: o.status,
    snoozeUntil: o.snooze_until,
    actionAt: o.action_at,
    updatedAt: o.updated_at,
  }));

  return {
    serverTime: new Date().toISOString(),
    user,
    extendedPreferences: {
      defaultNotificationLevel: p.default_notification_level || 'normal',
      defaultSnoozeMinutes: p.default_snooze_minutes ?? 15,
      normalSoundUri: p.normal_sound_uri || null,
      normalSoundName: p.normal_sound_name || 'System Default',
      hardSoundUri: p.hard_sound_uri || null,
      hardSoundName: p.hard_sound_name || 'VitalTrack Alarm',
      normalPlayInSilent: p.normal_play_in_silent ?? false,
      hardPlayInSilent: p.hard_play_in_silent ?? false,
      reminderVolume: p.reminder_volume ?? 85,
      vibrationEnabled: p.vibration_enabled ?? true,
      vibrationPattern: p.vibration_pattern || 'default',
      repeatSound: p.repeat_sound ?? true,
      ringingDurationSec: p.ringing_duration_sec ?? 45,
      wallpaperType: p.wallpaper_type || 'gradient',
      wallpaperValue: p.wallpaper_value || 'aurora',
      wallpaperBrightness: p.wallpaper_brightness ?? 100,
      wallpaperBlur: p.wallpaper_blur ?? 0,
      wallpaperOverlay: p.wallpaper_overlay ?? 35,
      syncFrequency: p.sync_frequency || 'daily',
      syncTime: p.sync_time || '23:00',
      syncWeekday: p.sync_weekday ?? 0,
      syncNetwork: p.sync_network || 'any',
      syncChargingOnly: p.sync_charging_only ?? false,
      syncWhenOnline: p.sync_when_online ?? true,
      syncIncludeReminders: p.sync_include_reminders ?? true,
      syncIncludeWallpapers: p.sync_include_wallpapers ?? false,
      syncIncludePrefs: p.sync_include_prefs ?? true,
      lastSyncAt: p.last_sync_at || null,
      updatedAt: p.updated_at || new Date().toISOString(),
    },
    categories,
    columns,
    records,
    dayStatuses,
    reminders,
    occurrences,
  };
}

export async function pushAndMergeUserSnapshot(userId: string, payload: SyncPushPayload) {
  let appliedCount = 0;

  await withTransaction(async (client) => {
    if (payload.preferences && typeof payload.preferences === 'object') {
      const p = payload.preferences as Record<string, unknown>;
      const res = await client.query(
        `UPDATE user_preferences
         SET theme = COALESCE($2, theme),
             timezone = COALESCE($3, timezone),
             time_format = COALESCE($4, time_format),
             date_format = COALESCE($5, date_format),
             default_view = COALESCE($6, default_view),
             notifications_enabled = COALESCE($7, notifications_enabled),
             show_strikethrough = COALESCE($8, show_strikethrough),
             default_notification_level = COALESCE($9, default_notification_level),
             default_snooze_minutes = COALESCE($10, default_snooze_minutes),
             normal_sound_uri = COALESCE($11, normal_sound_uri),
             normal_sound_name = COALESCE($12, normal_sound_name),
             hard_sound_uri = COALESCE($13, hard_sound_uri),
             hard_sound_name = COALESCE($14, hard_sound_name),
             normal_play_in_silent = COALESCE($34, normal_play_in_silent),
             hard_play_in_silent = COALESCE($35, hard_play_in_silent),
             reminder_volume = COALESCE($15, reminder_volume),
             vibration_enabled = COALESCE($16, vibration_enabled),
             vibration_pattern = COALESCE($17, vibration_pattern),
             repeat_sound = COALESCE($18, repeat_sound),
             ringing_duration_sec = COALESCE($19, ringing_duration_sec),
             wallpaper_type = COALESCE($20, wallpaper_type),
             wallpaper_value = COALESCE($21, wallpaper_value),
             wallpaper_brightness = COALESCE($22, wallpaper_brightness),
             wallpaper_blur = COALESCE($23, wallpaper_blur),
             wallpaper_overlay = COALESCE($24, wallpaper_overlay),
             sync_frequency = COALESCE($25, sync_frequency),
             sync_time = COALESCE($26, sync_time),
             sync_weekday = COALESCE($27, sync_weekday),
             sync_network = COALESCE($28, sync_network),
             sync_charging_only = COALESCE($29, sync_charging_only),
             sync_when_online = COALESCE($30, sync_when_online),
             sync_include_reminders = COALESCE($31, sync_include_reminders),
             sync_include_wallpapers = COALESCE($32, sync_include_wallpapers),
             sync_include_prefs = COALESCE($33, sync_include_prefs),
             updated_at = NOW()
         WHERE user_id = $1`,
        [
          userId,
          p.theme ?? null,
          p.timezone ?? null,
          p.timeFormat ?? null,
          p.dateFormat ?? null,
          p.defaultView ?? null,
          p.notificationsEnabled ?? null,
          p.showStrikethrough ?? null,
          p.defaultNotificationLevel ?? null,
          p.defaultSnoozeMinutes ?? null,
          p.normalSoundUri ?? null,
          p.normalSoundName ?? null,
          p.hardSoundUri ?? null,
          p.hardSoundName ?? null,
          p.reminderVolume ?? null,
          p.vibrationEnabled ?? null,
          p.vibrationPattern ?? null,
          p.repeatSound ?? null,
          p.ringingDurationSec ?? null,
          p.wallpaperType ?? null,
          p.wallpaperValue ?? null,
          p.wallpaperBrightness ?? null,
          p.wallpaperBlur ?? null,
          p.wallpaperOverlay ?? null,
          p.syncFrequency ?? null,
          p.syncTime ?? null,
          p.syncWeekday ?? null,
          p.syncNetwork ?? null,
          p.syncChargingOnly ?? null,
          p.syncWhenOnline ?? null,
          p.syncIncludeReminders ?? null,
          p.syncIncludeWallpapers ?? null,
          p.syncIncludePrefs ?? null,
          p.normalPlayInSilent ?? null,
          p.hardPlayInSilent ?? null,
        ],
      );
      appliedCount += res.rowCount || 0;
    }

    if (payload.categories?.length) {
      for (const cat of payload.categories) {
        const res = await client.query(
          `INSERT INTO category_settings (user_id, category, start_date, default_view, show_strikethrough, updated_at)
           VALUES ($1, $2, $3::date, $4, $5, $6::timestamptz)
           ON CONFLICT (user_id, category) DO UPDATE
             SET start_date = COALESCE(EXCLUDED.start_date, category_settings.start_date),
                 default_view = EXCLUDED.default_view,
                 show_strikethrough = EXCLUDED.show_strikethrough,
                 updated_at = EXCLUDED.updated_at
             WHERE category_settings.updated_at <= EXCLUDED.updated_at`,
          [
            userId,
            cat.category,
            cat.startDate,
            cat.defaultView,
            cat.showStrikethrough,
            cat.updatedAt || new Date().toISOString(),
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    if (payload.columns?.length) {
      for (const col of payload.columns) {
        const res = await client.query(
          `INSERT INTO tracking_columns (
             id, user_id, category, name, color, display_order, reminder_time,
             notification_enabled, notification_level, sound_uri, sound_name, play_in_silent,
             vibration_enabled, ringing_duration_sec, snooze_minutes,
             wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
             is_default, is_archived, is_deleted, updated_at, version
           )
           VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $18, $19, $20, $21, $22, $23, $24, $25, $13, $14, $15, $16::timestamptz, $17)
           ON CONFLICT (id) DO UPDATE
             SET name = EXCLUDED.name,
                 color = EXCLUDED.color,
                 display_order = EXCLUDED.display_order,
                 reminder_time = EXCLUDED.reminder_time,
                 notification_enabled = EXCLUDED.notification_enabled,
                 notification_level = EXCLUDED.notification_level,
                 sound_uri = EXCLUDED.sound_uri,
                 sound_name = EXCLUDED.sound_name,
                 play_in_silent = EXCLUDED.play_in_silent,
                 vibration_enabled = EXCLUDED.vibration_enabled,
                 ringing_duration_sec = EXCLUDED.ringing_duration_sec,
                 snooze_minutes = EXCLUDED.snooze_minutes,
                 wallpaper_type = EXCLUDED.wallpaper_type,
                 wallpaper_value = EXCLUDED.wallpaper_value,
                 wallpaper_brightness = EXCLUDED.wallpaper_brightness,
                 wallpaper_blur = EXCLUDED.wallpaper_blur,
                 wallpaper_overlay = EXCLUDED.wallpaper_overlay,
                 is_archived = EXCLUDED.is_archived,
                 is_deleted = EXCLUDED.is_deleted,
                 updated_at = EXCLUDED.updated_at,
                 version = EXCLUDED.version
             WHERE tracking_columns.user_id = $2
               AND tracking_columns.updated_at <= EXCLUDED.updated_at`,
          [
            col.id,
            userId,
            col.category,
            col.name,
            col.color,
            col.displayOrder,
            col.reminderTime,
            col.notificationEnabled,
            col.notificationLevel || 'normal',
            col.soundUri,
            col.soundName,
            col.playInSilent ?? null,
            col.isDefault,
            col.isArchived,
            col.isDeleted,
            col.updatedAt || new Date().toISOString(),
            col.version || 1,
            col.vibrationEnabled ?? null,
            col.ringingDurationSec ?? null,
            col.snoozeMinutes ?? null,
            col.wallpaperType ?? null,
            col.wallpaperValue ?? null,
            col.wallpaperBrightness ?? null,
            col.wallpaperBlur ?? null,
            col.wallpaperOverlay ?? null,
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    if (payload.records?.length) {
      for (const rec of payload.records) {
        const res = await client.query(
          `INSERT INTO daily_records (
             user_id, category, column_id, record_date, completed, dismissed, completed_at, updated_at, version
           )
           VALUES ($1, $2, $3::uuid, $4::date, $5, $6, $7::timestamptz, $8::timestamptz, $9)
           ON CONFLICT (user_id, column_id, record_date) DO UPDATE
             SET completed = EXCLUDED.completed,
                 dismissed = EXCLUDED.dismissed,
                 completed_at = EXCLUDED.completed_at,
                 updated_at = EXCLUDED.updated_at,
                 version = EXCLUDED.version
             WHERE daily_records.updated_at <= EXCLUDED.updated_at`,
          [
            userId,
            rec.category,
            rec.columnId,
            rec.recordDate,
            rec.completed,
            rec.dismissed,
            rec.completedAt,
            rec.updatedAt || new Date().toISOString(),
            rec.version || 1,
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    if (payload.dayStatuses?.length) {
      for (const st of payload.dayStatuses) {
        const res = await client.query(
          `INSERT INTO daily_day_statuses (user_id, category, record_date, no_exercise, updated_at)
           VALUES ($1, $2, $3::date, $4, $5::timestamptz)
           ON CONFLICT (user_id, category, record_date) DO UPDATE
             SET no_exercise = EXCLUDED.no_exercise,
                 updated_at = EXCLUDED.updated_at
             WHERE daily_day_statuses.updated_at <= EXCLUDED.updated_at`,
          [
            userId,
            st.category,
            st.recordDate,
            st.noExercise,
            st.updatedAt || new Date().toISOString(),
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    if (payload.reminders?.length) {
      for (const rem of payload.reminders) {
        const res = await client.query(
          `INSERT INTO independent_reminders (
             id, user_id, title, description, start_date, reminder_time, notification_level,
             repeat_type, repeat_weekdays, repeat_dates, repeat_interval_days, repeat_until_date,
             sound_uri, sound_name, vibration_enabled, play_in_silent, wallpaper_type, wallpaper_value,
             wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
             enabled, is_deleted, version, updated_at
           )
           VALUES (
             $1::uuid, $2, $3, $4, $5::date, $6, $7,
             $8, $9::jsonb, $10::jsonb, $11, $12::date,
             $13, $14, $15, $16, $17, $18,
             $19, $20, $21,
             $22, $23, $24, $25::timestamptz
           )
           ON CONFLICT (id) DO UPDATE
             SET title = EXCLUDED.title,
                 description = EXCLUDED.description,
                 start_date = EXCLUDED.start_date,
                 reminder_time = EXCLUDED.reminder_time,
                 notification_level = EXCLUDED.notification_level,
                 repeat_type = EXCLUDED.repeat_type,
                 repeat_weekdays = EXCLUDED.repeat_weekdays,
                 repeat_dates = EXCLUDED.repeat_dates,
                 repeat_interval_days = EXCLUDED.repeat_interval_days,
                 repeat_until_date = EXCLUDED.repeat_until_date,
                 sound_uri = EXCLUDED.sound_uri,
                 sound_name = EXCLUDED.sound_name,
                 vibration_enabled = EXCLUDED.vibration_enabled,
                 play_in_silent = EXCLUDED.play_in_silent,
                 wallpaper_type = EXCLUDED.wallpaper_type,
                 wallpaper_value = EXCLUDED.wallpaper_value,
                 wallpaper_brightness = EXCLUDED.wallpaper_brightness,
                 wallpaper_blur = EXCLUDED.wallpaper_blur,
                 wallpaper_overlay = EXCLUDED.wallpaper_overlay,
                 enabled = EXCLUDED.enabled,
                 is_deleted = EXCLUDED.is_deleted,
                 version = EXCLUDED.version,
                 updated_at = EXCLUDED.updated_at
             WHERE independent_reminders.user_id = $2
               AND independent_reminders.updated_at <= EXCLUDED.updated_at`,
          [
            rem.id,
            userId,
            rem.title,
            rem.description,
            rem.startDate,
            rem.reminderTime,
            rem.notificationLevel,
            rem.repeatType,
            rem.repeatWeekdays ? JSON.stringify(rem.repeatWeekdays) : null,
            rem.repeatDates ? JSON.stringify(rem.repeatDates) : null,
            rem.repeatIntervalDays,
            rem.repeatUntilDate,
            rem.soundUri,
            rem.soundName,
            rem.vibrationEnabled,
            rem.playInSilent ?? null,
            rem.wallpaperType,
            rem.wallpaperValue,
            rem.wallpaperBrightness ?? null,
            rem.wallpaperBlur ?? null,
            rem.wallpaperOverlay ?? null,
            rem.enabled,
            rem.isDeleted,
            rem.version || 1,
            rem.updatedAt || new Date().toISOString(),
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    if (payload.occurrences?.length) {
      for (const occ of payload.occurrences) {
        const res = await client.query(
          `INSERT INTO reminder_occurrences (
             user_id, source_type, source_id, category, scheduled_date, scheduled_time,
             status, snooze_until, action_at, updated_at
           )
           VALUES ($1, $2, $3::uuid, $4, $5::date, $6, $7, $8::timestamptz, $9::timestamptz, $10::timestamptz)
           ON CONFLICT (user_id, source_type, source_id, scheduled_date) DO UPDATE
             SET status = EXCLUDED.status,
                 snooze_until = EXCLUDED.snooze_until,
                 action_at = EXCLUDED.action_at,
                 updated_at = EXCLUDED.updated_at
             WHERE reminder_occurrences.updated_at <= EXCLUDED.updated_at`,
          [
            userId,
            occ.sourceType,
            occ.sourceId,
            occ.category,
            occ.scheduledDate,
            occ.scheduledTime,
            occ.status,
            occ.snoozeUntil,
            occ.actionAt,
            occ.updatedAt || new Date().toISOString(),
          ],
        );
        appliedCount += res.rowCount || 0;
      }
    }

    await client.query(
      `UPDATE user_preferences SET last_sync_at = NOW() WHERE user_id = $1`,
      [userId],
    );
  });

  const snapshot = await pullFullUserSnapshot(userId);
  return { ok: true, appliedCount, snapshot };
}
