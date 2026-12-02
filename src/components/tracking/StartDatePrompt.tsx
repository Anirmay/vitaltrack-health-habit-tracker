import React, { useState } from 'react';
import { CalendarDays, ArrowRight } from 'lucide-react';
import type { CategoryType } from '../../types';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { useClock } from '../../context/ClockContext';

interface StartDatePromptProps {
  category: CategoryType;
  onSelectStartDate: (dateStr: string) => Promise<void>;
}

const CATEGORY_COPY: Record<CategoryType, { title: string; subtitle: string }> = {
  meal: {
    title: 'Start Tracking Your Daily Meals',
    subtitle:
      'Choose the date you want to begin tracking your Noon Meal and Night Meal. We will generate your monthly tracker automatically.',
  },
  protein: {
    title: 'Start Tracking Your Daily Protein',
    subtitle:
      'Select your tracking start date, then add your favorite protein-rich foods like Soya Bean, Egg, Milk, or Chicken.',
  },
  exercise: {
    title: 'Start Tracking Your Daily Exercise',
    subtitle:
      'Pick the date you want to start logging your Upper Body, Leg, and Belly workouts.',
  },
};

export function StartDatePrompt({ category, onSelectStartDate }: StartDatePromptProps) {
  const { clock } = useClock();
  const [date, setDate] = useState(clock.dateStr);
  const [submitting, setSubmitting] = useState(false);

  // Allow up to end of current real-world month
  const [y, m] = clock.yearMonth.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const maxDate = `${clock.yearMonth}-${String(lastDay).padStart(2, '0')}`;

  const copy = CATEGORY_COPY[category];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    setSubmitting(true);
    try {
      await onSelectStartDate(date);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8 sm:py-14">
      <Card className="p-6 sm:p-8 text-center space-y-6">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500">
          <CalendarDays className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{copy.title}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            {copy.subtitle}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-left">
          <div className="space-y-1.5">
            <label
              htmlFor="start-date-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Tracking Start Date
            </label>
            <input
              id="start-date-input"
              type="date"
              value={date}
              max={maxDate}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131926] px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/60"
            />
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Dates prior to your start date will remain locked. You can adjust this later in Settings without losing records.
            </p>
          </div>

          <Button type="submit" className="w-full" size="lg" loading={submitting}>
            <span>Generate Monthly Tracker</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </Card>
    </div>
  );
}
