import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame,
  Trophy,
  UtensilsCrossed,
  Egg,
  Dumbbell,
  ArrowRight,
  Check,
  X,
  Bell,
  CalendarCheck2,
  Ban,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type { CategoryType, DashboardData } from '../types';
import { useAuth } from '../context/AuthContext';
import { useClock } from '../context/ClockContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../utils/api';
import { getLocalDashboardData, toggleRecordLocal, setNoExerciseLocal } from '../utils/localDb';
import { loadOfflineReadCache, saveOfflineReadCache } from '../utils/offlineQueue';
import {
  getNextTaskCellState,
  getTaskCellState,
  taskStateToFlags,
} from '../utils/taskState';
import { formatTimeString } from '../utils/date';
import { Card } from '../components/ui/Card';
import { ProgressRing } from '../components/ui/ProgressRing';
import { Skeleton } from '../components/ui/Skeleton';
import { Button } from '../components/ui/Button';

const CATEGORY_META: Record<
  CategoryType,
  {
    label: string;
    path: string;
    ringColor: string;
    badgeBg: string;
    icon: React.ReactNode;
  }
> = {
  meal: {
    label: 'Meal Check',
    path: '/meal',
    ringColor: 'text-emerald-500',
    badgeBg: 'bg-emerald-500/15 text-emerald-500',
    icon: <UtensilsCrossed className="h-4 w-4" />,
  },
  protein: {
    label: 'Daily Protein',
    path: '/protein',
    ringColor: 'text-blue-500',
    badgeBg: 'bg-blue-500/15 text-blue-500',
    icon: <Egg className="h-4 w-4" />,
  },
  exercise: {
    label: 'Daily Exercise',
    path: '/exercise',
    ringColor: 'text-violet-500',
    badgeBg: 'bg-violet-500/15 text-violet-500',
    icon: <Dumbbell className="h-4 w-4" />,
  },
};

