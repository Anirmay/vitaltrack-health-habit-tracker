import { query, withTransaction } from '../db/pool.js';
import { AppError } from '../middleware/errorHandler.js';
import { formatMonthRange, getLocalDateParts } from '../utils/date.js';

export type CategoryType = 'meal' | 'protein' | 'exercise';

export interface TrackingColumnDTO {
  id: string;
  category: CategoryType;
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
}

export interface MonthDataDTO {
  category: CategoryType;
  year: number;
  month: number;
  yearMonth: string;
  daysInMonth: number;
  dates: string[];
  localToday: string;
  currentYearMonth: string;
  settings: {
    startDate: string | null;
    defaultView: 'table' | 'calendar' | null;
    showStrikethrough: boolean;
  };
  columns: TrackingColumnDTO[];
  records: Record<string, Record<string, boolean>>;
  dismissedRecords: Record<string, Record<string, boolean>>;
  dayStatuses: Record<string, { noExercise: boolean }>;
}

export function isValidDateStr(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export async function getMonthData(
  userId: string,
  category: CategoryType,
  year: number,
  month: number,
  timezone: string,
): Promise<MonthDataDTO> {
  const { startDate: monthStart, endDate: monthEnd, daysInMonth, dates } =
    formatMonthRange(year, month);
  const localParts = getLocalDateParts(timezone);

  const settingsRes = await query<{
    start_date: string | null;
    default_view: 'table' | 'calendar' | null;
    show_strikethrough: boolean;
  }>(
    `SELECT start_date, default_view, show_strikethrough
     FROM category_settings
     WHERE user_id = $1 AND category = $2`,
    [userId, category],
  );

  const settings = settingsRes.rows[0]
    ? {
        startDate: settingsRes.rows[0].start_date,
        defaultView: settingsRes.rows[0].default_view,
        showStrikethrough: settingsRes.rows[0].show_strikethrough,
      }
    : { startDate: null, defaultView: null, showStrikethrough: true };

  // Include active columns PLUS archived columns that have records in this month so history is preserved
  const colRes = await query<{
    id: string;
    category: CategoryType;
    name: string;
    color: string;
    display_order: number;
    reminder_time: string | null;
    notification_enabled: boolean;
    notification_level: 'normal' | 'hard';
    sound_uri: string | null;
    sound_name: string | null;
    play_in_silent: boolean | null;
    vibration_enabled: boolean | null;
    ringing_duration_sec: number | null;
    snooze_minutes: number | null;
    wallpaper_type: 'gradient' | 'solid' | 'image' | null;
    wallpaper_value: string | null;
    wallpaper_brightness: number | null;
    wallpaper_blur: number | null;
    wallpaper_overlay: number | null;
    is_default: boolean;
    is_archived: boolean;
  }>(
    `SELECT DISTINCT tc.id, tc.category, tc.name, tc.color, tc.display_order,
            tc.reminder_time, tc.notification_enabled, tc.notification_level,
            tc.sound_uri, tc.sound_name, tc.play_in_silent,
            tc.vibration_enabled, tc.ringing_duration_sec, tc.snooze_minutes,
            tc.wallpaper_type, tc.wallpaper_value, tc.wallpaper_brightness, tc.wallpaper_blur, tc.wallpaper_overlay,
            tc.is_default, tc.is_archived, tc.created_at
     FROM tracking_columns tc
     LEFT JOIN daily_records dr
       ON dr.column_id = tc.id
       AND dr.user_id = $1
       AND dr.record_date >= $3::date
       AND dr.record_date <= $4::date
     WHERE tc.user_id = $1
       AND tc.category = $2
       AND COALESCE(tc.is_deleted, FALSE) = FALSE
       AND (tc.is_archived = FALSE OR dr.id IS NOT NULL)
     ORDER BY tc.is_archived ASC, tc.display_order ASC, tc.created_at ASC`,
    [userId, category, monthStart, monthEnd],
  );

  const recRes = await query<{
    record_date: string;
    column_id: string;
    completed: boolean;
    dismissed: boolean;
  }>(
    `SELECT record_date, column_id, completed, COALESCE(dismissed, FALSE) AS dismissed
     FROM daily_records
     WHERE user_id = $1
       AND category = $2
       AND record_date >= $3::date
       AND record_date <= $4::date`,
    [userId, category, monthStart, monthEnd],
  );

  const statusRes = await query<{
    record_date: string;
    no_exercise: boolean;
  }>(
    `SELECT record_date, no_exercise
     FROM daily_day_statuses
     WHERE user_id = $1
       AND category = $2
       AND record_date >= $3::date
       AND record_date <= $4::date`,
    [userId, category, monthStart, monthEnd],
  );

  const records: Record<string, Record<string, boolean>> = {};
  const dismissedRecords: Record<string, Record<string, boolean>> = {};
  for (const row of recRes.rows) {
    if (!records[row.record_date]) {
      records[row.record_date] = {};
    }
    records[row.record_date][row.column_id] = row.completed;
    if (row.dismissed && !row.completed) {
      if (!dismissedRecords[row.record_date]) {
        dismissedRecords[row.record_date] = {};
      }
      dismissedRecords[row.record_date][row.column_id] = true;
    }
  }

  const dayStatuses: Record<string, { noExercise: boolean }> = {};
  for (const row of statusRes.rows) {
    dayStatuses[row.record_date] = { noExercise: row.no_exercise };
  }

  return {
    category,
    year,
    month,
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
    daysInMonth,
    dates,
    localToday: localParts.dateStr,
    currentYearMonth: localParts.yearMonth,
    settings,
    columns: colRes.rows.map((c) => ({
      id: c.id,
      category: c.category,
      name: c.name,
      color: c.color,
      displayOrder: c.display_order,
      reminderTime: c.reminder_time,
      notificationEnabled: c.notification_enabled,
      notificationLevel: c.notification_level || 'normal',
      soundUri: c.sound_uri ?? null,
      soundName: c.sound_name ?? null,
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
    })),
    records,
    dismissedRecords,
    dayStatuses,
  };
}

export async function updateCategorySettings(
  userId: string,
  category: CategoryType,
  input: {
    startDate?: string;
    defaultView?: 'table' | 'calendar' | null;
    showStrikethrough?: boolean;
  },
): Promise<{
  category: CategoryType;
  startDate: string | null;
  defaultView: 'table' | 'calendar' | null;
  showStrikethrough: boolean;
}> {
  if (input.startDate !== undefined && !isValidDateStr(input.startDate)) {
    throw new AppError('Invalid start date.', 400, 'INVALID_DATE');
  }

  await query(
    `INSERT INTO category_settings (user_id, category, start_date, default_view, show_strikethrough)
     VALUES ($1, $2, $3::date, $4, COALESCE($5, TRUE))
     ON CONFLICT (user_id, category) DO UPDATE
       SET start_date = COALESCE($3::date, category_settings.start_date),
           default_view = CASE WHEN $6::boolean THEN $4 ELSE category_settings.default_view END,
           show_strikethrough = COALESCE($5, category_settings.show_strikethrough),
           updated_at = NOW()`,
    [
      userId,
      category,
      input.startDate ?? null,
      input.defaultView ?? null,
      input.showStrikethrough ?? null,
      input.defaultView !== undefined,
    ],
  );

  const res = await query<{
    start_date: string | null;
    default_view: 'table' | 'calendar' | null;
    show_strikethrough: boolean;
  }>(
    'SELECT start_date, default_view, show_strikethrough FROM category_settings WHERE user_id = $1 AND category = $2',
    [userId, category],
  );

  return {
    category,
    startDate: res.rows[0].start_date,
    defaultView: res.rows[0].default_view,
    showStrikethrough: res.rows[0].show_strikethrough,
  };
}

async function assertDateWritable(
  userId: string,
  category: CategoryType,
  recordDate: string,
  timezone: string,
): Promise<void> {
  if (!isValidDateStr(recordDate)) {
    throw new AppError('Invalid calendar date.', 400, 'INVALID_DATE');
  }

  const localParts = getLocalDateParts(timezone);
  const recordMonth = recordDate.slice(0, 7);
  if (recordMonth > localParts.yearMonth) {
    throw new AppError(
      'You cannot mark dates belonging to future months.',
      400,
      'FUTURE_MONTH_RESTRICTED',
    );
  }

  const settingsRes = await query<{ start_date: string | null }>(
    'SELECT start_date FROM category_settings WHERE user_id = $1 AND category = $2',
    [userId, category],
  );
  const startDate = settingsRes.rows[0]?.start_date;
  if (!startDate) {
    throw new AppError(
      'Please select a tracking start date first.',
      400,
      'START_DATE_REQUIRED',
    );
  }
  if (recordDate < startDate) {
    throw new AppError(
      'Dates before your selected tracking start date cannot be modified.',
      400,
      'BEFORE_START_DATE',
    );
  }
}

export async function toggleDailyRecord(
  userId: string,
  category: CategoryType,
  timezone: string,
  input: { columnId: string; recordDate: string; completed: boolean; dismissed?: boolean },
): Promise<void> {
  await assertDateWritable(userId, category, input.recordDate, timezone);

  const colRes = await query<{ id: string; is_archived: boolean }>(
    'SELECT id, is_archived FROM tracking_columns WHERE id = $1 AND user_id = $2 AND category = $3 AND COALESCE(is_deleted, FALSE) = FALSE',
    [input.columnId, userId, category],
  );

  if (colRes.rowCount === 0) {
    throw new AppError('Tracking column not found.', 404, 'COLUMN_NOT_FOUND');
  }
  if (colRes.rows[0].is_archived) {
    throw new AppError('Archived columns cannot be modified.', 400, 'COLUMN_ARCHIVED');
  }

  const dismissedFlag = input.completed ? false : Boolean(input.dismissed);

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO daily_records (user_id, category, column_id, record_date, completed, dismissed, completed_at, updated_at, version)
       VALUES ($1, $2, $3, $4::date, $5, $6, CASE WHEN $5 THEN NOW() ELSE NULL END, NOW(), 1)
       ON CONFLICT (user_id, column_id, record_date) DO UPDATE
         SET completed = EXCLUDED.completed,
             dismissed = EXCLUDED.dismissed,
             completed_at = CASE WHEN EXCLUDED.completed THEN NOW() ELSE NULL END,
             updated_at = NOW(),
             version = daily_records.version + 1`,
      [userId, category, input.columnId, input.recordDate, input.completed, dismissedFlag],
    );

    // If an exercise is completed on this date, automatically clear no_exercise
    if (category === 'exercise' && input.completed) {
      await client.query(
        `INSERT INTO daily_day_statuses (user_id, category, record_date, no_exercise, updated_at)
         VALUES ($1, 'exercise', $2::date, FALSE, NOW())
         ON CONFLICT (user_id, category, record_date) DO UPDATE
           SET no_exercise = FALSE, updated_at = NOW()`,
        [userId, input.recordDate],
      );
    }
  });
}

export async function setExerciseNoExercise(
  userId: string,
  timezone: string,
  input: { recordDate: string; noExercise: boolean },
): Promise<void> {
  await assertDateWritable(userId, 'exercise', input.recordDate, timezone);

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO daily_day_statuses (user_id, category, record_date, no_exercise, updated_at)
       VALUES ($1, 'exercise', $2::date, $3, NOW())
       ON CONFLICT (user_id, category, record_date) DO UPDATE
         SET no_exercise = EXCLUDED.no_exercise, updated_at = NOW()`,
      [userId, input.recordDate, input.noExercise],
    );

    if (input.noExercise) {
      await client.query(
        `UPDATE daily_records
         SET completed = FALSE, completed_at = NULL, updated_at = NOW()
         WHERE user_id = $1 AND category = 'exercise' AND record_date = $2::date`,
        [userId, input.recordDate],
      );
    }
  });
}

