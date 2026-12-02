import React from 'react';
import { Dumbbell } from 'lucide-react';
import { CategoryTrackerPage } from '../components/tracking/CategoryTrackerPage';

export function ExercisePage() {
  return (
    <CategoryTrackerPage
      category="exercise"
      title="Daily Exercise"
      subtitle="Log Upper Body, Leg, Belly workouts or rest days"
      accentIcon={
        <div className="h-11 w-11 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500 shrink-0">
          <Dumbbell className="h-5 w-5" />
        </div>
      }
    />
  );
}
