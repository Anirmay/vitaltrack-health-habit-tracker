import React from 'react';
import {
  Check,
  X,
  MoreVertical,
  Plus,
  Bell,
  Ban,
} from 'lucide-react';
import type { CategoryType, MonthData, TrackingColumn } from '../../types';
import {
  formatDisplayDate,
  formatTimeString,
  getWeekdayShort,
  isRowStrikethroughEligible,
} from '../../utils/date';
import {
  getNextTaskCellState,
  getTaskCellState,
  taskStateToFlags,
} from '../../utils/taskState';
import { Button } from '../ui/Button';

interface MonthlyTableProps {
  data: MonthData;
  category: CategoryType;
  showStrikethrough: boolean;
  dateFormat: string;
  timeFormat: '12h' | '24h';
  onToggleTask: (columnId: string, dateStr: string, completed: boolean, dismissed?: boolean) => void;
  onToggleNoExercise: (dateStr: string, noExercise: boolean) => void;
  onOpenColumnSettings: (column: TrackingColumn) => void;
  onOpenAddColumn?: () => void;
  onOpenDayDetail: (dateStr: string) => void;
}

export function MonthlyTable({
  data,
  category,
  showStrikethrough,
  dateFormat,
  timeFormat,
  onToggleTask,
  onToggleNoExercise,
  onOpenColumnSettings,
  onOpenAddColumn,
  onOpenDayDetail,
}: MonthlyTableProps) {
  const { dates, columns, records, dismissedRecords, dayStatuses, localToday, currentYearMonth, settings } = data;
  const startDate = settings.startDate;
  const isFutureMonth = data.yearMonth > currentYearMonth;

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0d111a] shadow-sm overflow-hidden">
      {isFutureMonth && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-600 dark:text-amber-300 font-medium">
          Future month preview — marking tasks in future months is disabled.
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#111724]">
              <th className="sticky left-0 z-20 min-w-[146px] sm:min-w-[172px] bg-slate-50 dark:bg-[#111724] px-4 py-3.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-r border-slate-200/70 dark:border-slate-800/80 shadow-[2px_0_8px_-4px_rgba(0,0,0,0.2)]">
                Date
              </th>

              {columns.map((col) => (
                <th
                  key={col.id}
                  className="min-w-[138px] px-3 py-3 text-xs font-semibold text-slate-700 dark:text-slate-200 border-r border-slate-200/40 dark:border-slate-800/50 last:border-r-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: col.color }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                          {col.name}
                        </div>
                        {col.isArchived ? (
                          <span className="text-[10px] text-slate-400">Archived</span>
                        ) : col.notificationEnabled && col.reminderTime ? (
                          <div className="flex items-center gap-1 text-[10px] font-normal text-violet-600 dark:text-violet-400">
                            <Bell className="h-2.5 w-2.5" />
                            <span>{formatTimeString(col.reminderTime, timeFormat)}</span>
                            {col.notificationLevel === 'hard' && (
                              <span className="rounded bg-rose-500/15 px-1 text-[9px] font-bold uppercase text-rose-500">
                                Hard
                              </span>
                            )}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {!col.isArchived && (
                      <button
                        type="button"
                        onClick={() => onOpenColumnSettings(col)}
                        className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors shrink-0"
                        aria-label={`Settings for ${col.name}`}
                        title="Column settings"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </th>
              ))}

              {category === 'exercise' && (
                <th className="min-w-[130px] px-3 py-3.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 text-center">
                  No Exercise
                </th>
              )}

              {category === 'protein' && onOpenAddColumn && (
                <th className="min-w-[140px] px-3 py-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenAddColumn}
                    className="w-full border-dashed border-violet-500/40 text-violet-600 dark:text-violet-300 hover:bg-violet-500/10"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Column</span>
                  </Button>
                </th>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
            {dates.map((dateStr) => {
              const rowRecords = records[dateStr] || {};
              const rowDismissed = dismissedRecords?.[dateStr] || {};
              const noExercise = Boolean(dayStatuses[dateStr]?.noExercise);
              const isBeforeStart = Boolean(startDate && dateStr < startDate);
              const isDisabled = !startDate || isBeforeStart || isFutureMonth;
              const isToday = dateStr === localToday;
              const isPast = dateStr < localToday;

              const completedCount = columns.filter((c) => rowRecords[c.id]).length;
              const eligibleForStrike = isRowStrikethroughEligible({
                dateStr,
                localToday,
                startDate,
                completedCount,
              });
              const struck = showStrikethrough && eligibleForStrike;

              const rowBg = isToday
                ? 'bg-violet-500/[0.07] dark:bg-violet-500/[0.09]'
                : isDisabled
                  ? 'bg-slate-100/50 dark:bg-[#090c13]/70'
                  : 'bg-white dark:bg-[#0d111a] hover:bg-slate-50/80 dark:hover:bg-slate-900/40';

              const stickyBg = isToday
                ? 'bg-[#f4f1fe] dark:bg-[#131426]'
                : isDisabled
                  ? 'bg-slate-100 dark:bg-[#090c13]'
                  : 'bg-white dark:bg-[#0d111a]';

              return (
                <tr
                  key={dateStr}
                  className={`relative transition-colors ${rowBg} ${
                    struck ? 'opacity-60' : ''
                  } ${isDisabled ? 'opacity-45' : ''}`}
                >
                  <td
                    onClick={() => !isDisabled && onOpenDayDetail(dateStr)}
                    className={`sticky left-0 z-10 px-4 py-3 border-r border-slate-200/70 dark:border-slate-800/80 shadow-[2px_0_8px_-4px_rgba(0,0,0,0.2)] ${stickyBg} ${
                      !isDisabled ? 'cursor-pointer' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`text-xs sm:text-sm font-medium whitespace-nowrap ${
                            struck
                              ? 'line-through decoration-slate-500 dark:decoration-slate-400 text-slate-500 dark:text-slate-400'
                              : isToday
                                ? 'text-violet-700 dark:text-violet-300 font-semibold'
                                : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {formatDisplayDate(dateStr, dateFormat)}
                        </div>
                        <div
                          className={`text-[11px] text-slate-400 dark:text-slate-500 ${
                            struck ? 'line-through' : ''
                          }`}
                        >
                          {getWeekdayShort(dateStr)}
                          {isToday && (
                            <span className="ml-1.5 inline-flex items-center rounded-full bg-violet-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-violet-600 dark:text-violet-300 no-underline">
                              Today
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  {columns.map((col) => {
                    const checked = Boolean(rowRecords[col.id]);
                    const isDismissed = !checked && Boolean(rowDismissed[col.id]);
                    const cellDisabled = isDisabled || col.isArchived;
                    const cellState = getTaskCellState(checked, isDismissed);
                    const nextFlags = taskStateToFlags(getNextTaskCellState(category, cellState));

                    // Determine visual state for uncompleted cells
                    let showMissedCross = false;
                    if (!checked && !isDisabled) {
                      if (isDismissed) {
                        showMissedCross = true;
                      } else if (
                        category === 'exercise' &&
                        (noExercise || (isPast && completedCount === 0))
                      ) {
                        showMissedCross = true;
                      }
                    }

                    return (
                      <td
                        key={col.id}
                        className="px-3 py-2.5 text-center border-r border-slate-200/40 dark:border-slate-800/50 last:border-r-0"
                      >
                        <div className="flex items-center justify-center">
                          <button
                            type="button"
                            disabled={cellDisabled}
                            onClick={() =>
                              onToggleTask(col.id, dateStr, nextFlags.completed, nextFlags.dismissed)
                            }
                            aria-label={`${col.name} on ${dateStr}: ${
                              checked
                                ? 'Completed'
                                : isDismissed
                                  ? 'Not completed'
                                  : showMissedCross
                                    ? 'Missed'
                                    : 'Pending'
                            }`}
                            className={`h-9 w-9 rounded-xl flex items-center justify-center border transition-all duration-150 ${
                              checked
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-500 hover:bg-emerald-500/25 shadow-sm'
                                : showMissedCross
                                  ? 'bg-rose-500/10 border-rose-500/35 text-rose-500 hover:bg-rose-500/20'
                                  : 'bg-slate-50 dark:bg-[#121826] border-slate-300/80 dark:border-slate-700/80 text-transparent hover:border-violet-500/60'
                            } ${
                              cellDisabled
                                ? 'cursor-not-allowed opacity-50'
                                : 'cursor-pointer active:scale-90'
                            } ${struck ? 'line-through' : ''}`}
                          >
                            {checked ? (
                              <Check className="h-5 w-5 stroke-[2.6]" />
                            ) : showMissedCross ? (
                              <X className="h-4 w-4 stroke-[2.4]" />
                            ) : (
                              <span className="h-2 w-2 rounded-sm" />
                            )}
                          </button>
                        </div>
                      </td>
                    );
                  })}

                  {category === 'exercise' && (
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        disabled={isDisabled}
                        onClick={() => onToggleNoExercise(dateStr, !noExercise)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border transition-all ${
                          noExercise
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                            : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-rose-500/40 hover:text-rose-500'
                        } ${isDisabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{noExercise ? 'No Exercise' : 'Rest'}</span>
                      </button>
                    </td>
                  )}

                  {category === 'protein' && onOpenAddColumn && (
                    <td className="px-3 py-2.5 text-center text-xs text-slate-400">
                      {struck ? (
                        <span className="line-through text-slate-500">Done</span>
                      ) : null}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