export async function createColumn(
  userId: string,
  category: CategoryType,
  input: {
    name: string;
    color?: string;
    reminderTime?: string | null;
    notificationEnabled?: boolean;
    notificationLevel?: 'normal' | 'hard';
    soundUri?: string | null;
    soundName?: string | null;
    playInSilent?: boolean | null;
    vibrationEnabled?: boolean | null;
    ringingDurationSec?: number | null;
    snoozeMinutes?: number | null;
    wallpaperType?: 'gradient' | 'solid' | 'image' | null;
    wallpaperValue?: string | null;
    wallpaperBrightness?: number | null;
    wallpaperBlur?: number | null;
    wallpaperOverlay?: number | null;
  },
): Promise<TrackingColumnDTO> {
  const maxOrderRes = await query<{ max_order: number }>(
    `SELECT COALESCE(MAX(display_order), -1)::int AS max_order
     FROM tracking_columns
     WHERE user_id = $1 AND category = $2 AND is_archived = FALSE AND COALESCE(is_deleted, FALSE) = FALSE`,
    [userId, category],
  );
  const nextOrder = maxOrderRes.rows[0].max_order + 1;
  const palette = ['#8b5cf6', '#10b981', '#3b82f6', '#06b6d4', '#f59e0b', '#ec4899', '#ef4444'];
  const defaultColor = palette[nextOrder % palette.length];

  const inserted = await query<{
    id: string;
    category: CategoryType;
    name: string;
    color: string;
    display_order: number;
    reminder_time: string | null;
    notification_enabled: boolean;
    notification_level: 'normal' | 'hard';
    sound_uri: string | null;
    sound_name: string | null;
    play_in_silent: boolean | null;
    vibration_enabled: boolean | null;
    ringing_duration_sec: number | null;
    snooze_minutes: number | null;
    wallpaper_type: 'gradient' | 'solid' | 'image' | null;
    wallpaper_value: string | null;
    wallpaper_brightness: number | null;
    wallpaper_blur: number | null;
    wallpaper_overlay: number | null;
    is_default: boolean;
    is_archived: boolean;
  }>(
    `INSERT INTO tracking_columns (
       user_id, category, name, color, display_order, reminder_time, notification_enabled,
       notification_level, sound_uri, sound_name, play_in_silent,
       vibration_enabled, ringing_duration_sec, snooze_minutes,
       wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
       is_default, version
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, FALSE, 1)
     RETURNING id, category, name, color, display_order, reminder_time, notification_enabled,
               notification_level, sound_uri, sound_name, play_in_silent,
               vibration_enabled, ringing_duration_sec, snooze_minutes,
               wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
               is_default, is_archived`,
    [
      userId,
      category,
      input.name.trim(),
      input.color || defaultColor,
      nextOrder,
      input.reminderTime || null,
      Boolean(input.notificationEnabled && input.reminderTime),
      input.notificationLevel || 'normal',
      input.soundUri ?? null,
      input.soundName ?? null,
      input.playInSilent ?? null,
      input.vibrationEnabled ?? null,
      input.ringingDurationSec ?? null,
      input.snoozeMinutes ?? null,
      input.wallpaperType ?? null,
      input.wallpaperValue ?? null,
      input.wallpaperBrightness ?? null,
      input.wallpaperBlur ?? null,
      input.wallpaperOverlay ?? null,
    ],
  );

  const c = inserted.rows[0];
  return {
    id: c.id,
    category: c.category,
    name: c.name,
    color: c.color,
    displayOrder: c.display_order,
    reminderTime: c.reminder_time,
    notificationEnabled: c.notification_enabled,
    notificationLevel: c.notification_level || 'normal',
    soundUri: c.sound_uri ?? null,
    soundName: c.sound_name ?? null,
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
  };
}

