import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Settings as SettingsIcon,
  Bell,
  Clock,
  Palette,
  Calendar,
  Download,
  Upload,
  Trash2,
  LogOut,
  Send,
  Smartphone,
  SlidersHorizontal,
  RefreshCw,
  Cloud,
  Database,
  ShieldAlert,
  Image as ImageIcon,
  UserCircle,
  Lock,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  type CategorySettings,
  type CategoryType,
  DEFAULT_EXTENDED_PREFS,
  type ExtendedPreferences,
  type TrackingColumn,
  type UserProfile,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildApiUrl, isNativeCapacitor, setNativeSessionToken } from '../utils/api';
import { clearUserOfflineData } from '../utils/offlineQueue';
import {
  getExtendedPreferences,
  getLocalStorageStats,
  listAllColumnsLocal,
  listCategorySettingsLocal,
  savePreferencesLocal,
  updateCategorySettingsLocal,
  upsertColumnLocal,
} from '../utils/localDb';
import {
  configureNativeSyncSchedule,
  formatNextSyncLabel,
  syncWithCloud,
} from '../utils/syncEngine';
import {
  applyValidatedBackupImport,
  exportCategoryData,
  exportCompleteBackup,
  type ImportPreviewSummary,
  parseAndValidateBackupFile,
} from '../utils/backup';
import { SoundPicker } from '../utils/nativePlugins';
import {
  type AppUpdateInfo,
  checkForAppUpdate,
  CURRENT_APP_VERSION,
} from '../utils/appVersion';
import {
  cancelAllAndroidLocalReminders,
  getLocalReminderDiagnostics,
  type LocalReminderDiagnostics,
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  openFullScreenIntentSettings,
  requestNativeLocalPermissions,
  syncAndroidLocalReminders,
  triggerTestReminderPreview,
} from '../utils/localReminders';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Switch } from '../components/ui/Switch';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { ColumnSettingsModal } from '../components/tracking/ColumnSettingsModal';
import {
  SoundSelector,
  WallpaperAppearanceEditor,
} from '../components/reminders/SoundWallpaperSelectors';

