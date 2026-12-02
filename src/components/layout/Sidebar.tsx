import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  UtensilsCrossed,
  Egg,
  Dumbbell,
  Settings,
  User,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  Sparkles,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildApiUrl, isNativeCapacitor } from '../../utils/api';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  canInstall: boolean;
  onInstallApp: () => void;
}

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/meal', label: 'Meal Check', icon: UtensilsCrossed },
  { to: '/protein', label: 'Daily Protein', icon: Egg },
  { to: '/exercise', label: 'Daily Exercise', icon: Dumbbell },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/profile', label: 'Profile', icon: User },
];

export function Sidebar({
  collapsed,
  onToggleCollapse,
  canInstall,
  onInstallApp,
}: SidebarProps) {
  const { user } = useAuth();

  return (
    <aside
      className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0b0f17] transition-all duration-200 ${
        collapsed ? 'w-[76px]' : 'w-64'
      }`}
    >
      <div className="flex items-center justify-between h-16 px-4 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-violet-600/25 shrink-0">
            <Sparkles className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                VitalTrack
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Daily Health OS
              </div>
            </div>
          )}
        </div>
        <button
          onClick={onToggleCollapse}
          className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-violet-600/12 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-5 w-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200/70 dark:border-slate-800/80 space-y-2.5">
        {canInstall && (
          <button
            onClick={onInstallApp}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white px-3 py-2.5 text-xs font-semibold shadow-md shadow-violet-600/20 transition-all"
          >
            <Download className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Install App</span>}
          </button>
        )}

        {!isNativeCapacitor() && (
          <a
            href={buildApiUrl('/api/downloads/android-apk')}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-medium transition-colors"
            title="Download Android APK"
          >
            <Smartphone className="h-4 w-4 shrink-0 text-emerald-500" />
            {!collapsed && <span>Android APK</span>}
          </a>
        )}

        {user && (
          <NavLink
            to="/profile"
            className="flex items-center gap-2.5 rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
          >
            <div
              className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: user.avatarColor || '#8b5cf6' }}
            >
              {user.fullName
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {user.fullName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            )}
          </NavLink>
        )}
      </div>
    </aside>
  );
}
