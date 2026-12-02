import React from 'react';
import {
  Clock,
  Sun,
  Moon,
  WifiOff,
  RefreshCw,
  Download,
  Sparkles,
} from 'lucide-react';
import { useClock } from '../../context/ClockContext';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../utils/api';

interface TopBarProps {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  canInstall: boolean;
  onInstallApp: () => void;
}

export function TopBar({
  isOnline,
  pendingCount,
  isSyncing,
  canInstall,
  onInstallApp,
}: TopBarProps) {
  const { clock, timezone } = useClock();
  const { resolvedTheme, setTheme } = useTheme();
  const { user, setUser } = useAuth();

  const handleToggleTheme = async () => {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      setUser((prev) => (prev ? { ...prev, theme: next } : prev));
      try {
        await apiRequest('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({ theme: next }),
        });
      } catch {
        // Non-blocking
      }
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#070a10]/85 backdrop-blur-xl pt-safe">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 h-16">
        <div className="flex items-center gap-3 min-w-0">
          <div className="lg:hidden h-8 w-8 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              <span className="truncate">{clock.formattedDate}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-mono text-violet-600 dark:text-violet-400">
              <Clock className="h-3 w-3 shrink-0" />
              <span>{clock.formattedTime}</span>
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 font-sans">
                • {timezone.replace(/_/g, ' ')}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              <WifiOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Offline</span>
              {pendingCount > 0 && <span>({pendingCount})</span>}
            </span>
          )}

          {isOnline && (pendingCount > 0 || isSyncing) && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-500/30 px-2.5 py-1 text-[11px] font-medium text-violet-600 dark:text-violet-300">
              <RefreshCw className="h-3 w-3 animate-spin" />
              <span>Syncing...</span>
            </span>
          )}

          {canInstall && (
            <button
              onClick={onInstallApp}
              className="lg:hidden inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white px-2.5 py-1.5 text-xs font-semibold shadow-sm"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
          )}

          <button
            onClick={handleToggleTheme}
            className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle dark/light theme"
            title={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-indigo-600" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
