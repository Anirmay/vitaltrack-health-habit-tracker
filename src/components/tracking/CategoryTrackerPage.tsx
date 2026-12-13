import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Table2,
  Strikethrough,
  Plus,
  Sparkles,
} from 'lucide-react';
import type {
  CategoryType,
  MonthData,
  NotificationLevel,
  TrackingColumn,
  ViewMode,
} from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useClock } from '../../context/ClockContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../utils/api';
import {
  applySnapshotToLocal,
  getLocalMonthData,
  setNoExerciseLocal,
  toggleRecordLocal,
  updateCategorySettingsLocal,
  upsertColumnLocal,
} from '../../utils/localDb';
import { loadOfflineReadCache, saveOfflineReadCache } from '../../utils/offlineQueue';
import { formatMonthTitle } from '../../utils/date';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { StartDatePrompt } from './StartDatePrompt';
import { MonthlyTable } from './MonthlyTable';
import { CalendarView } from './CalendarView';
import { ColumnSettingsModal } from './ColumnSettingsModal';
import { AddColumnModal } from './AddColumnModal';
import { DayDetailModal } from './DayDetailModal';

interface CategoryTrackerPageProps {
  category: CategoryType;
  title: string;
  subtitle: string;
  accentIcon: React.ReactNode;
}