const COMMON_TIMEZONES =
  typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl
    ? (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone')
    : ['UTC', 'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Europe/London'];

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [extPrefs, setExtPrefs] = useState<ExtendedPreferences>(DEFAULT_EXTENDED_PREFS);
  const [categories, setCategories] = useState<CategorySettings[]>([]);
  const [columns, setColumns] = useState<TrackingColumn[]>([]);
  const [storageStats, setStorageStats] = useState({ sizeBytes: 0, pendingSyncCount: 0 });
  const [nativeDiag, setNativeDiag] = useState<LocalReminderDiagnostics | null>(null);
  const [testingLevel, setTestingLevel] = useState<'normal' | 'hard' | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [editingCol, setEditingCol] = useState<TrackingColumn | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Backup / Import state
  const [encryptOpen, setEncryptOpen] = useState(false);
  const [encryptPassword, setEncryptPassword] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreviewSummary | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);

  const userId = user?.id;

  const loadAll = useCallback(async () => {
    if (!userId) return;
    const [ext, cats, cols, stats] = await Promise.all([
      getExtendedPreferences(userId),
      listCategorySettingsLocal(userId),
      listAllColumnsLocal(userId),
      getLocalStorageStats(userId),
    ]);
    setExtPrefs(ext);
    setCategories(cats);
    setColumns(cols);
    setStorageStats(stats);

    if (isNativeCapacitor()) {
      setNativeDiag(await getLocalReminderDiagnostics());
    }

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const s = await apiRequest<{
          user: UserProfile;
          categories: CategorySettings[];
          columns: TrackingColumn[];
        }>('/api/settings');
        if (s.categories?.length) setCategories(s.categories);
        if (s.columns?.length) setColumns(s.columns);
      } catch {
        // Offline local data stays active
      }
    }
  }, [userId]);

  useEffect(() => {
    void loadAll();
    const onSynced = () => void loadAll();
    window.addEventListener('vitaltrack:synced', onSynced);
    window.addEventListener('vitaltrack:queue-updated', onSynced);
    return () => {
      window.removeEventListener('vitaltrack:synced', onSynced);
      window.removeEventListener('vitaltrack:queue-updated', onSynced);
    };
  }, [loadAll]);

  if (!user) return null;

  const updatePref = async (patch: Partial<UserProfile>) => {
    if (patch.theme) setTheme(patch.theme);
    const updatedUser = { ...user, ...patch };
    setUser(updatedUser);
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    await savePreferencesLocal(updatedUser, {}, isOffline);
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

  const handleTestReminder = async (level: 'normal' | 'hard') => {
    setTestingLevel(level);
    try {
      await triggerTestReminderPreview(user.id, level);
      showToast(`Triggered ${level} reminder preview.`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'info');
    } finally {
      setTestingLevel(null);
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
      if (info.updateAvailable) {
        showToast(`New update ${info.tagName} is available!`, 'success');
      } else {
        showToast(`You are on the latest version (v${CURRENT_APP_VERSION}).`, 'info');
      }
    } catch (err) {
      showToast((err as Error).message || 'Could not check for updates', 'error');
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
      await cancelAllAndroidLocalReminders(user.id);
      setUser(null);
      showToast('Account permanently deleted.', 'info');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500">
          <SettingsIcon className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Settings
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            General preferences, reminders & sounds, wallpaper, offline sync, and backups
          </p>
        </div>
      </div>

      {/* 1. GENERAL */}
      <Card className="p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <Palette className="h-4 w-4 text-violet-500" />
          <span>1. General</span>
        </h2>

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

        {/* Category Start Dates */}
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

      {/* 2. NOTIFICATIONS & REMINDERS */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Bell className="h-4 w-4 text-violet-500" />
            <span>2. Notifications & Reminders</span>
          </h2>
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
          label="Normal Reminder Default Sound"
          level="normal"
          valueUri={extPrefs.normalSoundUri}
          valueName={extPrefs.normalSoundName}
          volume={extPrefs.reminderVolume}
          vibrationEnabled={extPrefs.vibrationEnabled}
          vibrationPattern={extPrefs.vibrationPattern}
          onChange={(uri, name) =>
            updateExtended({
              normalSoundUri: uri,
              normalSoundName: name || 'System Default',
            })
          }
        />

        <SoundSelector
          label="Hard Reminder Default Sound"
          level="hard"
          valueUri={extPrefs.hardSoundUri}
          valueName={extPrefs.hardSoundName}
          volume={extPrefs.reminderVolume}
          vibrationEnabled={extPrefs.vibrationEnabled}
          vibrationPattern={extPrefs.vibrationPattern}
          onChange={(uri, name) =>
            updateExtended({
              hardSoundUri: uri,
              hardSoundName: name || 'VitalTrack Alarm',
            })
          }
        />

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
              Ringing Timeout (Hard Reminder)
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

        {/* Test Reminders & Android Diagnostics */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={testingLevel === 'normal'}
              onClick={() => handleTestReminder('normal')}
            >
              <Send className="h-3.5 w-3.5" />
              <span>Test Normal Reminder</span>
            </Button>
            <Button
              size="sm"
              loading={testingLevel === 'hard'}
              onClick={() => handleTestReminder('hard')}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Test Hard Reminder (Full-Screen)</span>
            </Button>
          </div>

          {nativeDiag?.supported && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-white dark:bg-[#0d111a] px-3 py-2 border border-slate-200/70 dark:border-slate-800">
                <span>Notifications: {nativeDiag.notificationPermission}</span>
                {nativeDiag.notificationPermission !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => requestNativeLocalPermissions().then(loadAll)}
                    className="text-violet-500 font-semibold"
                  >
                    Grant
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between rounded-lg bg-white dark:bg-[#0d111a] px-3 py-2 border border-slate-200/70 dark:border-slate-800">
                <span>Exact Alarms: {nativeDiag.exactAlarmStatus}</span>
                <button
                  type="button"
                  onClick={() => openExactAlarmSettings()}
                  className="text-violet-500 font-semibold"
                >
                  Settings
                </button>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-white dark:bg-[#0d111a] px-3 py-2 border border-slate-200/70 dark:border-slate-800">
                <span>
                  Full-Screen Lock:{' '}
                  {nativeDiag.fullScreenIntentGranted ? 'Allowed' : 'Needs Permission'}
                </span>
                <button
                  type="button"
                  onClick={() => openFullScreenIntentSettings()}
                  className="text-violet-500 font-semibold"
                >
                  Configure
                </button>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-white dark:bg-[#0d111a] px-3 py-2 border border-slate-200/70 dark:border-slate-800">
                <span>
                  Battery Opt:{' '}
                  {nativeDiag.ignoringBatteryOptimizations ? 'Unrestricted' : 'Restricted'}
                </span>
                <button
                  type="button"
                  onClick={() => openBatteryOptimizationSettings()}
                  className="text-violet-500 font-semibold"
                >
                  Allow
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  SoundPicker.openChannelSettings({
                    level: extPrefs.defaultNotificationLevel,
                    soundUri: extPrefs.hardSoundUri || undefined,
                  })
                }
                className="sm:col-span-2 text-left text-[11px] font-medium text-violet-500 hover:underline"
              >
                Open Android Notification Channel Settings →
              </button>
            </div>
          )}
        </div>

        {/* Column Reminder Quick Editor */}
        {columns.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <SlidersHorizontal className="h-3.5 w-3.5 text-violet-500" />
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
                    className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-left hover:border-violet-500/40 transition-colors"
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
          </div>
        )}
      </Card>

      {/* 3. REMINDER APPEARANCE */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <ImageIcon className="h-4 w-4 text-violet-500" />
          <span>3. Reminder Appearance</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Customize the full-screen Hard Reminder background wallpaper, blur, brightness, and dark scrim offline.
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

      {/* 4. SYNC & BACKUP */}
      <Card className="p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <Cloud className="h-4 w-4 text-violet-500" />
          <span>4. Sync & Backup</span>
        </h2>

        {/* Status Card */}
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
              Preferred Sync Time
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

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={extPrefs.syncIncludeReminders}
              onChange={(e) => updateExtended({ syncIncludeReminders: e.target.checked })}
              className="accent-violet-600"
            />
            Include Reminders
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={extPrefs.syncIncludePrefs}
              onChange={(e) => updateExtended({ syncIncludePrefs: e.target.checked })}
              className="accent-violet-600"
            />
            Include Preferences
          </label>
          <span className="ml-auto text-[11px] text-slate-400">
            Next: {formatNextSyncLabel(extPrefs)}
          </span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button size="sm" onClick={() => handleSyncNow('normal')} loading={syncingNow}>
            <RefreshCw className="h-4 w-4" />
            <span>Sync Now</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleSyncNow('restore-from-cloud')}
            loading={syncingNow}
          >
            <Download className="h-4 w-4" />
            <span>Restore from Cloud</span>
          </Button>
        </div>
      </Card>

      {/* 5. DATA MANAGEMENT */}
      <Card className="p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <Database className="h-4 w-4 text-violet-500" />
          <span>5. Data Management (Offline Export & Import)</span>
        </h2>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Complete Local Backup
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportCompleteBackup(user.id, 'json')
                  .then((r) => showToast(`Exported ${r.fileName}`, 'success'))
                  .catch((e) => showToast((e as Error).message, 'error'))
              }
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
              variant="outline"
              onClick={() =>
                exportCompleteBackup(user.id, 'zip')
                  .then((r) => showToast(`Exported ${r.fileName}`, 'success'))
                  .catch((e) => showToast((e as Error).message, 'error'))
              }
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
          <div className="flex flex-wrap gap-2">
            {(['meal', 'protein', 'exercise', 'reminders'] as const).map((cat) => (
              <Button
                key={cat}
                size="sm"
                variant="ghost"
                onClick={() =>
                  exportCategoryData(user.id, cat, 'csv')
                    .then((r) => showToast(`Exported ${r.fileName}`, 'success'))
                    .catch((e) => showToast((e as Error).message, 'error'))
                }
              >
                <Download className="h-3 w-3" />
                <span className="capitalize">{cat} CSV</span>
              </Button>
            ))}
          </div>
        </div>

        {/* Import / Restore */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-[#111724]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                Restore / Import Backup File
              </div>
              <div className="text-[11px] text-slate-500">
                Supports .json, encrypted .vtbak.json, and .zip backups offline.
              </div>
            </div>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 text-xs font-semibold">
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
            <div className="flex items-center gap-2 pt-2">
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

          {importPreview?.error && (
            <div className="flex items-center gap-2 text-xs text-rose-500">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{importPreview.error}</span>
            </div>
          )}

          {importPreview?.valid && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>Backup Validated</span>
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                {importPreview.columnsCount} columns • {importPreview.recordsCount} records •{' '}
                {importPreview.remindersCount} reminders
                {importPreview.duplicateColumnsCount + importPreview.duplicateRemindersCount > 0 &&
                  ` (${
                    importPreview.duplicateColumnsCount + importPreview.duplicateRemindersCount
                  } existing items matched)`}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-medium">
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'merge'}
                    onChange={() => setImportMode('merge')}
                  />
                  Merge with existing data
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium text-rose-500">
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  Replace existing data
                </label>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleConfirmImport} loading={importing}>
                  Apply Import
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setImportFile(null);
                    setImportPreview(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* 6. ACCOUNT */}
      <Card className="p-5 sm:p-6 border-rose-500/20 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
          <UserCircle className="h-4 w-4 text-violet-500" />
          <span>6. Account</span>
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link to="/profile">
              <Button variant="outline" type="button">
                <UserCircle className="h-4 w-4" />
                <span>Edit Profile</span>
              </Button>
            </Link>
            <Button variant="outline" onClick={logout}>
              <LogOut className="h-4 w-4" />
              <span>Log Out</span>
            </Button>
          </div>
          <Button variant="danger" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="h-4 w-4" />
            <span>Delete Account</span>
          </Button>
        </div>
      </Card>

      {/* 7. APPLICATION */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-violet-500" />
            <span>7. Application</span>
          </h2>
          <span className="text-xs font-mono font-semibold text-violet-600 dark:text-violet-400">
            v{CURRENT_APP_VERSION}
          </span>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button
            size="sm"
            variant="outline"
            onClick={handleCheckUpdate}
            loading={checkingUpdate}
          >
            <RefreshCw className="h-4 w-4" />
            <span>Check for Updates</span>
          </Button>

          {updateInfo?.updateAvailable && (
            <a href={updateInfo.downloadUrl} target="_blank" rel="noreferrer">
              <Button size="sm" type="button">
                <Download className="h-4 w-4" />
                <span>Download Update ({updateInfo.tagName})</span>
              </Button>
            </a>
          )}

          {!isNativeCapacitor() && !updateInfo?.updateAvailable && (
            <a href={buildApiUrl('/api/downloads/android-apk')}>
              <Button size="sm" type="button">
                <Smartphone className="h-4 w-4" />
                <span>Download Android APK</span>
              </Button>
            </a>
          )}
        </div>
      </Card>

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
