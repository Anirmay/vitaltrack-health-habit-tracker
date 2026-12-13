import { query } from '../db/pool.js';
import { addDaysToDateStr, formatMonthRange, getLocalDateParts } from '../utils/date.js';
import type { CategoryType } from './trackingService.js';

export interface DashboardCategorySummary {
  category: CategoryType;
  startDate: string | null;
  activeColumns: {
    id: string;
    name: string;
    color: string;
    completedToday: boolean;
    dismissedToday: boolean;
    reminderTime: string | null;
    notificationEnabled: boolean;
  }[];
  todayCompleted: number;
  todayTotal: number;
  todayPct: number;
  noExerciseToday: boolean;
  monthlyStats: {
    trackedDays: number;
    fullyCompletedDays: number;
    partiallyCompletedDays: number;
    missedDays: number;
  };
}

export interface DashboardDTO {
  localToday: string;
  currentYearMonth: string;
  currentHHMM: string;
  overallTodayCompleted: number;
  overallTodayTotal: number;
  overallTodayPct: number;
  currentStreak: number;
  longestStreak: number;
  categories: Record<CategoryType, DashboardCategorySummary>;
  upcomingReminders: {
    columnId: string;
    category: CategoryType;
    name: string;
    color: string;
    reminderTime: string;
  }[];
  chartData: {
    date: string;
    label: string;
    meal: number;
    protein: number;
    exercise: number;
    overall: number;
  }[];
}

