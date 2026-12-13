import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Send,
  ShieldAlert,
  Download,
  CheckCircle2,
  AlertTriangle,
  Activity,
  Volume2,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import type { ExtendedPreferences } from '../../types';
import {
  getLocalReminderDiagnostics,
  type LocalReminderDiagnostics,
  openBatteryOptimizationSettings,
  openDndPolicySettings,
  openExactAlarmSettings,
  openFullScreenIntentSettings,
  openHardChannelSettings,
  openOverlaySettings,
  requestNativeLocalPermissions,
  syncAndroidLocalReminders,
  triggerTestReminderPreview,
} from '../../utils/localReminders';
import { SoundPicker } from '../../utils/nativePlugins';
import { deliverExportFile } from '../../utils/backup';
import { CURRENT_APP_VERSION } from '../../utils/appVersion';

interface DiagnosticsPanelProps {
  extPrefs: ExtendedPreferences;
}

function statusBadgeColor(status: string): string {
  if (status.startsWith('scheduled_alarm_clock') || status.startsWith('scheduled_exact')) {
    return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30';
  }
  if (status.includes('inexact') || status.includes('paused') || status.includes('no_upcoming')) {
    return 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30';
  }
  if (status === 'error' || status.includes('blocked')) {
    return 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30';
  }
  return 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20';
}

function dndLabel(filter: number): string {
  if (filter === 2) return 'Priority Only';
  if (filter === 3) return 'Total Silence';
  if (filter === 4) return 'Alarms Only';
  return 'Off (All Allowed)';
}

function channelImportanceLabel(imp: number): string {
  if (imp >= 4) return 'High (Urgent / Pop-up)';
  if (imp === 3) return 'Default';
  if (imp === 2) return 'Low (Silent)';
  if (imp === 0) return 'Blocked';
  return 'Unknown';
}

function lockscreenVisLabel(vis: number, deviceEnabled: boolean): string {
  if (!deviceEnabled) return 'Hidden on Lock Screen (Device Setting)';
  if (vis === 1) return 'Public (Full Details on Lock Screen)';
  if (vis === 0) return 'Private (Content Hidden)';
  if (vis === -1) return 'Secret (Blocked on Lock Screen)';
  return 'System Default';
}