export async function updateColumn(
  userId: string,
  columnId: string,
  input: {
    name?: string;
    color?: string;
    reminderTime?: string | null;
    notificationEnabled?: boolean;
    notificationLevel?: 'normal' | 'hard';
    soundUri?: string | null;
    soundName?: string | null;
    playInSilent?: boolean | null;
    vibrationEnabled?: boolean | null;
    ringingDurationSec?: number | null;
    snoozeMinutes?: number | null;
    wallpaperType?: 'gradient' | 'solid' | 'image' | null;
    wallpaperValue?: string | null;
    wallpaperBrightness?: number | null;
    wallpaperBlur?: number | null;
    wallpaperOverlay?: number | null;
    displayOrder?: number;
    isArchived?: boolean;
  },
): Promise<TrackingColumnDTO> {
  const existing = await query<{ id: string }>(
    'SELECT id FROM tracking_columns WHERE id = $1 AND user_id = $2 AND COALESCE(is_deleted, FALSE) = FALSE',
    [columnId, userId],
  );
  if (existing.rowCount === 0) {
    throw new AppError('Column not found.', 404, 'COLUMN_NOT_FOUND');
  }

  const hasReminderField = input.reminderTime !== undefined;
  const hasArchivedField = input.isArchived !== undefined;
  const hasSoundUriField = input.soundUri !== undefined;
  const hasSoundNameField = input.soundName !== undefined;
  const hasPlayInSilentField = input.playInSilent !== undefined;
  const hasVibrationField = input.vibrationEnabled !== undefined;
  const hasRingDurationField = input.ringingDurationSec !== undefined;
  const hasSnoozeField = input.snoozeMinutes !== undefined;
  const hasWpTypeField = input.wallpaperType !== undefined;
  const hasWpValueField = input.wallpaperValue !== undefined;
  const hasWpBrightField = input.wallpaperBrightness !== undefined;
  const hasWpBlurField = input.wallpaperBlur !== undefined;
  const hasWpOverlayField = input.wallpaperOverlay !== undefined;

  const updated = await query<{
    id: string;
    category: CategoryType;
    name: string;
    color: string;
    display_order: number;
    reminder_time: string | null;
    notification_enabled: boolean;
    notification_level: 'normal' | 'hard';
    sound_uri: string | null;
    sound_name: string | null;
    play_in_silent: boolean | null;
    vibration_enabled: boolean | null;
    ringing_duration_sec: number | null;
    snooze_minutes: number | null;
    wallpaper_type: 'gradient' | 'solid' | 'image' | null;
    wallpaper_value: string | null;
    wallpaper_brightness: number | null;
    wallpaper_blur: number | null;
    wallpaper_overlay: number | null;
    is_default: boolean;
    is_archived: boolean;
  }>(
    `UPDATE tracking_columns
     SET name = COALESCE($1, name),
         color = COALESCE($2, color),
         reminder_time = CASE WHEN $3::boolean THEN $4 ELSE reminder_time END,
         notification_enabled = COALESCE($5, notification_enabled),
         notification_level = COALESCE($6, notification_level),
         sound_uri = CASE WHEN $7::boolean THEN $8 ELSE sound_uri END,
         sound_name = CASE WHEN $9::boolean THEN $10 ELSE sound_name END,
         play_in_silent = CASE WHEN $16::boolean THEN $17 ELSE play_in_silent END,
         vibration_enabled = CASE WHEN $18::boolean THEN $19 ELSE vibration_enabled END,
         ringing_duration_sec = CASE WHEN $20::boolean THEN $21 ELSE ringing_duration_sec END,
         snooze_minutes = CASE WHEN $22::boolean THEN $23 ELSE snooze_minutes END,
         wallpaper_type = CASE WHEN $24::boolean THEN $25 ELSE wallpaper_type END,
         wallpaper_value = CASE WHEN $26::boolean THEN $27 ELSE wallpaper_value END,
         wallpaper_brightness = CASE WHEN $28::boolean THEN $29 ELSE wallpaper_brightness END,
         wallpaper_blur = CASE WHEN $30::boolean THEN $31 ELSE wallpaper_blur END,
         wallpaper_overlay = CASE WHEN $32::boolean THEN $33 ELSE wallpaper_overlay END,
         display_order = COALESCE($11, display_order),
         is_archived = COALESCE($12, is_archived),
         archived_at = CASE
           WHEN $13::boolean AND $12 = TRUE THEN NOW()
           WHEN $13::boolean AND $12 = FALSE THEN NULL
           ELSE archived_at
         END,
         updated_at = NOW(),
         version = tracking_columns.version + 1
     WHERE id = $14 AND user_id = $15
     RETURNING id, category, name, color, display_order, reminder_time, notification_enabled,
               notification_level, sound_uri, sound_name, play_in_silent,
               vibration_enabled, ringing_duration_sec, snooze_minutes,
               wallpaper_type, wallpaper_value, wallpaper_brightness, wallpaper_blur, wallpaper_overlay,
               is_default, is_archived`,
    [
      input.name?.trim() ?? null,
      input.color ?? null,
      hasReminderField,
      input.reminderTime ?? null,
      input.notificationEnabled ?? null,
      input.notificationLevel ?? null,
      hasSoundUriField,
      input.soundUri ?? null,
      hasSoundNameField,
      input.soundName ?? null,
      input.displayOrder ?? null,
      input.isArchived ?? null,
      hasArchivedField,
      columnId,
      userId,
      hasPlayInSilentField,
      input.playInSilent ?? null,
      hasVibrationField,
      input.vibrationEnabled ?? null,
      hasRingDurationField,
      input.ringingDurationSec ?? null,
      hasSnoozeField,
      input.snoozeMinutes ?? null,
      hasWpTypeField,
      input.wallpaperType ?? null,
      hasWpValueField,
      input.wallpaperValue ?? null,
      hasWpBrightField,
      input.wallpaperBrightness ?? null,
      hasWpBlurField,
      input.wallpaperBlur ?? null,
      hasWpOverlayField,
      input.wallpaperOverlay ?? null,
    ],
  );

  const c = updated.rows[0];
  return {
    id: c.id,
    category: c.category,
    name: c.name,
    color: c.color,
    displayOrder: c.display_order,
    reminderTime: c.reminder_time,
    notificationEnabled: c.notification_enabled,
    notificationLevel: c.notification_level || 'normal',
    soundUri: c.sound_uri ?? null,
    soundName: c.sound_name ?? null,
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
  };
}

export async function reorderColumns(
  userId: string,
  category: CategoryType,
  columnIds: string[],
): Promise<void> {
  await withTransaction(async (client) => {
    for (let i = 0; i < columnIds.length; i++) {
      await client.query(
        `UPDATE tracking_columns
         SET display_order = $1, updated_at = NOW()
         WHERE id = $2 AND user_id = $3 AND category = $4`,
        [i, columnIds[i], userId, category],
      );
    }
  });
}

export async function deleteColumn(userId: string, columnId: string): Promise<void> {
  const res = await query(
    'DELETE FROM tracking_columns WHERE id = $1 AND user_id = $2 RETURNING id',
    [columnId, userId],
  );
  if (res.rowCount === 0) {
    throw new AppError('Column not found.', 404, 'COLUMN_NOT_FOUND');
  }
}