export async function getDashboardData(
  userId: string,
  timezone: string,
): Promise<DashboardDTO> {
  const local = getLocalDateParts(timezone);
  const localToday = local.dateStr;
  const currentYearMonth = local.yearMonth;
  const currentHHMM = local.hhmm;

  const catRes = await query<{
    category: CategoryType;
    start_date: string | null;
  }>(
    'SELECT category, start_date FROM category_settings WHERE user_id = $1',
    [userId],
  );

  const startDates: Record<CategoryType, string | null> = {
    meal: null,
    protein: null,
    exercise: null,
  };
  for (const r of catRes.rows) {
    startDates[r.category] = r.start_date;
  }

  const colRes = await query<{
    id: string;
    category: CategoryType;
    name: string;
    color: string;
    display_order: number;
    reminder_time: string | null;
    notification_enabled: boolean;
  }>(
    `SELECT id, category, name, color, display_order, reminder_time, notification_enabled
     FROM tracking_columns
     WHERE user_id = $1 AND is_archived = FALSE
     ORDER BY category, display_order ASC, created_at ASC`,
    [userId],
  );

  const colsByCat: Record<CategoryType, typeof colRes.rows> = {
    meal: [],
    protein: [],
    exercise: [],
  };
  for (const col of colRes.rows) {
    colsByCat[col.category].push(col);
  }

  // Fetch all completed records up to localToday (plus any in current month) for accurate streaks & monthly stats
  const { startDate: monthStart, endDate: monthEnd } = formatMonthRange(local.year, local.month);
  const fourteenDaysAgo = addDaysToDateStr(localToday, -13);

  const recRes = await query<{
    category: CategoryType;
    column_id: string;
    record_date: string;
    completed: boolean;
    dismissed: boolean;
  }>(
    `SELECT dr.category, dr.column_id, dr.record_date, dr.completed, COALESCE(dr.dismissed, FALSE) AS dismissed
     FROM daily_records dr
     JOIN tracking_columns tc ON tc.id = dr.column_id
     WHERE dr.user_id = $1
       AND (dr.completed = TRUE OR (dr.dismissed = TRUE AND dr.record_date = $2::date))
       AND tc.is_archived = FALSE
       AND dr.record_date <= GREATEST($2::date, $3::date)`,
    [userId, localToday, monthEnd],
  );

  const statusRes = await query<{
    record_date: string;
    no_exercise: boolean;
  }>(
    `SELECT record_date, no_exercise
     FROM daily_day_statuses
     WHERE user_id = $1 AND category = 'exercise' AND record_date = $2::date`,
    [userId, localToday],
  );
  const noExerciseToday = statusRes.rows[0]?.no_exercise ?? false;

  // Map: category -> date -> Set<columnId>
  const completedMap: Record<CategoryType, Record<string, Set<string>>> = {
    meal: {},
    protein: {},
    exercise: {},
  };
  const dismissedTodayMap: Record<CategoryType, Set<string>> = {
    meal: new Set<string>(),
    protein: new Set<string>(),
    exercise: new Set<string>(),
  };
  const anyCompletedDates = new Set<string>();

  for (const r of recRes.rows) {
    if (r.completed) {
      if (!completedMap[r.category][r.record_date]) {
        completedMap[r.category][r.record_date] = new Set<string>();
      }
      completedMap[r.category][r.record_date].add(r.column_id);

      const catStart = startDates[r.category];
      if (catStart && r.record_date >= catStart && r.record_date <= localToday) {
        anyCompletedDates.add(r.record_date);
      }
    } else if (r.dismissed && r.record_date === localToday) {
      dismissedTodayMap[r.category].add(r.column_id);
    }
  }

  const categories = {} as Record<CategoryType, DashboardCategorySummary>;
  let overallTodayCompleted = 0;
  let overallTodayTotal = 0;

  for (const category of ['meal', 'protein', 'exercise'] as const) {
    const startDate = startDates[category];
    const cols = colsByCat[category];
    const todaySet = completedMap[category][localToday] || new Set<string>();
    const isStartedToday = Boolean(startDate && localToday >= startDate);

    const todayCompleted = isStartedToday ? cols.filter((c) => todaySet.has(c.id)).length : 0;
    const todayTotal = isStartedToday ? cols.length : 0;
    const todayPct = todayTotal > 0 ? Math.round((todayCompleted / todayTotal) * 100) : 0;

    if (isStartedToday) {
      overallTodayCompleted += todayCompleted;
      overallTodayTotal += todayTotal;
    }

    // Monthly stats up to min(monthEnd, localToday)
    let trackedDays = 0;
    let fullyCompletedDays = 0;
    let partiallyCompletedDays = 0;
    let missedDays = 0;

    if (startDate && startDate <= localToday) {
      const effectiveEnd = monthEnd < localToday ? monthEnd : localToday;
      const effectiveStart = startDate > monthStart ? startDate : monthStart;

      if (effectiveStart <= effectiveEnd && cols.length > 0) {
        let cursor = effectiveStart;
        while (cursor <= effectiveEnd) {
          trackedDays++;
          const count = completedMap[category][cursor]?.size || 0;
          if (count >= cols.length) {
            fullyCompletedDays++;
          } else if (count > 0) {
            partiallyCompletedDays++;
          } else {
            missedDays++;
          }
          cursor = addDaysToDateStr(cursor, 1);
        }
      }
    }

    categories[category] = {
      category,
      startDate,
      activeColumns: cols.map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        completedToday: todaySet.has(c.id),
        dismissedToday: !todaySet.has(c.id) && dismissedTodayMap[category].has(c.id),
        reminderTime: c.reminder_time,
        notificationEnabled: c.notification_enabled,
      })),
      todayCompleted,
      todayTotal,
      todayPct,
      noExerciseToday: category === 'exercise' ? noExerciseToday : false,
      monthlyStats: {
        trackedDays,
        fullyCompletedDays,
        partiallyCompletedDays,
        missedDays,
      },
    };
  }

  // Calculate streaks across active categories
  const activeStartDates = Object.values(startDates).filter((d): d is string => Boolean(d && d <= localToday));
  let currentStreak = 0;
  let longestStreak = 0;

  if (activeStartDates.length > 0) {
    const earliestStart = activeStartDates.sort()[0];
    // Longest streak scan
    let running = 0;
    let cursor = earliestStart;
    while (cursor <= localToday) {
      if (anyCompletedDates.has(cursor)) {
        running++;
        if (running > longestStreak) longestStreak = running;
      } else {
        running = 0;
      }
      cursor = addDaysToDateStr(cursor, 1);
    }

    // Current streak: start from today if completed, otherwise check yesterday backwards
    let checkDate = anyCompletedDates.has(localToday)
      ? localToday
      : addDaysToDateStr(localToday, -1);

    while (checkDate >= earliestStart && anyCompletedDates.has(checkDate)) {
      currentStreak++;
      checkDate = addDaysToDateStr(checkDate, -1);
    }
  }

  // Upcoming reminders for today (uncompleted tasks with reminderTime >= currentHHMM)
  const upcomingReminders = colRes.rows
    .filter((c) => {
      const catStart = startDates[c.category];
      if (!catStart || localToday < catStart) return false;
      if (!c.notification_enabled || !c.reminder_time) return false;
      const doneToday = completedMap[c.category][localToday]?.has(c.id) ?? false;
      if (doneToday) return false;
      return c.reminder_time >= currentHHMM;
    })
    .sort((a, b) => (a.reminder_time || '').localeCompare(b.reminder_time || ''))
    .map((c) => ({
      columnId: c.id,
      category: c.category,
      name: c.name,
      color: c.color,
      reminderTime: c.reminder_time!,
    }));

  // 14-day chart data
  const chartData: DashboardDTO['chartData'] = [];
  for (let i = 0; i < 14; i++) {
    const d = addDaysToDateStr(fourteenDaysAgo, i);
    const [yy, mm, dd] = d.split('-').map(Number);
    const labelDate = new Date(Date.UTC(yy, mm - 1, dd));
    const label = labelDate.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });

    const pctFor = (cat: CategoryType) => {
      const catStart = startDates[cat];
      const total = colsByCat[cat].length;
      if (!catStart || d < catStart || total === 0) return 0;
      const done = completedMap[cat][d]?.size || 0;
      return Math.round((done / total) * 100);
    };

    const meal = pctFor('meal');
    const protein = pctFor('protein');
    const exercise = pctFor('exercise');

    let dayCompleted = 0;
    let dayTotal = 0;
    for (const cat of ['meal', 'protein', 'exercise'] as const) {
      const catStart = startDates[cat];
      if (catStart && d >= catStart && colsByCat[cat].length > 0) {
        dayTotal += colsByCat[cat].length;
        dayCompleted += completedMap[cat][d]?.size || 0;
      }
    }

    chartData.push({
      date: d,
      label,
      meal,
      protein,
      exercise,
      overall: dayTotal > 0 ? Math.round((dayCompleted / dayTotal) * 100) : 0,
    });
  }

  return {
    localToday,
    currentYearMonth,
    currentHHMM,
    overallTodayCompleted,
    overallTodayTotal,
    overallTodayPct:
      overallTodayTotal > 0
        ? Math.round((overallTodayCompleted / overallTodayTotal) * 100)
        : 0,
    currentStreak,
    longestStreak,
    categories,
    upcomingReminders,
    chartData,
  };
}