export function DiagnosticsPanel({ extPrefs }: DiagnosticsPanelProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [diag, setDiag] = useState<LocalReminderDiagnostics | null>(null);
  const [testingLevel, setTestingLevel] = useState<'normal' | 'hard' | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  const loadDiag = useCallback(async () => {
    if (!user) return;
    const d = await getLocalReminderDiagnostics(user.id);
    setDiag(d);
  }, [user]);

  useEffect(() => {
    void loadDiag();
  }, [loadDiag]);

  if (!user) return null;

  const handleTest = async (level: 'normal' | 'hard') => {
    setTestingLevel(level);
    try {
      await triggerTestReminderPreview(user.id, level);
      showToast(`Triggered ${level} reminder preview.`, 'success');
      setTimeout(() => void loadDiag(), 800);
    } catch (e) {
      showToast((e as Error).message, 'info');
    } finally {
      setTestingLevel(null);
    }
  };

  const handleRescheduleAll = async () => {
    setRescheduling(true);
    try {
      await syncAndroidLocalReminders(user.id, true);
      await loadDiag();
      showToast('All reminders rescheduled natively.', 'success');
    } finally {
      setRescheduling(false);
    }
  };

  const handleExportLogs = async () => {
    // Export sanitized diagnostic data — excludes tokens, emails, user IDs, and personal tracking values
    const sanitized = {
      exportedAt: new Date().toISOString(),
      appVersion: CURRENT_APP_VERSION,
      deviceModel: diag?.deviceModel || 'Web / Non-Native',
      androidSdk: diag?.androidSdk ?? null,
      permissions: diag
        ? {
            supported: diag.supported,
            notificationsEnabled: diag.notificationPermission,
            exactAlarmStatus: diag.exactAlarmStatus,
            fullScreenIntentGranted: diag.fullScreenIntentGranted,
            canDrawOverlays: diag.canDrawOverlays,
            ignoringBatteryOptimizations: diag.ignoringBatteryOptimizations,
            hardChannelImportance: diag.hardChannelImportance,
            lockscreenNotificationsEnabled: diag.lockscreenNotificationsEnabled,
            hardChannelLockscreenVisibility: diag.hardChannelLockscreenVisibility,
            alarmStreamVolume: `${diag.alarmStreamVolume}/${diag.alarmStreamMaxVolume}`,
            alarmServicePlaying: diag.alarmServicePlaying,
            ringerMode: diag.ringerMode,
            dndFilter: dndLabel(diag.dndFilter),
            dndPolicyAccess: diag.dndPolicyAccess,
          }
        : null,
      preferencesSummary: {
        notificationsEnabled: user.notificationsEnabled,
        defaultLevel: extPrefs.defaultNotificationLevel,
        normalPlayInSilent: extPrefs.normalPlayInSilent,
        hardPlayInSilent: extPrefs.hardPlayInSilent,
        reminderVolume: extPrefs.reminderVolume,
        vibrationEnabled: extPrefs.vibrationEnabled,
      },
      scheduledTargets: (diag?.entries || []).map((e, idx) => ({
        index: idx + 1,
        sourceType: e.source_type,
        level: e.level,
        repeatType: e.repeat_type,
        nextTriggerDate: e.next_trigger_date,
        nextTriggerTime: e.next_trigger_time,
        soundName: e.sound_name,
        scheduleStatus: e.schedule_status,
        lastTriggeredAt: e.last_triggered_at,
        lastResult: e.last_result,
        lastFsLaunchResult: e.last_fs_launch_result ?? null,
        lastScreenWoke: Boolean(e.last_screen_woke),
        failureReason: e.failure_reason,
      })),
      recentEvents: (diag?.logs || []).map((l) => ({
        eventTime: l.event_time,
        eventType: l.event_type,
        sourceType: l.source_type,
        level: l.level,
        status: l.status,
        detail: l.detail,
      })),
    };

    const stamp = new Date().toISOString().slice(0, 10);
    await deliverExportFile(`vitaltrack-diagnostics-${stamp}.json`, 'application/json', {
      text: JSON.stringify(sanitized, null, 2),
    });
    showToast('Exported sanitized diagnostic logs.', 'success');
  };

  return (
    <div className="space-y-4">
      {/* Live Permission Health */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Android Permissions & Delivery Readiness
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {diag?.supported
                ? `${diag.deviceModel || 'Android'} • SDK ${diag.androidSdk || ''} • Ringer: ${diag.ringerMode}`
                : 'Available inside the installed Android APK.'}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={loadDiag}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>

        {diag?.supported && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.notificationPermission === 'granted' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-rose-500" />
                )}
                <span>Notifications: {diag.notificationPermission}</span>
              </div>
              {diag.notificationPermission !== 'granted' && (
                <button
                  type="button"
                  onClick={() => requestNativeLocalPermissions().then(loadDiag)}
                  className="text-violet-500 font-semibold"
                >
                  Grant
                </button>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.exactAlarmStatus === 'granted' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <span>Exact Alarms: {diag.exactAlarmStatus}</span>
              </div>
              <button
                type="button"
                onClick={() => openExactAlarmSettings()}
                className="text-violet-500 font-semibold"
              >
                Settings
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.fullScreenIntentGranted ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <span>
                  Full-Screen Lock:{' '}
                  {diag.fullScreenIntentGranted ? 'Allowed' : 'Needs Permission'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => openFullScreenIntentSettings()}
                className="text-violet-500 font-semibold"
              >
                Configure
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.ignoringBatteryOptimizations ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <span>
                  Battery Opt:{' '}
                  {diag.ignoringBatteryOptimizations ? 'Unrestricted' : 'Restricted'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => openBatteryOptimizationSettings()}
                className="text-violet-500 font-semibold"
              >
                Allow
              </button>
            </div>

            <div className="sm:col-span-2 flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.canDrawOverlays ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-slate-400" />
                )}
                <span>
                  Display Over Other Apps:{' '}
                  <strong>{diag.canDrawOverlays ? 'Allowed' : 'Optional (Heads-Up Fallback)'}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => openOverlaySettings()}
                className="text-violet-500 font-semibold"
              >
                {diag.canDrawOverlays ? 'Manage' : 'Enable'}
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.hardChannelImportance >= 4 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <span>
                  Hard Alarm Channel: <strong>{channelImportanceLabel(diag.hardChannelImportance)}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => openHardChannelSettings()}
                className="text-violet-500 font-semibold"
              >
                Channel
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                {diag.lockscreenNotificationsEnabled && diag.hardChannelLockscreenVisibility !== -1 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                )}
                <span>
                  Lock Screen:{' '}
                  <strong>
                    {lockscreenVisLabel(
                      diag.hardChannelLockscreenVisibility,
                      diag.lockscreenNotificationsEnabled,
                    )}
                  </strong>
                </span>
              </div>
            </div>

            <div className="sm:col-span-2 flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111724] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-violet-500" />
                <span>
                  Alarm Stream Vol: <strong>{diag.alarmStreamVolume}/{diag.alarmStreamMaxVolume}</strong> •{' '}
                  Ringer: <strong className="capitalize">{diag.ringerMode}</strong> • DND:{' '}
                  <strong>{dndLabel(diag.dndFilter)}</strong> • Service:{' '}
                  <strong>{diag.alarmServicePlaying ? 'Active' : 'Idle'}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => openDndPolicySettings()}
                className="text-violet-500 font-semibold shrink-0 ml-2"
              >
                DND Access
              </button>
            </div>
          </div>
        )}

        {diag?.supported && !diag.fullScreenIntentGranted && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            <strong>Full-Screen Lock permission needed:</strong> Android restricts automatic full-screen alarm launch when the phone is asleep until{' '}
            <em>Full-Screen Intent</em> permission is granted above.
          </div>
        )}

        {diag?.supported && diag.fullScreenIntentGranted && !diag.canDrawOverlays && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#111724] p-3 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            <strong>Tip for other open apps:</strong> On Android 15, Hard alarms automatically wake the lock screen and open full-screen in VitalTrack. If another app is open on an unlocked screen, VitalTrack posts a prominent ongoing alarm banner with Complete / Dismiss / Snooze / Open Reminder buttons — or grant optional <em>Display Over Other Apps</em> above if you want immediate popup launch over other apps.
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            loading={testingLevel === 'normal'}
            onClick={() => handleTest('normal')}
          >
            <Send className="h-3.5 w-3.5" />
            <span>Test Normal Reminder</span>
          </Button>
          <Button
            size="sm"
            loading={testingLevel === 'hard'}
            onClick={() => handleTest('hard')}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Test Hard Reminder</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            loading={rescheduling}
            onClick={handleRescheduleAll}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reschedule All Reminders</span>
          </Button>
          <Button size="sm" variant="ghost" onClick={handleExportLogs}>
            <Download className="h-3.5 w-3.5" />
            <span>Export Diagnostic Logs</span>
          </Button>
        </div>

        {diag?.supported && (
          <button
            type="button"
            onClick={() =>
              SoundPicker.openChannelSettings({
                level: extPrefs.defaultNotificationLevel,
                soundUri:
                  (extPrefs.defaultNotificationLevel === 'hard'
                    ? extPrefs.hardSoundUri
                    : extPrefs.normalSoundUri) || undefined,
                vibrationEnabled: extPrefs.vibrationEnabled,
                vibrationPattern: extPrefs.vibrationPattern,
                playInSilent:
                  extPrefs.defaultNotificationLevel === 'hard'
                    ? extPrefs.hardPlayInSilent
                    : extPrefs.normalPlayInSilent,
              })
            }
            className="text-left text-xs font-medium text-violet-500 hover:underline"
          >
            Open Android Notification Channel Settings →
          </button>
        )}
      </Card>

      {/* Scheduled Reminders Diagnostic Table */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <Activity className="h-4 w-4 text-violet-500" />
            <span>Scheduled Reminder Diagnostics ({diag?.entries?.length || 0})</span>
          </h3>
        </div>

        {!diag?.entries || diag.entries.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
            No scheduled reminders recorded yet. Tap "Reschedule All Reminders" to refresh native AlarmManager status.
          </div>
        ) : (
          <div className="space-y-2.5">
            {diag.entries.map((entry) => (
              <div
                key={entry.target_key}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#111724] p-3.5 space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white truncate">
                      {entry.title}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        entry.level === 'hard'
                          ? 'bg-rose-500/15 text-rose-500'
                          : 'bg-sky-500/15 text-sky-500'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium capitalize">
                      {entry.source_type} • {entry.repeat_type || 'daily'}
                    </span>
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeColor(entry.schedule_status)}`}
                  >
                    {entry.schedule_status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                  <div>
                    Next Trigger:{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-200">
                      {entry.next_trigger_date
                        ? `${entry.next_trigger_date} @ ${entry.next_trigger_time || ''}`
                        : 'None scheduled'}
                    </span>
                  </div>
                  <div>
                    Sound: <span className="text-slate-900 dark:text-slate-200">{entry.sound_name || 'Default'}</span>
                  </div>
                  <div>
                    Last Triggered:{' '}
                    <span>
                      {entry.last_triggered_at
                        ? new Date(entry.last_triggered_at).toLocaleString()
                        : 'Never'}
                    </span>
                  </div>
                  <div>
                    Last Result:{' '}
                    <span className="font-medium text-slate-900 dark:text-slate-200">
                      {entry.last_result || 'Pending'}
                    </span>
                  </div>
                  {entry.level === 'hard' && (
                    <>
                      <div>
                        Full-Screen Launch:{' '}
                        <span className="font-medium text-slate-900 dark:text-slate-200">
                          {entry.last_fs_launch_result || 'Pending'}
                        </span>
                      </div>
                      <div>
                        Screen Awakened:{' '}
                        <span className="font-medium text-slate-900 dark:text-slate-200">
                          {entry.last_triggered_at
                            ? entry.last_screen_woke
                              ? 'Yes'
                              : 'No (Already On / N/A)'
                            : 'N/A'}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {entry.failure_reason && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 text-[11px] text-rose-600 dark:text-rose-300">
                    Issue: {entry.failure_reason}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Recent Native Event Logs */}
      {diag?.logs && diag.logs.length > 0 && (
        <Card className="p-5 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Recent Delivery Events (Local Native Ring Buffer)
          </h3>
          <div className="space-y-1 max-h-48 overflow-y-auto text-[11px] font-mono">
            {diag.logs.map((l, idx) => (
              <div
                key={`${l.event_time}-${idx}`}
                className="flex flex-wrap items-center gap-2 py-1 border-b border-slate-200/50 dark:border-slate-800/60"
              >
                <span className="text-slate-400">
                  {new Date(l.event_time).toLocaleTimeString()}
                </span>
                <span className="text-violet-500 font-semibold">[{l.event_type}]</span>
                <span className="text-slate-700 dark:text-slate-300">{l.status}</span>
                {l.detail && <span className="text-slate-500">{l.detail}</span>}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

