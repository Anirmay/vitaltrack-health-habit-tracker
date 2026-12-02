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
