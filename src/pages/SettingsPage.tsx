import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Settings as SettingsIcon,
  Palette,
  Clock,
  Bell,
  Calendar,
  Download,
  Upload,
  LogOut,
  Trash2,
  UserCheck,
  RefreshCw,
  ShieldAlert,
  Cloud,
  Image as ImageIcon,
  HardDrive,
  Lock,
  CheckCircle2,
  SlidersHorizontal,
  Activity,
  Info,
  ChevronRight,
  ArrowLeft,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, setNativeSessionToken } from '../utils/api';
import { clearUserOfflineData } from '../utils/offlineQueue';
import {
  type CategorySettings,
  type CategoryType,
  DEFAULT_EXTENDED_PREFS,
  type ExtendedPreferences,
  type TrackingColumn,
  type UserProfile,
} from '../types';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Switch } from '../components/ui/Switch';
import {
  type AppUpdateInfo,
  checkForAppUpdate,
  CURRENT_APP_VERSION,
} from '../utils/appVersion';
import {
  clearLocalAuthSession,
  getExtendedPreferences,
  getLocalStorageStats,
  listAllColumnsLocal,
  listCategorySettingsLocal,
  savePreferencesLocal,
  updateCategorySettingsLocal,
  upsertColumnLocal,
} from '../utils/localDb';
import {
  cancelAllAndroidLocalReminders,
  getLocalReminderDiagnostics,
  type LocalReminderDiagnostics,
  openDndPolicySettings,
  syncAndroidLocalReminders,
} from '../utils/localReminders';
import {
  SoundSelector,
  WallpaperAppearanceEditor,
} from '../components/reminders/SoundWallpaperSelectors';
import { DiagnosticsPanel } from '../components/settings/DiagnosticsPanel';
import { ColumnSettingsModal } from '../components/tracking/ColumnSettingsModal';
import {
  applyValidatedBackupImport,
  exportCategoryData,
  exportCompleteBackup,
  type ImportPreviewSummary,
  parseAndValidateBackupFile,
} from '../utils/backup';
import { configureNativeSyncSchedule, syncWithCloud } from '../utils/syncEngine';
import { triggerBackNavigation } from '../utils/backNavigation';

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Calcutta',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

type SettingsSectionId =
  | 'general'
  | 'notifications'
  | 'appearance'
  | 'sync'
  | 'data'
  | 'diagnostics'
  | 'account'
  | 'about';

