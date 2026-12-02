import React, { useCallback, useEffect, useState } from 'react';
import {
  Settings as SettingsIcon,
  Bell,
  Clock,
  Palette,
  Calendar,
  Download,
  Trash2,
  LogOut,
  Send,
  Smartphone,
  SlidersHorizontal,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import type { CategoryType, TrackingColumn, UserProfile } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, buildApiUrl, isNativeCapacitor, setNativeSessionToken } from '../utils/api';
import { clearUserOfflineData } from '../utils/offlineQueue';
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
  requestNativeLocalPermissions,
  sendTestLocalNotification,
  syncAndroidLocalReminders,
} from '../utils/localReminders';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Switch } from '../components/ui/Switch';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { ColumnSettingsModal } from '../components/tracking/ColumnSettingsModal';

interface SettingsResponse {
  user: UserProfile;
  categories: {
    category: CategoryType;
    startDate: string | null;
    defaultView: 'table' | 'calendar' | null;
    showStrikethrough: boolean;
  }[];
  columns: TrackingColumn[];
}

const COMMON_TIMEZONES =
  typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl
    ? (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone')
    : ['UTC', 'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles', 'Europe/London'];

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();

  const [settingsData, setSettingsData] = useState<SettingsResponse | null>(null);
  const [nativeDiag, setNativeDiag] = useState<LocalReminderDiagnostics | null>(null);
  const [pushLoading, setPushLoading] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [editingCol, setEditingCol] = useState<TrackingColumn | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const s = await apiRequest<SettingsResponse>('/api/settings');
      setSettingsData(s);
      if (isNativeCapacitor()) {
        setNativeDiag(await getLocalReminderDiagnostics());
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  }, [showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (!user) return null;

  const updatePref = async (patch: Partial<UserProfile>) => {
    if (patch.theme) setTheme(patch.theme);
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setUser(res.user);
      showToast('Preferences saved', 'success');
      window.dispatchEvent(new CustomEvent('vitaltrack:reminders-dirty'));
    } catch (err) {
      showToast((err as Error).message, 'error');
      loadAll();
    }
  };

  const handleStartDateChange = async (category: CategoryType, startDate: string) => {
    if (!startDate) return;
    try {
      await apiRequest(`/api/tracking/${category}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ startDate }),
      });
      showToast('Category start date updated (records preserved)', 'success');
      await loadAll();
    } catch (err) {
      showToast((err as Error).message, 'error');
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
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500">
            <SettingsIcon className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Settings
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Customize appearance, timezone, reminders, columns, and data export
            </p>
          </div>
        </div>
      </div>

      {/* Appearance & Display */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Palette className="h-4 w-4 text-violet-500" />
          <span>Appearance & Tracking Defaults</span>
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

        <div className="flex items-center justify-between pt-2">
          <div>
            <div className="text-sm font-medium">Default Category View</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Choose whether trackers open in Table View or Calendar View
            </div>
          </div>
          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {(['table', 'calendar'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => updatePref({ defaultView: v })}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                  user.defaultView === v
                    ? 'bg-white dark:bg-[#0d111a] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <div>
            <div className="text-sm font-medium">Automatic Midnight Strikethrough</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Visually strike through past dates with at least one completed task
            </div>
          </div>
          <Switch
            checked={user.showStrikethrough}
            onChange={(val) => updatePref({ showStrikethrough: val })}
          />
        </div>
      </Card>

      {/* Date, Time & Timezone */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Clock className="h-4 w-4 text-violet-500" />
          <span>Date, Time & Timezone</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Timezone
            </label>
            <select
              value={user.timezone}
              onChange={(e) => updatePref({ timezone: e.target.value })}
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131926] px-3 text-sm text-slate-900 dark:text-slate-100"
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Clock Format
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['12h', '24h'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => updatePref({ timeFormat: fmt })}
                  className={`h-11 rounded-xl border text-xs font-semibold ${
                    user.timeFormat === fmt
                      ? 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
                >
                  {fmt === '12h' ? '12-Hour (AM/PM)' : '24-Hour'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Date Display Format
            </label>
            <select
              value={user.dateFormat}
              onChange={(e) => updatePref({ dateFormat: e.target.value })}
              className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131926] px-3 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="DD MMM YYYY">02 Dec 2026 (DD MMM YYYY)</option>
              <option value="YYYY-MM-DD">2026-12-02 (YYYY-MM-DD)</option>
              <option value="MM/DD/YYYY">12/02/2026 (MM/DD/YYYY)</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Native Android Notifications */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Bell className="h-4 w-4 text-violet-500" />
            <span>Notification Management</span>
          </h2>
          <Switch
            checked={user.notificationsEnabled}
            onChange={(val) => updatePref({ notificationsEnabled: val })}
            label="Global notifications toggle"
          />
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Daily reminders run locally on your Android device at your selected times—even offline, with the screen locked, or after a reboot—and automatically cancel for tasks already completed today.
        </p>

        {isNativeCapacitor() ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Android Offline Recurring Alarms Active
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                Active recurring reminders: <strong>{nativeDiag?.pendingCount ?? 0}</strong> • Permission:{' '}
                <strong className="capitalize">{nativeDiag?.notificationPermission || 'checking'}</strong> • Exact Alarm:{' '}
                <strong className="capitalize">{nativeDiag?.exactAlarmStatus || 'checking'}</strong> • Battery Exemption:{' '}
                <strong>{nativeDiag?.ignoringBatteryOptimizations ? 'Unrestricted' : 'Restricted (Tap below)'}</strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                loading={pushLoading}
                onClick={async () => {
                  setPushLoading(true);
                  try {
                    await requestNativeLocalPermissions();
                    const res = await syncAndroidLocalReminders(user.id, true);
                    setNativeDiag(await getLocalReminderDiagnostics());
                    showToast(`Synced ${res.scheduled} recurring Android alarms.`, 'success');
                  } catch (err) {
                    showToast((err as Error).message, 'error');
                  } finally {
                    setPushLoading(false);
                  }
                }}
              >
                <Bell className="h-4 w-4" />
                <span>Sync Local Alarms</span>
              </Button>

              <Button
                size="sm"
                variant="outline"
                loading={pushLoading}
                onClick={async () => {
                  setPushLoading(true);
                  try {
                    await sendTestLocalNotification();
                    showToast('Test alarm scheduled (fires in 2 seconds)!', 'success');
                  } catch (err) {
                    showToast((err as Error).message, 'error');
                  } finally {
                    setPushLoading(false);
                  }
                }}
              >
                <Send className="h-3.5 w-3.5" />
                <span>Test Local Alarm (2s)</span>
              </Button>

              {nativeDiag && nativeDiag.exactAlarmStatus !== 'granted' && (
                <Button size="sm" variant="outline" onClick={openExactAlarmSettings}>
                  Allow Exact Alarms
                </Button>
              )}

              {nativeDiag && !nativeDiag.ignoringBatteryOptimizations && (
                <Button size="sm" variant="outline" onClick={openBatteryOptimizationSettings}>
                  Disable Battery Optimization
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-3 text-xs text-slate-500 dark:text-slate-400">
            Configure your per-column reminder times here or on each category page. On the VitalTrack Android app, alarms automatically schedule natively on your device.
          </div>
        )}
      </Card>

      {/* Category Start Dates & Columns */}
      {settingsData && (
        <Card className="p-5 sm:p-6 space-y-5">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Calendar className="h-4 w-4 text-violet-500" />
            <span>Category Start Dates</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {settingsData.categories.map((cat) => (
              <div
                key={cat.category}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
              >
                <div className="text-xs font-semibold capitalize text-slate-800 dark:text-slate-200">
                  {cat.category} Check
                </div>
                <input
                  type="date"
                  value={cat.startDate || ''}
                  onChange={(e) => handleStartDateChange(cat.category, e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131926] px-2.5 text-xs"
                />
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-violet-500" />
              <span>Column & Reminder Management</span>
            </h3>
            <div className="space-y-2">
              {settingsData.columns.map((col) => (
                <div
                  key={col.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: col.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-medium truncate">
                        {col.name}
                        {col.isArchived && (
                          <span className="ml-2 text-[10px] rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-slate-500">
                            Archived
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                        {col.category}
                        {col.notificationEnabled && col.reminderTime
                          ? ` • Reminder at ${col.reminderTime}`
                          : ' • No reminder'}
                      </div>
                    </div>
                  </div>
                  {col.isArchived ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await apiRequest(`/api/tracking/columns/${col.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ isArchived: false }),
                        });
                        showToast(`Restored "${col.name}"`, 'success');
                        loadAll();
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restore</span>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingCol(col)}
                    >
                      Edit
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* App Updates & Data Export */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-violet-500" />
            <span>App Updates & Data Export</span>
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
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

          <a href={buildApiUrl('/api/settings/export?format=json')}>
            <Button size="sm" variant="outline" type="button">
              <Download className="h-4 w-4" />
              <span>Export JSON</span>
            </Button>
          </a>
          <a href={buildApiUrl('/api/settings/export?format=csv')}>
            <Button size="sm" variant="outline" type="button">
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </Button>
          </a>
        </div>
      </Card>

      {/* Account Actions */}
      <Card className="p-5 sm:p-6 border-rose-500/20 space-y-4">
        <h2 className="text-base font-bold text-rose-500">Account Actions</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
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

      {editingCol && (
        <ColumnSettingsModal
          open={Boolean(editingCol)}
          column={editingCol}
          columnIndex={0}
          totalColumns={1}
          canArchiveOrDelete={editingCol.category === 'protein'}
          onClose={() => setEditingCol(null)}
          onSave={async (colId, updates) => {
            await apiRequest(`/api/tracking/columns/${colId}`, {
              method: 'PATCH',
              body: JSON.stringify(updates),
            });
            showToast('Column updated', 'success');
            await loadAll();
          }}
          onMove={async () => {}}
          onArchive={async (colId) => {
            await apiRequest(`/api/tracking/columns/${colId}`, {
              method: 'PATCH',
              body: JSON.stringify({ isArchived: true }),
            });
            showToast('Column archived', 'success');
            await loadAll();
          }}
          onDelete={async (colId) => {
            await apiRequest(`/api/tracking/columns/${colId}`, { method: 'DELETE' });
            showToast('Column deleted', 'success');
            await loadAll();
          }}
        />
      )}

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
