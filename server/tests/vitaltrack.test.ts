import { describe, it, expect } from 'vitest';
import {
  addDaysToDateStr,
  formatMonthRange,
  getDaysInMonth,
  getLocalDateParts,
  normalizeTimezone,
} from '../utils/date.js';
import { isValidDateStr } from '../services/trackingService.js';
import { isRowStrikethroughEligible } from '../../src/utils/date.js';
import { makeNotificationId } from '../../src/utils/localReminders.js';
import { isNewerVersion } from '../../src/utils/appVersion.js';
import { isDateDueForReminder, computeReminderStatusForToday } from '../../src/pages/RemindersPage.js';
import { encryptBackupSnapshot, decryptBackupEnvelope } from '../../src/utils/backup.js';
import {
  saveLocalAuthSession,
  toggleRecordLocal,
  upsertReminderLocal,
  upsertColumnLocal,
  updateCategorySettingsLocal,
  getLocalMonthData,
  getLocalDashboardData,
  listRemindersLocal,
} from '../../src/utils/localDb.js';
import {
  getTaskCellState,
  getNextTaskCellState,
  taskStateToFlags,
} from '../../src/utils/taskState.js';
import { DEFAULT_EXTENDED_PREFS } from '../../src/types/index.js';

describe('Date, Leap Year & Timezone Utilities', () => {
  it('handles 28, 29 (leap year), 30, and 31 day months accurately', () => {
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getDaysInMonth(2024, 2)).toBe(29); // Leap year
    expect(getDaysInMonth(2028, 2)).toBe(29); // Leap year
    expect(getDaysInMonth(2026, 4)).toBe(30);
    expect(getDaysInMonth(2026, 12)).toBe(31);
  });

  it('generates exact YYYY-MM-DD ranges for a month', () => {
    const feb2024 = formatMonthRange(2024, 2);
    expect(feb2024.daysInMonth).toBe(29);
    expect(feb2024.startDate).toBe('2024-02-01');
    expect(feb2024.endDate).toBe('2024-02-29');
    expect(feb2024.dates).toHaveLength(29);
  });

  it('validates real calendar dates and rejects impossible ones', () => {
    expect(isValidDateStr('2024-02-29')).toBe(true);
    expect(isValidDateStr('2026-02-29')).toBe(false);
    expect(isValidDateStr('2026-04-31')).toBe(false);
    expect(isValidDateStr('2026-12-02')).toBe(true);
  });

  it('computes local date/time correctly in user timezone', () => {
    // 2026-12-02T19:00:00Z is already 2026-12-03 00:30 in Asia/Kolkata (+05:30)
    const utcInstant = new Date('2026-12-02T19:00:00.000Z');
    const utcParts = getLocalDateParts('UTC', utcInstant);
    const istParts = getLocalDateParts('Asia/Kolkata', utcInstant);

    expect(utcParts.dateStr).toBe('2026-12-02');
    expect(utcParts.hhmm).toBe('19:00');
    expect(istParts.dateStr).toBe('2026-12-03');
    expect(istParts.hhmm).toBe('00:30');
    expect(normalizeTimezone('Invalid/Zone')).toBe('UTC');
  });

  it('adds days reliably across month and year boundaries', () => {
    expect(addDaysToDateStr('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateStr('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysToDateStr('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('Automatic Midnight Strikethrough Rules', () => {
  const startDate = '2026-12-01';
  const localToday = '2026-12-05';

  it('never applies strikethrough on the current date even when all tasks are done', () => {
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-12-05',
        localToday,
        startDate,
        completedCount: 3,
      }),
    ).toBe(false);
  });

  it('never applies strikethrough on future dates', () => {
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-12-06',
        localToday,
        startDate,
        completedCount: 1,
      }),
    ).toBe(false);
  });

  it('never applies strikethrough on past dates with zero completed tasks', () => {
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-12-04',
        localToday,
        startDate,
        completedCount: 0,
      }),
    ).toBe(false);
  });

  it('applies strikethrough on past dates when at least 1 task is completed (even if others are incomplete)', () => {
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-12-04',
        localToday,
        startDate,
        completedCount: 1,
      }),
    ).toBe(true);
  });

  it('never applies strikethrough before the selected start date', () => {
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-11-30',
        localToday,
        startDate,
        completedCount: 2,
      }),
    ).toBe(false);
  });
});

