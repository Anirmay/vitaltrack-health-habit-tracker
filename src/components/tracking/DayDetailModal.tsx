import React from 'react';
import { Check, Ban, X } from 'lucide-react';
import type { CategoryType, TrackingColumn } from '../../types';
import { formatDisplayDate, getWeekdayShort, isRowStrikethroughEligible } from '../../utils/date';
import {
  getNextTaskCellState,
  getTaskCellState,
  taskStateToFlags,
} from '../../utils/taskState';
import { Modal } from '../ui/Modal';

interface DayDetailModalProps {
  open: boolean;
  dateStr: string | null;
  category: CategoryType;
  columns: TrackingColumn[];
  dayRecords: Record<string, boolean>;
  dayDismissed?: Record<string, boolean>;
  noExercise: boolean;
  localToday: string;
  startDate: string | null;
  showStrikethrough: boolean;
  dateFormat: string;
  isWritable: boolean;
  onClose: () => void;
  onToggleTask: (columnId: string, dateStr: string, completed: boolean, dismissed?: boolean) => void;
  onToggleNoExercise: (dateStr: string, noExercise: boolean) => void;
}

export function DayDetailModal({
  open,
  dateStr,
  category,
  columns,
  dayRecords,
  dayDismissed = {},
  noExercise,
  localToday,
  startDate,
  showStrikethrough,
  dateFormat,
  isWritable,
  onClose,
  onToggleTask,
  onToggleNoExercise,
}: DayDetailModalProps) {
  if (!dateStr) return null;

  const activeColumns = columns.filter(
    (c) => !c.isArchived || dayRecords[c.id] !== undefined || dayDismissed[c.id] !== undefined,
  );
  const completedCount = activeColumns.filter((c) => dayRecords[c.id]).length;
  const struck =
    showStrikethrough &&
    isRowStrikethroughEligible({
      dateStr,
      localToday,
      startDate,
      completedCount,
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${getWeekdayShort(dateStr)}, ${formatDisplayDate(dateStr, dateFormat)}`}
      subtitle={
        !isWritable
          ? 'This date is locked (before start date or in a future month).'
          : struck
            ? `${completedCount} completed • Past day struck through`
            : dateStr === localToday
              ? 'Today — Check off your tasks'
              : `${completedCount} of ${activeColumns.length} completed`
      }
    >
      <div className="space-y-3">
        {activeColumns.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">
            No columns added yet. Add a column to start tracking tasks on this date.
          </p>
        ) : (
          <div className="space-y-2">
            {activeColumns.map((col) => {
              const checked = Boolean(dayRecords[col.id]);
              const isDismissed = !checked && Boolean(dayDismissed[col.id]);
              const disabled = !isWritable || col.isArchived;
              const nextFlags = taskStateToFlags(
                getNextTaskCellState(category, getTaskCellState(checked, isDismissed)),
              );
              return (
                <button
                  key={col.id}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    onToggleTask(col.id, dateStr, nextFlags.completed, nextFlags.dismissed)
                  }
                  className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all ${
                    checked
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : isDismissed
                        ? 'border-rose-500/35 bg-rose-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#121826] hover:border-slate-300 dark:hover:border-slate-700'
                  } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: col.color }}
                    />
                    <span
                      className={`text-sm font-medium truncate ${
                        struck
                          ? 'line-through text-slate-500 dark:text-slate-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {col.name}
                      {col.isArchived && ' (Archived)'}
                    </span>
                    {isDismissed && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-500">
                        Not completed
                      </span>
                    )}
                  </div>
                  <div
                    className={`h-6 w-6 rounded-lg flex items-center justify-center border transition-colors ${
                      checked
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : isDismissed
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0d111a]'
                    }`}
                  >
                    {checked ? (
                      <Check className="h-4 w-4 stroke-[3]" />
                    ) : isDismissed ? (
                      <X className="h-3.5 w-3.5 stroke-[3]" />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {category === 'exercise' && isWritable && (
          <button
            type="button"
            onClick={() => onToggleNoExercise(dateStr, !noExercise)}
            className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all ${
              noExercise
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/60 text-slate-600 dark:text-slate-300'
            }`}
          >
            <div className="flex items-center gap-2.5 text-sm font-medium">
              <Ban className="h-4 w-4" />
              <span>Mark as No Exercise</span>
            </div>
            <span className="text-xs font-semibold">
              {noExercise ? 'Marked (✗)' : 'Off'}
            </span>
          </button>
        )}
      </div>
    </Modal>
  );
}
