import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Trash2, Check, X } from 'lucide-react';
import { useRegisterBackHandler } from '../../utils/backNavigation';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface CalendarDatePickerModalProps {
  open: boolean;
  selectedDates: string[];
  todayStr: string;
  onClose: () => void;
  onConfirm: (dates: string[]) => void;
}

export function CalendarDatePickerModal({
  open,
  selectedDates,
  todayStr,
  onClose,
  onConfirm,
}: CalendarDatePickerModalProps) {
  const initialDate = selectedDates[0] || todayStr;
  const [initY, initM] = initialDate.split('-').map(Number);

  const [viewYear, setViewYear] = useState(initY || new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(initM || new Date().getMonth() + 1); // 1..12
  const [draftDates, setDraftDates] = useState<string[]>(() =>
    Array.from(new Set(selectedDates)).sort(),
  );

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      const sorted = Array.from(new Set(selectedDates)).sort();
      setDraftDates(sorted);
      const anchor = sorted[0] || todayStr;
      const [y, m] = anchor.split('-').map(Number);
      if (y && m) {
        setViewYear(y);
        setViewMonth(m);
      }
    }
    wasOpenRef.current = open;
  }, [open, selectedDates, todayStr]);

  useRegisterBackHandler(open, onClose);

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const cells: (null | { day: number; ymd: string })[] = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    const ym = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, ymd: `${ym}-${String(d).padStart(2, '0')}` });
    }
    return cells;
  }, [viewYear, viewMonth]);

  if (!open) return null;

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const toggleDate = (ymd: string) => {
    const isSelected = draftDates.includes(ymd);
    if (!isSelected && ymd < todayStr) return; // prevent selecting past dates
    setDraftDates((prev) =>
      isSelected ? prev.filter((d) => d !== ymd) : [...prev, ymd].sort(),
    );
  };

  const selectedSet = new Set(draftDates);

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Select Dates from Calendar"
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d111a] shadow-2xl max-h-[92vh] flex flex-col"
      >
        <div className="sm:hidden mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-violet-500" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Select Reminder Dates
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {draftDates.length} {draftDates.length === 1 ? 'date' : 'dates'} selected across calendar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-200"
            aria-label="Close calendar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Month / Year Navigation */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-sm font-bold text-slate-900 dark:text-white"
                aria-label="Select month"
              >
                {MONTH_NAMES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-sm font-bold text-slate-900 dark:text-white"
                aria-label="Select year"
              >
                {Array.from({ length: 8 }, (_, idx) => new Date().getFullYear() - 1 + idx).map(
                  (yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ),
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={nextMonth}
              className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} />;
              const isSelected = selectedSet.has(cell.ymd);
              const isPast = cell.ymd < todayStr;
              const isToday = cell.ymd === todayStr;

              return (
                <button
                  key={cell.ymd}
                  type="button"
                  disabled={isPast && !isSelected}
                  onClick={() => toggleDate(cell.ymd)}
                  className={`relative h-10 rounded-xl text-xs font-semibold flex items-center justify-center transition-all ${
                    isSelected
                      ? 'bg-violet-600 text-white shadow-md shadow-violet-600/30 ring-2 ring-violet-400/50'
                      : isPast
                        ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                        : isToday
                          ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/40'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {cell.day}
                  {isToday && !isSelected && (
                    <span className="absolute bottom-1 h-1 w-1 rounded-full bg-violet-500" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Date Chips */}
          {draftDates.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>Selected Dates ({draftDates.length})</span>
                <button
                  type="button"
                  onClick={() => setDraftDates([])}
                  className="inline-flex items-center gap-1 text-rose-500 hover:underline"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear All
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {draftDates.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDate(d)}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600/15 border border-violet-500/30 px-2 py-1 text-[11px] font-medium text-violet-700 dark:text-violet-200 hover:bg-rose-500/15 hover:border-rose-500/30 hover:text-rose-500"
                    title="Tap to remove date"
                  >
                    <span>{d}</span>
                    <X className="h-2.5 w-2.5" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setDraftDates([])}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
          >
            Clear All
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(draftDates)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-violet-600/25"
            >
              <Check className="h-3.5 w-3.5" />
              Confirm Selection ({draftDates.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