describe('Android Local Notification ID Deterministic Mapping', () => {
  it('generates positive distinct 32-bit integer IDs across days and columns', () => {
    const colA = '279a556b-9f1a-47a2-87dc-988101c154a2';
    const colB = '93f4d8e1-2d1b-444c-99b0-231076a520ab';
    const ids = new Set<number>();

    for (let d = 0; d < 14; d++) {
      const idA = makeNotificationId(colA, d);
      const idB = makeNotificationId(colB, d);
      expect(idA).toBeGreaterThan(0);
      expect(idA).toBeLessThan(2_147_483_647);
      expect(idB).toBeGreaterThan(0);
      expect(idB).toBeLessThan(2_147_483_647);
      expect(makeNotificationId(colA, d)).toBe(idA); // Deterministic
      ids.add(idA);
      ids.add(idB);
    }
    expect(ids.size).toBe(28);
  });
});

describe('Android App Semver Update Checker', () => {
  it('detects newer GitHub Release versions accurately', () => {
    expect(isNewerVersion('1.1.1', '1.1.0')).toBe(true);
    expect(isNewerVersion('v1.2.0', '1.1.0')).toBe(true);
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.1.0')).toBe(false);
  });
});

describe('Reminders Repeat Recurrence & Offline Status Engine', () => {
  const baseRem = {
    id: 'r1',
    title: 'Take Vitamins',
    description: null,
    startDate: '2026-01-15',
    reminderTime: '09:00',
    notificationLevel: 'normal' as const,
    repeatType: 'daily' as const,
    repeatWeekdays: null,
    repeatIntervalDays: null,
    repeatUntilDate: null,
    soundUri: null,
    soundName: null,
    vibrationEnabled: true,
    wallpaperType: null,
    wallpaperValue: null,
    enabled: true,
    updatedAt: '2026-01-15T00:00:00Z',
  };

  it('evaluates once, weekdays, monthly, yearly, custom interval, and repeatUntilDate accurately', () => {
    expect(isDateDueForReminder({ ...baseRem, repeatType: 'once' }, '2026-01-15')).toBe(true);
    expect(isDateDueForReminder({ ...baseRem, repeatType: 'once' }, '2026-01-16')).toBe(false);

    // 2026-01-15 is Thursday (day 4), 2026-01-16 is Friday (day 5)
    expect(
      isDateDueForReminder({ ...baseRem, repeatType: 'weekdays', repeatWeekdays: [1, 5] }, '2026-01-16'),
    ).toBe(true);
    expect(
      isDateDueForReminder({ ...baseRem, repeatType: 'weekdays', repeatWeekdays: [1, 5] }, '2026-01-15'),
    ).toBe(false);

    // Monthly clamped to Feb 28 for Jan 31 start (non-leap) and Feb 29 (leap year)
    expect(
      isDateDueForReminder({ ...baseRem, startDate: '2026-01-31', repeatType: 'monthly' }, '2026-02-28'),
    ).toBe(true);
    expect(
      isDateDueForReminder({ ...baseRem, startDate: '2024-01-31', repeatType: 'monthly' }, '2024-02-29'),
    ).toBe(true);

    // Yearly clamped Feb 29 -> Feb 28 on non-leap year, Feb 29 on leap year
    expect(
      isDateDueForReminder({ ...baseRem, startDate: '2024-02-29', repeatType: 'yearly' }, '2026-02-28'),
    ).toBe(true);
    expect(
      isDateDueForReminder({ ...baseRem, startDate: '2024-02-29', repeatType: 'yearly' }, '2028-02-29'),
    ).toBe(true);

    // Custom interval
    expect(
      isDateDueForReminder({ ...baseRem, repeatType: 'custom', repeatIntervalDays: 3 }, '2026-01-18'),
    ).toBe(true);
    expect(
      isDateDueForReminder({ ...baseRem, repeatType: 'custom', repeatIntervalDays: 3 }, '2026-01-17'),
    ).toBe(false);

    // Select Dates from Calendar ('dates')
    const calDatesRem = {
      ...baseRem,
      repeatType: 'dates' as const,
      repeatDates: ['2027-01-01', '2027-01-05', '2027-01-09'],
    };
    expect(isDateDueForReminder(calDatesRem, '2027-01-01')).toBe(true);
    expect(isDateDueForReminder(calDatesRem, '2027-01-05')).toBe(true);
    expect(isDateDueForReminder(calDatesRem, '2027-01-02')).toBe(false);
    expect(
      computeReminderStatusForToday(calDatesRem, '2026-12-03', '10:00', []),
    ).toBe('upcoming');

    // Repeat until stop
    expect(
      isDateDueForReminder({ ...baseRem, repeatUntilDate: '2026-01-20' }, '2026-01-21'),
    ).toBe(false);
  });

  it('marks overdue occurrence as missed until completed or dismissed', () => {
    expect(computeReminderStatusForToday(baseRem, '2026-01-16', '10:00', [])).toBe('missed');
    expect(
      computeReminderStatusForToday(baseRem, '2026-01-16', '10:00', [
        {
          id: 'o1',
          sourceType: 'reminder',
          sourceId: 'r1',
          category: null,
          scheduledDate: '2026-01-16',
          scheduledTime: '09:00',
          status: 'dismissed',
          snoozeUntil: null,
          actionAt: '2026-01-16T09:05:00Z',
          updatedAt: '2026-01-16T09:05:00Z',
        },
      ]),
    ).toBe('dismissed');
  });
});