export function DashboardPage() {
  const { user } = useAuth();
  const { clock, dayRolloverCount } = useClock();
  const { showToast } = useToast();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    let localDash: DashboardData | null = null;
    if (user) {
      localDash = await getLocalDashboardData(user.id, user.timezone);
      if (
        localDash.categories.meal.startDate ||
        localDash.categories.protein.startDate ||
        localDash.categories.exercise.startDate
      ) {
        setData(localDash);
        setLoading(false);
      } else {
        const cached = loadOfflineReadCache<DashboardData>(user.id, 'dashboard');
        if (cached && !data) setData(cached);
      }
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      if (localDash) {
        for (const cat of ['meal', 'protein', 'exercise'] as const) {
          const localCols = localDash.categories[cat]?.activeColumns || [];
          res.categories[cat].activeColumns = res.categories[cat].activeColumns.map((col) => {
            if (typeof col.dismissedToday === 'boolean') return col;
            const localCol = localCols.find((lc) => lc.id === col.id);
            return {
              ...col,
              dismissedToday: !col.completedToday ? Boolean(localCol?.dismissedToday) : false,
            };
          });
        }
      }
      setData(res);
      if (user) saveOfflineReadCache(user.id, 'dashboard', res);
    } catch {
      // Local SQLite / offline cache already loaded cleanly
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, dayRolloverCount]);

  useEffect(() => {
    const onSynced = () => loadDashboard();
    window.addEventListener('vitaltrack:synced', onSynced);
    return () => window.removeEventListener('vitaltrack:synced', onSynced);
  }, [loadDashboard]);

  const handleQuickToggle = async (
    category: CategoryType,
    columnId: string,
    currentCompleted: boolean,
    currentDismissed = false,
  ) => {
    if (!data) return;
    const { completed: nextCompleted, dismissed: nextDismissed } = taskStateToFlags(
      getNextTaskCellState(category, getTaskCellState(currentCompleted, currentDismissed)),
    );
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await toggleRecordLocal(
        user.id,
        category,
        columnId,
        data.localToday,
        nextCompleted,
        nextDismissed,
        isOffline,
      );
      const localDash = await getLocalDashboardData(user.id, user.timezone);
      if (
        localDash.categories.meal.startDate ||
        localDash.categories.protein.startDate ||
        localDash.categories.exercise.startDate
      ) {
        setData(localDash);
      }
    }
    if (isOffline) {
      showToast('Saved offline — will sync automatically.', 'info');
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: {
            columnId,
            recordDate: data.localToday,
            completed: nextCompleted,
            dismissed: nextDismissed,
          },
        }),
      );
      await loadDashboard();
      return;
    }
    try {
      await apiRequest<{ ok: boolean }>(
        `/api/tracking/${category}/record`,
        {
          method: 'PUT',
          body: JSON.stringify({
            columnId,
            recordDate: data.localToday,
            completed: nextCompleted,
            dismissed: nextDismissed,
          }),
        },
      );
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: {
            columnId,
            recordDate: data.localToday,
            completed: nextCompleted,
            dismissed: nextDismissed,
          },
        }),
      );
      await loadDashboard();
    } catch {
      if (user) {
        await toggleRecordLocal(
          user.id,
          category,
          columnId,
          data.localToday,
          nextCompleted,
          nextDismissed,
          true,
        );
      }
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: {
            columnId,
            recordDate: data.localToday,
            completed: nextCompleted,
            dismissed: nextDismissed,
          },
        }),
      );
      showToast('Saved offline — will sync automatically.', 'info');
      await loadDashboard();
    }
  };

  const handleQuickNoExercise = async () => {
    if (!data) return;
    const next = !data.categories.exercise.noExerciseToday;
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await setNoExerciseLocal(user.id, data.localToday, next, isOffline);
    }
    if (isOffline) {
      showToast('Saved offline — will sync automatically.', 'info');
      await loadDashboard();
      return;
    }
    try {
      await apiRequest('/api/tracking/exercise/day-status', {
        method: 'PUT',
        body: JSON.stringify({
          recordDate: data.localToday,
          noExercise: next,
        }),
      });
      await loadDashboard();
    } catch {
      if (user) {
        await setNoExerciseLocal(user.id, data.localToday, next, true);
      }
      showToast('Saved offline — will sync automatically.', 'info');
      await loadDashboard();
    }
  };

  const hour = Number(clock.hhmm.split(':')[0]);
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = user?.fullName.split(' ')[0] || 'there';

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-28 w-full" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero / Welcome Banner */}
      <Card className="p-5 sm:p-6 bg-gradient-to-br from-violet-600/10 via-white to-indigo-600/10 dark:from-violet-600/15 dark:via-[#0d111a] dark:to-indigo-600/15 border-violet-500/20">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
              {clock.formattedDate} • {clock.formattedTime}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {greeting}, {firstName}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {data && data.overallTodayTotal > 0
                ? `You've completed ${data.overallTodayCompleted} of ${data.overallTodayTotal} active habits today.`
                : 'Pick a category below to set your start date and begin tracking.'}
            </p>
          </div>

          {data && (
            <div className="flex flex-wrap items-center gap-4 sm:gap-6">
              <div className="flex items-center gap-3">
                <ProgressRing
                  percentage={data.overallTodayPct}
                  size={74}
                  strokeWidth={7}
                  colorClass="text-violet-500"
                />
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Today</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {data.overallTodayCompleted}/{data.overallTodayTotal} tasks
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 px-3.5 py-2 flex items-center gap-2">
                  <Flame className="h-5 w-5 text-amber-500" />
                  <div>
                    <div className="text-base font-bold leading-none text-slate-900 dark:text-white">
                      {data.currentStreak}d
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Current Streak
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2 flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-emerald-500" />
                  <div>
                    <div className="text-base font-bold leading-none text-slate-900 dark:text-white">
                      {data.longestStreak}d
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Longest
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Three Category Cards with Quick Completion & Monthly Stats */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {(['meal', 'protein', 'exercise'] as const).map((cat) => {
            const summary = data.categories[cat];
            const meta = CATEGORY_META[cat];
            const notStarted = !summary.startDate || data.localToday < summary.startDate;

            return (
              <Card key={cat} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`h-9 w-9 rounded-xl flex items-center justify-center ${meta.badgeBg}`}>
                        {meta.icon}
                      </div>
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                          {meta.label}
                        </h2>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {summary.startDate
                            ? `Started ${summary.startDate}`
                            : 'Not started yet'}
                        </div>
                      </div>
                    </div>

                    <ProgressRing
                      percentage={summary.todayPct}
                      size={52}
                      strokeWidth={5}
                      colorClass={meta.ringColor}
                    />
                  </div>

                  {/* Quick Task Completion Buttons */}
                  {notStarted ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center space-y-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Select your start date to activate {meta.label}.
                      </p>
                      <Link to={meta.path}>
                        <Button size="sm" variant="outline" className="mt-1">
                          <span>Set Up {meta.label}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </div>
                  ) : summary.activeColumns.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center space-y-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No columns configured yet.
                      </p>
                      <Link to={meta.path}>
                        <Button size="sm" variant="outline">
                          <span>Add Columns</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {summary.activeColumns.map((col) => {
                        const isCompleted = col.completedToday;
                        const isNotCompleted =
                          !col.completedToday &&
                          Boolean(col.dismissedToday) &&
                          (cat === 'meal' || cat === 'protein');
                        return (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() =>
                              handleQuickToggle(
                                cat,
                                col.id,
                                col.completedToday,
                                Boolean(col.dismissedToday),
                              )
                            }
                            aria-label={`${col.name}: ${
                              isCompleted ? 'Completed' : isNotCompleted ? 'Not completed' : 'Pending'
                            }`}
                            className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium border transition-all ${
                              isCompleted
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : isNotCompleted
                                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] text-slate-700 dark:text-slate-200 hover:border-violet-500/40'
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: col.color }}
                              />
                              <span className="truncate">{col.name}</span>
                            </span>
                            <span
                              className={`h-5 w-5 rounded-md flex items-center justify-center border ${
                                isCompleted
                                  ? 'bg-emerald-500 border-emerald-500 text-white'
                                  : isNotCompleted
                                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                                    : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {isCompleted ? (
                                <Check className="h-3.5 w-3.5 stroke-[3]" />
                              ) : isNotCompleted ? (
                                <X className="h-3.5 w-3.5 stroke-[3]" />
                              ) : null}
                            </span>
                          </button>
                        );
                      })}

                      {cat === 'exercise' && (
                        <button
                          type="button"
                          onClick={handleQuickNoExercise}
                          className={`w-full flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium border transition-all ${
                            summary.noExerciseToday
                              ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                              : 'border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-rose-500/30'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Ban className="h-3.5 w-3.5" />
                            <span>No Exercise Today</span>
                          </span>
                          <span className="text-[11px]">
                            {summary.noExerciseToday ? 'Marked' : 'Mark'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Monthly breakdown (full vs partial vs missed) + link */}
                <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800/80 space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-lg bg-emerald-500/10 py-1.5 px-1">
                      <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {summary.monthlyStats.fullyCompletedDays}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Full Days
                      </div>
                    </div>
                    <div className="rounded-lg bg-amber-500/10 py-1.5 px-1">
                      <div className="text-xs font-bold text-amber-600 dark:text-amber-400">
                        {summary.monthlyStats.partiallyCompletedDays}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Partial
                      </div>
                    </div>
                    <div className="rounded-lg bg-rose-500/10 py-1.5 px-1">
                      <div className="text-xs font-bold text-rose-600 dark:text-rose-400">
                        {summary.monthlyStats.missedDays}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Missed
                      </div>
                    </div>
                  </div>

                  <Link
                    to={meta.path}
                    className="flex items-center justify-between text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline pt-0.5"
                  >
                    <span>Open {meta.label}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Charts + Upcoming Reminders */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="p-5 lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CalendarCheck2 className="h-4 w-4 text-violet-500" />
                  <span>14-Day Completion Trend</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daily overall completion percentage calculated from your saved records
                </p>
              </div>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overallGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0d111a',
                      borderColor: '#1e293b',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="overall"
                    name="Overall %"
                    stroke="#8b5cf6"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#overallGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Bell className="h-4 w-4 text-violet-500" />
                <span>Upcoming Reminders</span>
              </h2>
              <Link
                to="/settings"
                className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
              >
                Manage
              </Link>
            </div>

            {data.upcomingReminders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-6 text-center space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No remaining reminders scheduled for today.
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Set reminder times on any column via its three-dot menu or Settings.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {data.upcomingReminders.map((rem) => (
                  <Link
                    key={rem.columnId}
                    to={CATEGORY_META[rem.category].path}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] px-3.5 py-2.5 hover:border-violet-500/40 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: rem.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {rem.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                          {rem.category}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold text-violet-600 dark:text-violet-400 shrink-0">
                      {formatTimeString(rem.reminderTime, user?.timeFormat || '12h')}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
