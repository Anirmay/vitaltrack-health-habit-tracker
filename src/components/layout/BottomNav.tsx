import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Egg,
  Dumbbell,
  Bell,
} from 'lucide-react';
import { clearSavedRouteScrollPosition } from '../../utils/backNavigation';

const mobileItems = [
  { to: '/', label: 'Home', icon: LayoutDashboard },
  { to: '/meal', label: 'Meals', icon: UtensilsCrossed },
  { to: '/protein', label: 'Protein', icon: Egg },
  { to: '/exercise', label: 'Exercise', icon: Dumbbell },
  { to: '/reminders', label: 'Reminders', icon: Bell },
];

export function BottomNav() {
  return (
    <nav
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#0b0f17]/95 backdrop-blur-lg pb-safe"
    >
      <div className="grid grid-cols-5 h-16 max-w-xl mx-auto">
        {mobileItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => clearSavedRouteScrollPosition(item.to)}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  isActive
                    ? 'text-violet-600 dark:text-violet-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div
                    className={`rounded-xl px-2.5 py-1 transition-colors ${
                      isActive ? 'bg-violet-500/15' : ''
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="truncate max-w-full px-0.5">{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