describe('Offline Backup Encryption & Per-User Local SQLite Fallback', () => {
  it('encrypts and decrypts snapshots with AES-256-GCM cleanly and rejects wrong passwords', async () => {
    const snap = {
      extendedPreferences: { ...DEFAULT_EXTENDED_PREFS },
      categories: [],
      columns: [],
      records: [],
      dayStatuses: [],
      reminders: [],
      occurrences: [],
    };
    const env = await encryptBackupSnapshot(snap, 'MySecretPass!99');
    expect(env.encrypted).toBe(true);
    const decrypted = await decryptBackupEnvelope(env, 'MySecretPass!99');
    expect(decrypted.extendedPreferences.defaultSnoozeMinutes).toBe(15);
    await expect(decryptBackupEnvelope(env, 'WrongPass')).rejects.toThrow();
  });

  it('isolates offline records & dismissed state strictly per userId', async () => {
    await saveLocalAuthSession({
      id: 'user-1',
      fullName: 'User One',
      email: 'u1@example.com',
      avatarColor: '#8b5cf6',
      hasPassword: true,
      timezone: 'UTC',
      timeFormat: '12h',
      dateFormat: 'DD MMM YYYY',
      theme: 'dark',
      defaultView: 'table',
      notificationsEnabled: true,
      showStrikethrough: true,
    });
    await toggleRecordLocal('user-1', 'meal', 'col-1', '2026-12-03', false, true, true);
    await upsertReminderLocal('user-1', {
      id: 'rem-u1',
      title: 'Medicine',
      description: null,
      startDate: '2026-12-03',
      reminderTime: '20:00',
      notificationLevel: 'hard',
      repeatType: 'daily',
      repeatWeekdays: null,
      repeatIntervalDays: null,
      repeatUntilDate: null,
      soundUri: null,
      soundName: null,
      vibrationEnabled: true,
      wallpaperType: null,
      wallpaperValue: null,
      enabled: true,
      updatedAt: '2026-12-03T00:00:00Z',
    });

    const md1 = await getLocalMonthData('user-1', 'meal', 2026, 12, 'UTC');
    expect(md1.dismissedRecords?.['2026-12-03']?.['col-1']).toBe(true);
    expect(md1.records['2026-12-03']?.['col-1']).toBe(false);
    expect(await listRemindersLocal('user-1')).toHaveLength(1);
    expect(await listRemindersLocal('user-2')).toHaveLength(0);
  });
});

