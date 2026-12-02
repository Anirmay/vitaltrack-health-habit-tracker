export interface ClockSnapshot {
  dateStr: string; // YYYY-MM-DD
  yearMonth: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  day: number;
  hhmm: string; // HH:MM
  formattedDate: string; // e.g., Wednesday, 2 December 2026
  formattedTime: string; // e.g., 10:35:42 PM
}

export function getClockSnapshot(
  timezone: string,
  timeFormat: '12h' | '24h',
  now: Date = new Date(),
): ClockSnapshot {
  let safeTz = timezone || 'UTC';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: safeTz });
  } catch {
    safeTz = 'UTC';
  }

  const partsFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const partsMap: Record<string, string> = {};
  for (const part of partsFmt.formatToParts(now)) {
    if (part.type !== 'literal') partsMap[part.type] = part.value;
  }

  const year = Number(partsMap.year);
  const month = Number(partsMap.month);
  const day = Number(partsMap.day);
  const hour = Number(partsMap.hour) % 24;
  const minute = Number(partsMap.minute);

  const monthStr = String(month).padStart(2, '0');
  const dayStr = String(day).padStart(2, '0');
  const hourStr = String(hour).padStart(2, '0');
  const minStr = String(minute).padStart(2, '0');

  const formattedDate = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  const formattedTime = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: timeFormat === '12h',
  }).format(now);

  return {
    dateStr: `${year}-${monthStr}-${dayStr}`,
    yearMonth: `${year}-${monthStr}`,
    year,
    month,
    day,
    hhmm: `${hourStr}:${minStr}`,
    formattedDate,
    formattedTime,
  };
}

export function formatDisplayDate(
  dateStr: string,
  pattern: string = 'DD MMM YYYY',
): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (pattern === 'YYYY-MM-DD') return dateStr;
  if (pattern === 'MM/DD/YYYY') {
    return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
  }
  const dayPadded = String(d).padStart(2, '0');
  const monShort = dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${dayPadded} ${monShort} ${y}`;
}

export function formatMonthTitle(year: number, month: number): string {
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return dt.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTimeString(
  hhmm: string | null | undefined,
  timeFormat: '12h' | '24h',
): string {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (timeFormat === '24h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getWeekdayShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

export function isRowStrikethroughEligible(params: {
  dateStr: string;
  localToday: string;
  startDate: string | null;
  completedCount: number;
}): boolean {
  const { dateStr, localToday, startDate, completedCount } = params;
  if (!startDate || dateStr < startDate) return false;
  if (dateStr >= localToday) return false; // Never today or future
  return completedCount >= 1;
}
