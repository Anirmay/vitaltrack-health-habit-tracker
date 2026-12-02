import React from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { CategoryTrackerPage } from '../components/tracking/CategoryTrackerPage';

export function MealPage() {
  return (
    <CategoryTrackerPage
      category="meal"
      title="Meal Check"
      subtitle="Track your daily Noon Meal and Night Meal consistency"
      accentIcon={
        <div className="h-11 w-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
          <UtensilsCrossed className="h-5 w-5" />
        </div>
      }
    />
  );
}
