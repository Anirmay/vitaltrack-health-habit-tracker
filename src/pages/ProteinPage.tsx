import React from 'react';
import { Egg } from 'lucide-react';
import { CategoryTrackerPage } from '../components/tracking/CategoryTrackerPage';

export function ProteinPage() {
  return (
    <CategoryTrackerPage
      category="protein"
      title="Daily Protein Check"
      subtitle="Track daily protein-rich foods with custom columns and reminders"
      accentIcon={
        <div className="h-11 w-11 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-500 shrink-0">
          <Egg className="h-5 w-5" />
        </div>
      }
    />
  );
}