describe('Three-State Checkbox Logic (Meal & Protein vs Exercise)', () => {
  it('cycles indefinitely Empty -> Completed -> Not completed -> Empty for meal & protein, and 2-state for exercise', () => {
    for (const cat of ['meal', 'protein'] as const) {
      let state = getTaskCellState(false, false);
      expect(state).toBe('pending');

      state = getNextTaskCellState(cat, state);
      expect(state).toBe('completed');
      expect(taskStateToFlags(state)).toEqual({ completed: true, dismissed: false });

      state = getNextTaskCellState(cat, state);
      expect(state).toBe('not_completed');
      expect(taskStateToFlags(state)).toEqual({ completed: false, dismissed: true });

      state = getNextTaskCellState(cat, state);
      expect(state).toBe('pending');
      expect(taskStateToFlags(state)).toEqual({ completed: false, dismissed: false });

      state = getNextTaskCellState(cat, state);
      expect(state).toBe('completed');
    }

    let ex = getTaskCellState(false, false);
    ex = getNextTaskCellState('exercise', ex);
    expect(ex).toBe('completed');
    ex = getNextTaskCellState('exercise', ex);
    expect(ex).toBe('pending');
    expect(taskStateToFlags(ex)).toEqual({ completed: false, dismissed: false });
  });

  it('persists all three states separately, excludes red crosses from dashboard completion & strikethrough, and counts only green ticks', async () => {
    const uid = 'user-3state';
    await saveLocalAuthSession({
      id: uid,
      fullName: 'Three State User',
      email: '3state@example.com',
      avatarColor: '#8b5cf6',
      hasPassword: true,
      timezone: 'UTC',
      timeFormat: '12h',
      dateFormat: 'DD MMM YYYY',
      theme: 'dark',
      defaultView: 'table',
      notificationsEnabled: true,
      showStrikethrough: true,
    });
    const today = getLocalDateParts('UTC').dateStr;
    await updateCategorySettingsLocal(uid, 'meal', { startDate: '2026-01-01' }, true);
    await updateCategorySettingsLocal(uid, 'protein', { startDate: '2026-01-01' }, true);
    await upsertColumnLocal(
      uid,
      {
        id: 'col-m1',
        category: 'meal',
        name: 'Noon Meal',
        color: '#22c55e',
        displayOrder: 0,
        reminderTime: null,
        notificationEnabled: false,
        notificationLevel: 'normal',
        isDefault: true,
        isArchived: false,
      },
      true,
    );
    await upsertColumnLocal(
      uid,
      {
        id: 'col-p1',
        category: 'protein',
        name: 'Soya Bean',
        color: '#3b82f6',
        displayOrder: 0,
        reminderTime: null,
        notificationEnabled: false,
        notificationLevel: 'normal',
        isDefault: true,
        isArchived: false,
      },
      true,
    );

    // Meal on today: set Not completed (red cross), Protein on today: set Completed (green tick)
    await toggleRecordLocal(uid, 'meal', 'col-m1', today, false, true, true);
    await toggleRecordLocal(uid, 'protein', 'col-p1', today, true, false, true);

    const dash = await getLocalDashboardData(uid, 'UTC');
    expect(dash.categories.meal.todayCompleted).toBe(0);
    expect(dash.categories.meal.todayPct).toBe(0);
    expect(dash.categories.meal.activeColumns[0]?.dismissedToday).toBe(true);
    expect(dash.categories.meal.activeColumns[0]?.completedToday).toBe(false);

    expect(dash.categories.protein.todayCompleted).toBe(1);
    expect(dash.categories.protein.todayPct).toBe(100);
    expect(dash.categories.protein.activeColumns[0]?.completedToday).toBe(true);
    expect(dash.categories.protein.activeColumns[0]?.dismissedToday).toBe(false);

    // Past date with only red cross (0 green ticks) must NOT trigger strikethrough
    await toggleRecordLocal(uid, 'meal', 'col-m1', '2026-01-02', false, true, true);
    const mdJan = await getLocalMonthData(uid, 'meal', 2026, 1, 'UTC');
    expect(mdJan.records['2026-01-02']?.['col-m1']).toBe(false);
    expect(mdJan.dismissedRecords?.['2026-01-02']?.['col-m1']).toBe(true);
    expect(
      isRowStrikethroughEligible({
        dateStr: '2026-01-02',
        localToday: '2026-01-05',
        startDate: '2026-01-01',
        completedCount: mdJan.records['2026-01-02']?.['col-m1'] ? 1 : 0,
      }),
    ).toBe(false);
  });
});