export function SettingsPage() {
  const { section } = useParams<{ section?: string }>();
  const activeSection = section as SettingsSectionId | undefined;
  const navigate = useNavigate();

  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [extPrefs, setExtPrefs] = useState<ExtendedPreferences>(DEFAULT_EXTENDED_PREFS);
  const [categories, setCategories] = useState<CategorySettings[]>([]);
  const [columns, setColumns] = useState<TrackingColumn[]>([]);
  const [editingCol, setEditingCol] = useState<TrackingColumn | null>(null);
  const [nativeDiag, setNativeDiag] = useState<LocalReminderDiagnostics | null>(null);
  const [storageStats, setStorageStats] = useState({ sizeBytes: 0, pendingSyncCount: 0 });
  const [syncingNow, setSyncingNow] = useState(false);

  const [encryptOpen, setEncryptOpen] = useState(false);
  const [encryptPassword, setEncryptPassword] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreviewSummary | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    const [ext, cats, cols, stats, diag] = await Promise.all([
      getExtendedPreferences(user.id),
      listCategorySettingsLocal(user.id),
      listAllColumnsLocal(user.id),
      getLocalStorageStats(user.id),
      getLocalReminderDiagnostics(user.id),
    ]);
    setExtPrefs(ext);
    setCategories(cats);
    setColumns(cols);
    setStorageStats(stats);
    setNativeDiag(diag);
  }, [user]);

  useEffect(() => {
    void loadAll();
    const onQueue = () => {
      if (user) void getLocalStorageStats(user.id).then(setStorageStats);
    };
    window.addEventListener('vitaltrack:queue-updated', onQueue);
    return () => window.removeEventListener('vitaltrack:queue-updated', onQueue);
  }, [loadAll, user]);

  if (!user) return null;

  const updatePref = async (patch: Partial<UserProfile>) => {
    if (patch.theme) setTheme(patch.theme);
    const updatedUser = { ...user, ...patch };
    setUser(updatedUser);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    await savePreferencesLocal(updatedUser, {}, isOffline);
    if (patch.notificationsEnabled !== undefined) {
      await syncAndroidLocalReminders(user.id, true);
    }
    if (isOffline) {
      showToast('Saved locally — will sync when online.', 'info');
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
      return;
    }
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (res.user) setUser(res.user);
      showToast('Preferences saved', 'success');
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
    } catch {
      await savePreferencesLocal(updatedUser, {}, true);
      showToast('Saved locally — will sync when online.', 'info');
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
    }
  };

  const updateExtended = async (patch: Partial<ExtendedPreferences>) => {
    const next = await savePreferencesLocal(user, patch, true);
    setExtPrefs(next);
    await configureNativeSyncSchedule();
    await syncAndroidLocalReminders(user.id, true);
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void syncWithCloud(user.id, 'normal');
    }
  };

  const handleStartDateChange = async (category: CategoryType, startDate: string) => {
    if (!startDate) return;
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    await updateCategorySettingsLocal(user.id, category, { startDate }, isOffline);
    if (!isOffline) {
      try {
        await apiRequest(`/api/tracking/${category}/settings`, {
          method: 'PATCH',
          body: JSON.stringify({ startDate }),
        });
      } catch {
        await updateCategorySettingsLocal(user.id, category, { startDate }, true);
      }
    }
    showToast('Category start date updated (records preserved)', 'success');
    await loadAll();
  };

  const handleSyncNow = async (mode: 'normal' | 'restore-from-cloud' = 'normal') => {
    setSyncingNow(true);
    try {
      const res = await syncWithCloud(user.id, mode);
      if (res.error) {
        showToast(res.error, 'error');
      } else {
        showToast(
          mode === 'restore-from-cloud'
            ? 'Restored cloud snapshot safely.'
            : `Synced cleanly (${res.pushed} queued update${res.pushed === 1 ? '' : 's'} pushed).`,
          'success',
        );
      }
      await loadAll();
    } finally {
      setSyncingNow(false);
    }
  };

  const handleSelectImportFile = async (file: File) => {
    setImportFile(file);
    setImportPassword('');
    const preview = await parseAndValidateBackupFile(user.id, file);
    setImportPreview(preview);
  };

  const handleUnlockEncryptedImport = async () => {
    if (!importFile || !importPassword) return;
    const preview = await parseAndValidateBackupFile(user.id, importFile, importPassword);
    setImportPreview(preview);
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !importPreview.valid) return;
    setImporting(true);
    try {
      await applyValidatedBackupImport(user.id, importPreview, importMode);
      showToast('Backup restored! Recovery point saved automatically.', 'success');
      setImportFile(null);
      setImportPreview(null);
      setImportPassword('');
      await loadAll();
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const info = await checkForAppUpdate();
      setUpdateInfo(info);
      showToast(
        info.updateAvailable
          ? `New version ${info.tagName} available!`
          : 'You are on the latest version.',
        info.updateAvailable ? 'info' : 'success',
      );
    } catch {
      showToast('Unable to check updates while offline.', 'info');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await apiRequest('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify(
          user.hasPassword
            ? { password: deletePassword }
            : { confirmationText: deletePassword },
        ),
      });
      setDeleteOpen(false);
      setNativeSessionToken(null);
      await clearUserOfflineData();
      await clearLocalAuthSession(true, user.id);
      await cancelAllAndroidLocalReminders(user.id);
      setUser(null);
      showToast('Account permanently deleted.', 'info');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const permIssuesCount = nativeDiag?.supported
    ? [
        nativeDiag.notificationPermission !== 'granted',
        nativeDiag.exactAlarmStatus !== 'granted',
        !nativeDiag.fullScreenIntentGranted,
        !nativeDiag.ignoringBatteryOptimizations,
      ].filter(Boolean).length
    : 0;

  const categoriesMeta: {
    id: SettingsSectionId;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    badge?: string;
    badgeTone?: 'emerald' | 'amber' | 'violet';
  }[] = [
    {
      id: 'general',
      title: 'General',
      description: `${theme.charAt(0).toUpperCase() + theme.slice(1)} theme • ${user.timeFormat} • ${user.timezone.split('/').pop()?.replace('_', ' ')}`,
      icon: Palette,
      iconBg: 'bg-violet-500/15 text-violet-500',
    },
    {
      id: 'notifications',
      title: 'Notifications & Reminders',
      description: user.notificationsEnabled
        ? `Enabled • Default: ${extPrefs.defaultNotificationLevel === 'hard' ? 'Hard' : 'Normal'} • Volume ${extPrefs.reminderVolume}%`
        : 'All notifications paused',
      icon: Bell,
      iconBg: 'bg-sky-500/15 text-sky-500',
    },
    {
      id: 'appearance',
      title: 'Reminder Appearance',
      description: `Wallpaper: ${extPrefs.wallpaperType === 'image' ? 'Custom Photo' : extPrefs.wallpaperValue} • Blur ${extPrefs.wallpaperBlur}`,
      icon: ImageIcon,
      iconBg: 'bg-fuchsia-500/15 text-fuchsia-500',
    },
    {
      id: 'sync',
      title: 'Sync & Backup',
      description: `${storageStats.pendingSyncCount} queued • ${extPrefs.lastSyncAt ? `Last: ${new Date(extPrefs.lastSyncAt).toLocaleDateString()}` : 'Ready'}`,
      icon: Cloud,
      iconBg: 'bg-emerald-500/15 text-emerald-500',
    },
    {
      id: 'data',
      title: 'Data Management',
      description: `Local SQLite: ${(storageStats.sizeBytes / 1024).toFixed(1)} KB • JSON, ZIP & CSV`,
      icon: HardDrive,
      iconBg: 'bg-amber-500/15 text-amber-500',
    },
    {
      id: 'diagnostics',
      title: 'Permissions & Diagnostics',
      description: 'Test Normal/Hard alarms, delivery status & native logs',
      icon: Activity,
      iconBg: 'bg-rose-500/15 text-rose-500',
      badge: nativeDiag?.supported
        ? permIssuesCount === 0
          ? 'Ready'
          : `${permIssuesCount} Check`
        : undefined,
      badgeTone: permIssuesCount === 0 ? 'emerald' : 'amber',
    },
    {
      id: 'account',
      title: 'Account',
      description: `${user.fullName} • ${user.email}`,
      icon: UserCheck,
      iconBg: 'bg-indigo-500/15 text-indigo-500',
    },
    {
      id: 'about',
      title: 'About & Updates',
      description: `VitalTrack v${CURRENT_APP_VERSION} • Check release updates`,
      icon: Info,
      iconBg: 'bg-slate-500/15 text-slate-500 dark:text-slate-300',
    },
  ];

  const activeMeta = categoriesMeta.find((c) => c.id === activeSection);

  // ---------- Settings Category Hub (/settings) ----------
  if (!activeSection || !activeMeta) {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500">
            <SettingsIcon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Settings
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Organized controls for VitalTrack on Android
            </p>
          </div>
        </div>

        <Card className="divide-y divide-slate-200/80 dark:divide-slate-800/80 overflow-hidden">
          {categoriesMeta.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`/settings/${cat.id}`)}
                className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 active:bg-slate-100 dark:active:bg-slate-800/70 transition-colors"
              >
                <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${cat.iconBg}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {cat.title}
                    </span>
                    {cat.badge && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          cat.badgeTone === 'emerald'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {cat.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {cat.description}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </Card>
      </div>
    );
  }

  const ActiveIcon = activeMeta.icon;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Subpage Header with Back Arrow */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={triggerBackNavigation}
          className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          aria-label="Back to Settings"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${activeMeta.iconBg}`}>
          <ActiveIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">
            {activeMeta.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {activeMeta.description}
          </p>
        </div>
      </div>

      {/* 1. GENERAL */}
      {activeSection === 'general' && (
        <Card className="p-5 sm:p-6 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              Theme
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['dark', 'light', 'system'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updatePref({ theme: mode })}
                  className={`rounded-xl border py-2.5 text-xs font-semibold capitalize transition-all ${
                    theme === mode
                      ? 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Time Format
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['12h', '24h'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => updatePref({ timeFormat: fmt })}
                    className={`rounded-xl border py-2 text-xs font-semibold ${
                      user.timeFormat === fmt
                        ? 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500'
                    }`}
                  >
                    {fmt === '12h' ? '12-hour (AM/PM)' : '24-hour'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Default Tracker View
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['table', 'calendar'] as const).map((vw) => (
                  <button
                    key={vw}
                    type="button"
                    onClick={() => updatePref({ defaultView: vw })}
                    className={`rounded-xl border py-2 text-xs font-semibold capitalize ${
                      user.defaultView === vw
                        ? 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500'
                    }`}
                  >
                    {vw} View
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Date Format
              </label>
              <select
                value={user.dateFormat}
                onChange={(e) =>
                  updatePref({ dateFormat: e.target.value as UserProfile['dateFormat'] })
                }
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
              >
                <option value="DD MMM YYYY">03 Dec 2026 (DD MMM YYYY)</option>
                <option value="YYYY-MM-DD">2026-12-03 (YYYY-MM-DD)</option>
                <option value="MM/DD/YYYY">12/03/2026 (MM/DD/YYYY)</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <Clock className="h-3.5 w-3.5 text-violet-500" />
                Timezone
              </label>
              <select
                value={user.timezone}
                onChange={(e) => updatePref({ timezone: e.target.value })}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div>
              <div className="text-sm font-semibold">Auto Past-Day Strikethrough</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Automatically cross out completed past days after midnight
              </div>
            </div>
            <Switch
              checked={user.showStrikethrough}
              onChange={(val) => updatePref({ showStrikethrough: val })}
            />
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Calendar className="h-3.5 w-3.5 text-violet-500" />
              <span>Category Start Dates</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['meal', 'protein', 'exercise'] as CategoryType[]).map((cat) => {
                const cs = categories.find((c) => c.category === cat);
                return (
                  <div
                    key={cat}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5"
                  >
                    <div className="text-xs font-bold uppercase text-slate-500">{cat}</div>
                    <input
                      type="date"
                      value={cs?.startDate || ''}
                      onChange={(e) => handleStartDateChange(cat, e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* 2. NOTIFICATIONS & REMINDERS */}
      {activeSection === 'notifications' && (
        <div className="space-y-4">
          <Card className="p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Enable Notifications
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Master switch for all task & independent reminders
                </div>
              </div>
              <Switch
                checked={user.notificationsEnabled}
                onChange={(val) => updatePref({ notificationsEnabled: val })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Default Notification Level
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['normal', 'hard'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => updateExtended({ defaultNotificationLevel: lvl })}
                      className={`rounded-xl border py-2 text-xs font-semibold capitalize flex items-center justify-center gap-1 ${
                        extPrefs.defaultNotificationLevel === lvl
                          ? lvl === 'hard'
                            ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-200'
                            : 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500'
                      }`}
                    >
                      {lvl === 'hard' && <ShieldAlert className="h-3.5 w-3.5" />}
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Default Snooze Duration
                </label>
                <select
                  value={extPrefs.defaultSnoozeMinutes}
                  onChange={(e) =>
                    updateExtended({ defaultSnoozeMinutes: Number(e.target.value) })
                  }
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
                >
                  {[1, 5, 10, 15, 20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <SoundSelector
              label="Normal Notification Sound"
              level="normal"
              valueUri={extPrefs.normalSoundUri}
              valueName={extPrefs.normalSoundName}
              volume={extPrefs.reminderVolume}
              vibrationEnabled={extPrefs.vibrationEnabled}
              vibrationPattern={extPrefs.vibrationPattern}
              playInSilent={extPrefs.normalPlayInSilent}
              onChange={(uri, name) =>
                updateExtended({
                  normalSoundUri: uri,
                  normalSoundName: name || 'Default Notification Sound',
                })
              }
            />

            <SoundSelector
              label="Hard Reminder Alarm Sound"
              level="hard"
              valueUri={extPrefs.hardSoundUri}
              valueName={extPrefs.hardSoundName}
              volume={extPrefs.reminderVolume}
              vibrationEnabled={extPrefs.vibrationEnabled}
              vibrationPattern={extPrefs.vibrationPattern}
              playInSilent={extPrefs.hardPlayInSilent}
              onChange={(uri, name) =>
                updateExtended({
                  hardSoundUri: uri,
                  hardSoundName: name || 'VitalTrack Alarm',
                })
              }
            />

            {/* Play sound in silent or vibrate mode */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <VolumeX className="h-4 w-4 text-violet-500" />
                <span>Play sound in silent or vibrate mode</span>
              </div>

              <div className="flex items-center justify-between py-1">
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Normal Reminders
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Play selected notification sound even if phone is muted or on vibrate
                  </div>
                </div>
                <Switch
                  checked={extPrefs.normalPlayInSilent}
                  onChange={(v) => updateExtended({ normalPlayInSilent: v })}
                  label="Normal reminders play sound in silent or vibrate mode"
                />
              </div>

              <div className="flex items-center justify-between py-1 border-t border-slate-200/70 dark:border-slate-800">
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Hard Reminders
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Play alarm sound using Android's alarm audio stream when muted/vibrate
                  </div>
                </div>
                <Switch
                  checked={extPrefs.hardPlayInSilent}
                  onChange={(v) => updateExtended({ hardPlayInSilent: v })}
                  label="Hard reminders play sound in silent or vibrate mode"
                />
              </div>

              <div className="rounded-lg bg-white dark:bg-[#0d111a] border border-slate-200/70 dark:border-slate-800 p-2.5 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                <p>
                  VitalTrack never alters your phone's global volume or ringer mode. When Do Not Disturb (Total Silence) is active, Android enforces DND policy separately.
                </p>
                {nativeDiag?.supported && (
                  <button
                    type="button"
                    onClick={() => openDndPolicySettings()}
                    className="text-violet-500 font-semibold hover:underline"
                  >
                    Manage Do Not Disturb Access →
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  <span>Reminder Sound Volume</span>
                  <span>{extPrefs.reminderVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={extPrefs.reminderVolume}
                  onChange={(e) =>
                    updateExtended({ reminderVolume: Number(e.target.value) })
                  }
                  className="w-full accent-violet-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Ringing Duration (Hard Reminder)
                </label>
                <select
                  value={extPrefs.ringingDurationSec}
                  onChange={(e) =>
                    updateExtended({ ringingDurationSec: Number(e.target.value) })
                  }
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
                >
                  <option value={15}>15 seconds</option>
                  <option value={30}>30 seconds</option>
                  <option value={45}>45 seconds</option>
                  <option value={60}>1 minute</option>
                  <option value={120}>2 minutes</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                <span className="text-xs font-semibold">Vibration</span>
                <Switch
                  checked={extPrefs.vibrationEnabled}
                  onChange={(v) => updateExtended({ vibrationEnabled: v })}
                />
              </div>

              <select
                value={extPrefs.vibrationPattern}
                disabled={!extPrefs.vibrationEnabled}
                onChange={(e) =>
                  updateExtended({
                    vibrationPattern: e.target.value as ExtendedPreferences['vibrationPattern'],
                  })
                }
                className="h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium"
              >
                <option value="default">Vibration: Balanced</option>
                <option value="short">Vibration: Short Tap</option>
                <option value="double">Vibration: Double Pulse</option>
                <option value="urgent">Vibration: Urgent Alarm</option>
                <option value="heartbeat">Vibration: Heartbeat</option>
              </select>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                <span className="text-xs font-semibold">Repeat Sound</span>
                <Switch
                  checked={extPrefs.repeatSound}
                  onChange={(v) => updateExtended({ repeatSound: v })}
                />
              </div>
            </div>
          </Card>

          {columns.length > 0 && (
            <Card className="p-5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <SlidersHorizontal className="h-4 w-4 text-violet-500" />
                <span>Task Columns & Notification Levels</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {columns
                  .filter((c) => !c.isArchived)
                  .map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setEditingCol(col)}
                      className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5 text-left hover:border-violet-500/40 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: col.color }}
                        />
                        <span className="text-xs font-semibold truncate">{col.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {col.notificationLevel === 'hard' && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-500 uppercase">
                            Hard
                          </span>
                        )}
                        <span className="text-[11px] font-mono text-slate-500">
                          {col.notificationEnabled && col.reminderTime ? col.reminderTime : 'Off'}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* 3. REMINDER APPEARANCE */}
      {activeSection === 'appearance' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Customize the default full-screen Hard Reminder wallpaper, blur, brightness, and dark scrim offline. Individual reminders can also override this wallpaper.
          </p>
          <WallpaperAppearanceEditor
            prefs={extPrefs}
            onChange={(patch) => void updateExtended(patch)}
            onReset={() =>
              void updateExtended({
                wallpaperType: 'gradient',
                wallpaperValue: 'aurora',
                wallpaperBrightness: 100,
                wallpaperBlur: 0,
                wallpaperOverlay: 35,
              })
            }
          />
        </Card>
      )}

      {/* 4. SYNC & BACKUP */}
      {activeSection === 'sync' && (
        <Card className="p-5 sm:p-6 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Status</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                {typeof navigator !== 'undefined' && navigator.onLine ? 'Online Ready' : 'Offline Mode'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Last Sync</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {extPrefs.lastSyncAt
                  ? new Date(extPrefs.lastSyncAt).toLocaleString()
                  : 'Not yet synced'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Pending Queue</div>
              <div className="font-bold text-violet-600 dark:text-violet-400 mt-0.5">
                {storageStats.pendingSyncCount} items
              </div>
            </div>
            <div>
              <div className="text-slate-500">Local DB Size</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                {(storageStats.sizeBytes / 1024).toFixed(1)} KB
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Sync Frequency
              </label>
              <select
                value={extPrefs.syncFrequency}
                onChange={(e) =>
                  updateExtended({
                    syncFrequency: e.target.value as ExtendedPreferences['syncFrequency'],
                  })
                }
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
              >
                <option value="daily">Daily at Preferred Time</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom (Every 6 hours)</option>
                <option value="manual">Manual Only</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Preferred Backup Time
              </label>
              <input
                type="time"
                value={extPrefs.syncTime}
                onChange={(e) => updateExtended({ syncTime: e.target.value })}
                className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <span className="text-xs font-semibold">Wi-Fi Only</span>
              <Switch
                checked={extPrefs.syncNetwork === 'wifi'}
                onChange={(v) => updateExtended({ syncNetwork: v ? 'wifi' : 'any' })}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <span className="text-xs font-semibold">Charging Only</span>
              <Switch
                checked={extPrefs.syncChargingOnly}
                onChange={(v) => updateExtended({ syncChargingOnly: v })}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2.5">
              <span className="text-xs font-semibold">Auto on Online</span>
              <Switch
                checked={extPrefs.syncWhenOnline}
                onChange={(v) => updateExtended({ syncWhenOnline: v })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <div className="text-xs text-slate-500">
              Next scheduled backup:{' '}
              {extPrefs.syncFrequency === 'disabled' || extPrefs.syncFrequency === 'manual'
                ? 'Manual / Off'
                : `${extPrefs.syncFrequency} around ${extPrefs.syncTime}`}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={syncingNow} onClick={() => handleSyncNow('normal')}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync Now</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                loading={syncingNow}
                onClick={() => handleSyncNow('restore-from-cloud')}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Restore from Cloud</span>
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* 5. DATA MANAGEMENT */}
      {activeSection === 'data' && (
        <Card className="p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] px-4 py-3 text-xs">
            <span className="text-slate-600 dark:text-slate-300 font-medium">Local SQLite Storage</span>
            <span className="font-bold text-slate-900 dark:text-white">
              {(storageStats.sizeBytes / 1024).toFixed(1)} KB ({storageStats.pendingSyncCount} queued)
            </span>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Complete Local Backup
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await exportCompleteBackup(user.id, 'json');
                  showToast(`Exported ${res.fileName}`, 'success');
                }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Complete JSON</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEncryptOpen(true)}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Password-Encrypted JSON</span>
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  const res = await exportCompleteBackup(user.id, 'zip');
                  showToast(`Exported ${res.fileName}`, 'success');
                }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Complete ZIP (with Media)</span>
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Export Individual Category (CSV)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['meal', 'protein', 'exercise', 'reminders'] as const).map((target) => (
                <Button
                  key={target}
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const res = await exportCategoryData(user.id, target, 'csv');
                    showToast(`Exported ${res.fileName}`, 'success');
                  }}
                >
                  <span className="capitalize">{target} CSV</span>
                </Button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-[#111724]">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Restore / Import Backup File
                </div>
                <div className="text-[11px] text-slate-500">
                  Supports .json, encrypted .vtbak.json, and .zip backups offline.
                </div>
              </div>
              <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white">
                <Upload className="h-3.5 w-3.5" />
                <span>Choose File</span>
                <input
                  type="file"
                  accept=".json,.zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleSelectImportFile(f);
                  }}
                />
              </label>
            </div>

            {importPreview?.needsPassword && (
              <div className="flex items-center gap-2">
                <Input
                  type="password"
                  placeholder="Enter backup decryption password"
                  value={importPassword}
                  onChange={(e) => setImportPassword(e.target.value)}
                />
                <Button size="sm" onClick={handleUnlockEncryptedImport}>
                  Unlock
                </Button>
              </div>
            )}

            {importPreview?.error && !importPreview.needsPassword && (
              <div className="text-xs text-rose-500 font-medium">{importPreview.error}</div>
            )}

            {importPreview?.valid && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-500">
                  <CheckCircle2 className="h-4 w-4" />
                  Backup validated!
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>Columns: {importPreview.columnsCount}</div>
                  <div>Records: {importPreview.recordsCount}</div>
                  <div>Reminders: {importPreview.remindersCount}</div>
                  <div>Media files: {importPreview.mediaFilesCount}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    <option value="merge">Merge Safely (Keep Existing + Import New)</option>
                    <option value="replace">Replace Current Local Data</option>
                  </select>
                  <Button size="sm" loading={importing} onClick={handleConfirmImport}>
                    Apply Restore
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* 6. PERMISSIONS & DIAGNOSTICS */}
      {activeSection === 'diagnostics' && <DiagnosticsPanel extPrefs={extPrefs} />}

      {/* 7. ACCOUNT */}
      {activeSection === 'account' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724]">
            <div
              className="h-11 w-11 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
              style={{ backgroundColor: user.avatarColor || '#8b5cf6' }}
            >
              {user.fullName
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {user.fullName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => navigate('/profile')}>
              <UserCheck className="h-4 w-4" />
              <span>Profile & Password</span>
            </Button>
            <Button variant="outline" onClick={logout}>
              <LogOut className="h-4 w-4" />
              <span>Log Out</span>
            </Button>
            <Button variant="danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4" />
              <span>Delete Account</span>
            </Button>
          </div>
        </Card>
      )}

      {/* 8. ABOUT & UPDATES */}
      {activeSection === 'about' && (
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-base font-bold text-slate-900 dark:text-white">
                VitalTrack Android v{CURRENT_APP_VERSION}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Offline-first SQLite habit tracker with native Android exact alarms & cloud sync
              </div>
            </div>
            <Button variant="outline" loading={checkingUpdate} onClick={handleCheckUpdate}>
              <RefreshCw className="h-4 w-4" />
              <span>Check for Updates</span>
            </Button>
          </div>

          {updateInfo?.updateAvailable && (
            <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-violet-600 dark:text-violet-300">
                  Update Ready: {updateInfo.tagName}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Install over existing version to preserve your offline data.
                </p>
              </div>
              <a
                href={updateInfo.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Download APK
              </a>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="font-bold text-slate-900 dark:text-white">What’s New in v2.0.4</div>
            <ul className="list-disc pl-4 space-y-1">
              <li>Three-state checkboxes in Meal Check & Daily Protein Check cycling indefinitely: Empty → Green ✓ (Completed) → Red ✗ (Not completed) → Empty. Daily Exercise retains its existing 2-state checkbox and rest-day toggle.</li>
              <li>Consistent three-state support across Table View, Calendar View, Day Detail popup, Dashboard quick actions, local SQLite, cloud sync, and JSON/CSV/ZIP backups.</li>
              <li>Dedicated AlarmPlaybackService foreground service keeps Hard reminder sound & vibration continuous across wake, unlock, and app switching, with expanded Column Daily Reminder settings.</li>
            </ul>
          </div>
        </Card>
      )}

      {editingCol && (
        <ColumnSettingsModal
          open={Boolean(editingCol)}
          column={editingCol}
          columnIndex={0}
          totalColumns={1}
          canArchiveOrDelete={editingCol.category === 'protein'}
          onClose={() => setEditingCol(null)}
          onSave={async (colId, updates) => {
            await upsertColumnLocal(user.id, { ...editingCol, ...updates }, true);
            try {
              await apiRequest(`/api/tracking/columns/${colId}`, {
                method: 'PATCH',
                body: JSON.stringify(updates),
              });
            } catch {
              // Synced on reconnect
            }
            showToast('Column updated', 'success');
            await loadAll();
            window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
          }}
          onMove={async () => {}}
          onArchive={async (colId) => {
            await upsertColumnLocal(user.id, { ...editingCol, isArchived: true }, true);
            await apiRequest(`/api/tracking/columns/${colId}`, {
              method: 'PATCH',
              body: JSON.stringify({ isArchived: true }),
            }).catch(() => {});
            showToast('Column archived', 'success');
            await loadAll();
          }}
          onDelete={async (colId) => {
            await upsertColumnLocal(user.id, { ...editingCol, isDeleted: true }, true);
            await apiRequest(`/api/tracking/columns/${colId}`, { method: 'DELETE' }).catch(() => {});
            showToast('Column deleted', 'success');
            await loadAll();
          }}
        />
      )}

      <Modal
        open={encryptOpen}
        onClose={() => setEncryptOpen(false)}
        title="Password-Encrypted Backup"
        subtitle="Protect this offline backup file with AES-256-GCM encryption."
        maxWidthClass="sm:max-w-sm"
      >
        <div className="space-y-4">
          <Input
            label="Backup Encryption Password (min 4 chars)"
            type="password"
            value={encryptPassword}
            onChange={(e) => setEncryptPassword(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEncryptOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={encryptPassword.length < 4}
              onClick={async () => {
                try {
                  const res = await exportCompleteBackup(
                    user.id,
                    'encrypted-json',
                    encryptPassword,
                  );
                  showToast(`Exported ${res.fileName}`, 'success');
                  setEncryptOpen(false);
                  setEncryptPassword('');
                } catch (e) {
                  showToast((e as Error).message, 'error');
                }
              }}
            >
              Export Encrypted
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Permanently delete your account?"
        subtitle="This will erase your profile, meal logs, protein columns, exercise records, and reminders forever."
        maxWidthClass="sm:max-w-sm"
      >
        <div className="space-y-4">
          <Input
            label={
              user.hasPassword
                ? 'Enter your password to confirm'
                : 'Type DELETE to confirm'
            }
            type={user.hasPassword ? 'password' : 'text'}
            value={deletePassword}
            onChange={(e) => setDeletePassword(e.target.value)}
            required
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleDeleteAccount}
              loading={deleting}
              disabled={!deletePassword}
            >
              Delete Forever
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