export function CategoryTrackerPage({
  category,
  title,
  subtitle,
  accentIcon,
}: CategoryTrackerPageProps) {
  const { user } = useAuth();
  const { clock, dayRolloverCount } = useClock();
  const { showToast } = useToast();

  const [year, setYear] = useState(clock.year);
  const [month, setMonth] = useState(clock.month);
  const [data, setData] = useState<MonthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>(user?.defaultView || 'table');
  const [editingCol, setEditingCol] = useState<TrackingColumn | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);

  const userId = user?.id;
  const userTz = user?.timezone || 'UTC';

  const fetchMonth = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    const cacheKey = `month_${category}_${year}_${month}`;
    if (userId) {
      const localMd = await getLocalMonthData(userId, category, year, month, userTz);
      if (seq !== fetchSeqRef.current) return;
      if (localMd.columns.length > 0 || localMd.settings.startDate) {
        setData(localMd);
        if (localMd.settings.defaultView) setViewMode(localMd.settings.defaultView);
        setLoading(false);
      } else {
        const cached = loadOfflineReadCache<MonthData>(userId, cacheKey);
        if (cached && !data) {
          setData(cached);
          if (cached.settings.defaultView) setViewMode(cached.settings.defaultView);
        }
      }
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<MonthData>(
        `/api/tracking/${category}/month?year=${year}&month=${month}`,
      );
      if (seq !== fetchSeqRef.current) return;
      setData(res);
      if (user) {
        saveOfflineReadCache(user.id, cacheKey, res);
        // Hydrate local SQLite from server month payload if local has no pending edits for these columns
        const recs = Object.entries(res.records).flatMap(([recordDate, colMap]) =>
          Object.entries(colMap).map(([columnId, completed]) => ({
            id: `${columnId}:${recordDate}`,
            category,
            columnId,
            recordDate,
            completed: Boolean(completed),
            dismissed: Boolean(res.dismissedRecords?.[recordDate]?.[columnId]),
            completedAt: null,
            updatedAt: new Date().toISOString(),
            version: 1,
          })),
        );
        const dayStatuses = Object.entries(res.dayStatuses).map(([recordDate, st]) => ({
          category,
          recordDate,
          noExercise: st.noExercise,
          updatedAt: new Date().toISOString(),
        }));
        void applySnapshotToLocal(
          user.id,
          {
            user,
            extendedPreferences: undefined as never,
            categories: [{ category, ...res.settings }],
            columns: res.columns,
            records: recs,
            dayStatuses,
            reminders: [],
            occurrences: [],
          },
          'merge',
        );
      }
      if (res.settings.defaultView) {
        setViewMode(res.settings.defaultView);
      }
    } catch {
      // Offline fallback already loaded from SQLite / cache
    } finally {
      setLoading(false);
    }
  }, [category, year, month, userId, userTz]);

  useEffect(() => {
    setLoading(true);
    fetchMonth();
  }, [fetchMonth, dayRolloverCount]);

  useEffect(() => {
    const onSynced = () => fetchMonth();
    window.addEventListener('vitaltrack:synced', onSynced);
    return () => window.removeEventListener('vitaltrack:synced', onSynced);
  }, [fetchMonth]);

  const goPrevMonth = () => {
    if (month === 1) {
      setYear((y) => y - 1);
      setMonth(12);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (month === 12) {
      setYear((y) => y + 1);
      setMonth(1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goCurrentMonth = () => {
    setYear(clock.year);
    setMonth(clock.month);
  };

  const handleSelectStartDate = async (startDate: string) => {
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await updateCategorySettingsLocal(user.id, category, { startDate }, isOffline);
    }
    if (!isOffline) {
      try {
        await apiRequest(`/api/tracking/${category}/settings`, {
          method: 'PATCH',
          body: JSON.stringify({ startDate }),
        });
      } catch {
        if (user) await updateCategorySettingsLocal(user.id, category, { startDate }, true);
      }
    }
    const [sy, sm] = startDate.split('-').map(Number);
    setYear(sy);
    setMonth(sm);
    showToast('Tracking start date saved!', 'success');
    await fetchMonth();
  };

  const handleToggleStrikethrough = async () => {
    if (!data) return;
    const next = !data.settings.showStrikethrough;
    setData((prev) =>
      prev ? { ...prev, settings: { ...prev.settings, showStrikethrough: next } } : prev,
    );
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await updateCategorySettingsLocal(user.id, category, { showStrikethrough: next }, isOffline);
    }
    if (isOffline) return;
    try {
      await apiRequest(`/api/tracking/${category}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ showStrikethrough: next }),
      });
    } catch (err) {
      showToast((err as Error).message, 'error');
      fetchMonth();
    }
  };

  const handleSwitchView = async () => {
    const next: ViewMode = viewMode === 'table' ? 'calendar' : 'table';
    setViewMode(next);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await updateCategorySettingsLocal(user.id, category, { defaultView: next }, isOffline);
    }
    if (isOffline) return;
    try {
      await apiRequest(`/api/tracking/${category}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ defaultView: next }),
      });
    } catch {
      // Non-blocking UI preference
    }
  };

  const handleToggleTask = async (
    columnId: string,
    dateStr: string,
    completed: boolean,
    dismissed = false,
  ) => {
    if (!data) return;
    const dismissedFlag = completed ? false : Boolean(dismissed);
    fetchSeqRef.current += 1;
    setData((prev) => {
      if (!prev) return prev;
      const nextRecords = { ...prev.records };
      nextRecords[dateStr] = { ...(nextRecords[dateStr] || {}), [columnId]: completed };
      const nextDismissed = { ...(prev.dismissedRecords || {}) };
      nextDismissed[dateStr] = {
        ...(nextDismissed[dateStr] || {}),
        [columnId]: dismissedFlag,
      };
      const nextStatuses = { ...prev.dayStatuses };
      if (category === 'exercise' && completed) {
        nextStatuses[dateStr] = { noExercise: false };
      }
      return {
        ...prev,
        records: nextRecords,
        dismissedRecords: nextDismissed,
        dayStatuses: nextStatuses,
      };
    });

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await toggleRecordLocal(user.id, category, columnId, dateStr, completed, dismissedFlag, isOffline);
    }

    if (isOffline) {
      showToast('Saved offline — will sync automatically.', 'info');
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: { columnId, recordDate: dateStr, completed, dismissed: dismissedFlag },
        }),
      );
      return;
    }

    try {
      await apiRequest<{ ok: boolean }>(
        `/api/tracking/${category}/record`,
        {
          method: 'PUT',
          body: JSON.stringify({
            columnId,
            recordDate: dateStr,
            completed,
            dismissed: dismissedFlag,
          }),
        },
      );
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: { columnId, recordDate: dateStr, completed, dismissed: dismissedFlag },
        }),
      );
    } catch {
      if (user) {
        await toggleRecordLocal(user.id, category, columnId, dateStr, completed, dismissedFlag, true);
      }
      window.dispatchEvent(
        new CustomEvent('vitaltrack:reminders-dirty', {
          detail: { columnId, recordDate: dateStr, completed, dismissed: dismissedFlag },
        }),
      );
      showToast('Saved offline — will sync automatically.', 'info');
    }
  };

  const handleToggleNoExercise = async (dateStr: string, noExercise: boolean) => {
    if (!data) return;
    fetchSeqRef.current += 1;
    setData((prev) => {
      if (!prev) return prev;
      const nextRecords = { ...prev.records };
      if (noExercise && nextRecords[dateStr]) {
        const cleared: Record<string, boolean> = {};
        for (const k of Object.keys(nextRecords[dateStr])) cleared[k] = false;
        nextRecords[dateStr] = cleared;
      }
      return {
        ...prev,
        records: nextRecords,
        dayStatuses: { ...prev.dayStatuses, [dateStr]: { noExercise } },
      };
    });

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user) {
      await setNoExerciseLocal(user.id, dateStr, noExercise, isOffline);
    }

    if (isOffline) {
      showToast('Saved offline — will sync automatically.', 'info');
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
      return;
    }

    try {
      await apiRequest<{ ok: boolean }>(
        '/api/tracking/exercise/day-status',
        {
          method: 'PUT',
          body: JSON.stringify({ recordDate: dateStr, noExercise }),
        },
      );
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
    } catch {
      if (user) {
        await setNoExerciseLocal(user.id, dateStr, noExercise, true);
      }
      showToast('Saved offline — will sync automatically.', 'info');
    }
  };

  const handleCreateColumn = async (input: {
    name: string;
    color: string;
    reminderTime: string | null;
    notificationEnabled: boolean;
    notificationLevel: NotificationLevel;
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
  }) => {
    const res = await apiRequest<{ column: TrackingColumn }>(
      `/api/tracking/${category}/columns`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    if (user && res.column) {
      await upsertColumnLocal(user.id, res.column, false);
    }
    showToast(`Added "${input.name}"`, 'success');
    await fetchMonth();
    window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
  };

  const handleSaveColumn = async (
    columnId: string,
    updates: {
      name: string;
      color: string;
      reminderTime: string | null;
      notificationEnabled: boolean;
      notificationLevel: NotificationLevel;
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
    },
  ) => {
    const existingCol = data?.columns.find((c) => c.id === columnId);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (user && existingCol) {
      await upsertColumnLocal(user.id, { ...existingCol, ...updates }, isOffline);
    }
    if (!isOffline) {
      try {
        await apiRequest(`/api/tracking/columns/${columnId}`, {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
      } catch {
        if (user && existingCol) {
          await upsertColumnLocal(user.id, { ...existingCol, ...updates }, true);
        }
      }
    }
    showToast('Column settings updated', 'success');
    await fetchMonth();
    window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
  };

  const handleMoveColumn = async (columnId: string, direction: 'left' | 'right') => {
    if (!data) return;
    const activeCols = data.columns.filter((c) => !c.isArchived);
    const idx = activeCols.findIndex((c) => c.id === columnId);
    if (idx === -1) return;
    const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= activeCols.length) return;

    const reordered = [...activeCols];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    await apiRequest(`/api/tracking/${category}/columns/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ columnIds: reordered.map((c) => c.id) }),
    });
    await fetchMonth();
  };

  const handleArchiveColumn = async (columnId: string) => {
    await apiRequest(`/api/tracking/columns/${columnId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: true }),
    });
    showToast('Column archived (historical data preserved)', 'success');
    await fetchMonth();
  };

  const handleDeleteColumn = async (columnId: string) => {
    await apiRequest(`/api/tracking/columns/${columnId}`, { method: 'DELETE' });
    showToast('Column deleted', 'success');
    await fetchMonth();
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (data && !data.settings.startDate) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          {accentIcon}
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {title}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          </div>
        </div>
        <StartDatePrompt category={category} onSelectStartDate={handleSelectStartDate} />
      </div>
    );
  }

  const activeCols = data?.columns.filter((c) => !c.isArchived) || [];
  const editingIdx = editingCol
    ? activeCols.findIndex((c) => c.id === editingCol.id)
    : -1;
  const showStrikethrough = data?.settings.showStrikethrough ?? true;
  const currentMonthStr = `${year}-${String(month).padStart(2, '0')}`;

  return (
    <div className="space-y-5">
      {/* Header + Top-Right Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {accentIcon}
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {title}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {category === 'protein' && (
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAddModal(true)}
            >
              <Plus className="h-4 w-4" />
              <span>Add Column</span>
            </Button>
          )}

          <Button
            type="button"
            variant={showStrikethrough ? 'secondary' : 'outline'}
            size="sm"
            onClick={handleToggleStrikethrough}
            title={showStrikethrough ? 'Hide Strikethrough' : 'Show Strikethrough'}
          >
            <Strikethrough className="h-4 w-4" />
            <span>{showStrikethrough ? 'Hide Strikethrough' : 'Show Strikethrough'}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSwitchView}
            title={`Switch to ${viewMode === 'table' ? 'Calendar' : 'Table'} View`}
          >
            {viewMode === 'table' ? (
              <>
                <CalendarDays className="h-4 w-4 text-violet-500" />
                <span>Calendar View</span>
              </>
            ) : (
              <>
                <Table2 className="h-4 w-4 text-violet-500" />
                <span>Table View</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Month Navigation */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0d111a] px-3 sm:px-4 py-2.5 shadow-sm">
        <button
          type="button"
          onClick={goPrevMonth}
          className="h-9 w-9 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
          aria-label="Previous month"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2.5">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            {formatMonthTitle(year, month)}
          </h2>
          {currentMonthStr !== clock.yearMonth && (
            <button
              type="button"
              onClick={goCurrentMonth}
              className="rounded-full bg-violet-500/15 hover:bg-violet-500/25 px-2.5 py-0.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300 transition-colors"
            >
              Today
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={goNextMonth}
          className="h-9 w-9 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
          aria-label="Next month"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Empty Protein State Helper */}
      {category === 'protein' && data && data.columns.length === 0 && (
        <div className="rounded-2xl border border-dashed border-violet-500/40 bg-violet-500/[0.04] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <div className="h-10 w-10 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Add your first protein or food column
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Examples: Soya Bean, Egg, Milk, Chicken, Paneer, Lentils — no grams required!
              </div>
            </div>
          </div>
          <Button onClick={() => setShowAddModal(true)} size="sm">
            <Plus className="h-4 w-4" />
            <span>Add Column (+)</span>
          </Button>
        </div>
      )}

      {/* Main View */}
      {data && viewMode === 'table' && (
        <MonthlyTable
          data={data}
          category={category}
          showStrikethrough={showStrikethrough}
          dateFormat={user?.dateFormat || 'DD MMM YYYY'}
          timeFormat={user?.timeFormat || '12h'}
          onToggleTask={handleToggleTask}
          onToggleNoExercise={handleToggleNoExercise}
          onOpenColumnSettings={(col) => setEditingCol(col)}
          onOpenAddColumn={category === 'protein' ? () => setShowAddModal(true) : undefined}
          onOpenDayDetail={(dateStr) => setSelectedDay(dateStr)}
        />
      )}

      {data && viewMode === 'calendar' && (
        <CalendarView
          data={data}
          category={category}
          showStrikethrough={showStrikethrough}
          onSelectDate={(dateStr) => setSelectedDay(dateStr)}
        />
      )}

      {/* Column Settings Modal */}
      <ColumnSettingsModal
        open={Boolean(editingCol)}
        column={editingCol}
        columnIndex={editingIdx}
        totalColumns={activeCols.length}
        canArchiveOrDelete={category === 'protein'}
        onClose={() => setEditingCol(null)}
        onSave={handleSaveColumn}
        onMove={handleMoveColumn}
        onArchive={handleArchiveColumn}
        onDelete={handleDeleteColumn}
      />

      {/* Add Protein Column Modal */}
      {category === 'protein' && (
        <AddColumnModal
          open={showAddModal}
          onClose={() => setShowAddModal(false)}
          onCreate={handleCreateColumn}
        />
      )}

      {/* Day Detail Modal / Bottom Sheet */}
      {data && (
        <DayDetailModal
          open={Boolean(selectedDay)}
          dateStr={selectedDay}
          category={category}
          columns={data.columns}
          dayRecords={selectedDay ? data.records[selectedDay] || {} : {}}
          dayDismissed={selectedDay ? data.dismissedRecords?.[selectedDay] || {} : {}}
          noExercise={selectedDay ? Boolean(data.dayStatuses[selectedDay]?.noExercise) : false}
          localToday={data.localToday}
          startDate={data.settings.startDate}
          showStrikethrough={showStrikethrough}
          dateFormat={user?.dateFormat || 'DD MMM YYYY'}
          isWritable={Boolean(
            selectedDay &&
              data.settings.startDate &&
              selectedDay >= data.settings.startDate &&
              data.yearMonth <= data.currentYearMonth,
          )}
          onClose={() => setSelectedDay(null)}
          onToggleTask={handleToggleTask}
          onToggleNoExercise={handleToggleNoExercise}
        />
      )}
    </div>
  );
}
