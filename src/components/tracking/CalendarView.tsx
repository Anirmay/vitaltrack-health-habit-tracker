import React from 'react';
import { X } from 'lucide-react';
import type { CategoryType, MonthData } from '../../types';
import { isRowStrikethroughEligible } from '../../utils/date';

interface CalendarViewProps {
  data: MonthData;
  category: CategoryType;
  showStrikethrough: boolean;
  onSelectDate: (dateStr: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarView({
  data,
  category,
  showStrikethrough,
  onSelectDate,
}: CalendarViewProps) {
  const { year, month, dates, columns, records, dismissedRecords, dayStatuses, localToday, currentYearMonth, settings } =
    data;
  const startDate = settings.startDate;
  const isFutureMonth = data.yearMonth > currentYearMonth;

  // 0 = Sunday .. 6 = Saturday
  const firstDayWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const leadingBlanks = Array.from({ length: firstDayWeekday });

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0d111a] shadow-sm overflow-hidden">
      {isFutureMonth && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-600 dark:text-amber-300 font-medium">
          Future month preview — editing future months is locked.
        </div>
      )}

      {/* Weekday headers */}
      <div className="grid grid-cols-7 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#111724]">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="py-2.5 text-center text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
          >
            {day}
          </div>
        ))}
      </div>

      {/* 7-column calendar cells */}
      <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-200/60 dark:divide-slate-800/70">
        {leadingBlanks.map((_, idx) => (
          <div
            key={`blank-${idx}`}
            className="min-h-[82px] sm:min-h-[110px] bg-slate-50/50 dark:bg-[#090c13]/60"
          />
        ))}

        {dates.map((dateStr) => {
          const dayNum = Number(dateStr.slice(-2));
          const rowRecords = records[dateStr] || {};
          const rowDismissed = dismissedRecords?.[dateStr] || {};
          const noExercise = Boolean(dayStatuses[dateStr]?.noExercise);
          const isBeforeStart = Boolean(startDate && dateStr < startDate);
          const isDisabled = !startDate || isBeforeStart || isFutureMonth;
          const isToday = dateStr === localToday;
          const isPast = dateStr < localToday;

          const completedCols = columns.filter((c) => rowRecords[c.id]);
          const dismissedCols = columns.filter((c) => !rowRecords[c.id] && rowDismissed[c.id]);
          const eligibleForStrike = isRowStrikethroughEligible({
            dateStr,
            localToday,
            startDate,
            completedCount: completedCols.length,
          });
          const struck = showStrikethrough && eligibleForStrike;

          const showNoExerciseBadge =
            category === 'exercise' &&
            !isDisabled &&
            (noExercise || (isPast && completedCols.length === 0));

          const maxVisible = 2;
          const visibleCols = completedCols.slice(0, maxVisible);
          const extraCount = completedCols.length - visibleCols.length;

          return (
            <button
              key={dateStr}
              type="button"
              disabled={isDisabled}
              onClick={() => onSelectDate(dateStr)}
              className={`group min-h-[84px] sm:min-h-[112px] p-1.5 sm:p-2 text-left flex flex-col justify-start transition-colors ${
                isDisabled
                  ? 'bg-slate-100/50 dark:bg-[#090c13]/70 opacity-45 cursor-not-allowed'
                  : isToday
                    ? 'bg-violet-500/[0.08] dark:bg-violet-500/[0.11] hover:bg-violet-500/[0.13]'
                    : 'bg-white dark:bg-[#0d111a] hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer'
              } ${struck ? 'opacity-65' : ''}`}
            >
              <div className="flex items-center justify-between w-full mb-1">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                    isToday
                      ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/40'
                      : struck
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-800 dark:text-slate-200 group-hover:text-violet-500'
                  }`}
                >
                  {dayNum}
                </span>
              </div>

              <div className="w-full space-y-1 overflow-hidden">
                {visibleCols.map((col) => (
                  <div
                    key={col.id}
                    className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] sm:text-[11px] font-medium bg-slate-100/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 ${
                      struck ? 'line-through text-slate-400 dark:text-slate-400' : ''
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: col.color }}
                    />
                    <span className="truncate">{col.name}</span>
                  </div>
                ))}

                {extraCount > 0 && (
                  <div
                    className={`px-1.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400 ${
                      struck ? 'line-through' : ''
                    }`}
                  >
                    +{extraCount} more
                  </div>
                )}

                {showNoExerciseBadge && (
                  <div className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium bg-rose-500/12 text-rose-500">
                    <X className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate hidden sm:inline">No exercise</span>
                  </div>
                )}

                {dismissedCols.length > 0 && !showNoExerciseBadge && (
                  <div className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium bg-rose-500/12 text-rose-500">
                    <X className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">
                      {completedCols.length === 0 && dismissedCols.length === 1
                        ? dismissedCols[0].name
                        : `${dismissedCols.length} not completed`}
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
