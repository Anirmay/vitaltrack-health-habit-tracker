import React, { useEffect, useState } from 'react';
import { Bell, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { ExtendedPreferences, NotificationLevel } from '../../types';
import { DEFAULT_EXTENDED_PREFS } from '../../types';
import { getExtendedPreferences } from '../../utils/localDb';
import {
  SoundSelector,
  WallpaperAppearanceEditor,
} from '../reminders/SoundWallpaperSelectors';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';

export interface ColumnReminderConfig {
  reminderTime: string | null;
  notificationEnabled: boolean;
  notificationLevel: NotificationLevel;
  soundUri: string | null;
  soundName: string | null;
  playInSilent: boolean | null;
  vibrationEnabled: boolean | null;
  ringingDurationSec: number | null;
  snoozeMinutes: number | null;
  wallpaperType: 'gradient' | 'solid' | 'image' | null;
  wallpaperValue: string | null;
  wallpaperBrightness: number | null;
  wallpaperBlur: number | null;
  wallpaperOverlay: number | null;
}

export const EMPTY_COLUMN_REMINDER_CONFIG: ColumnReminderConfig = {
  reminderTime: null,
  notificationEnabled: false,
  notificationLevel: 'normal',
  soundUri: null,
  soundName: null,
  playInSilent: null,
  vibrationEnabled: null,
  ringingDurationSec: null,
  snoozeMinutes: null,
  wallpaperType: null,
  wallpaperValue: null,
  wallpaperBrightness: null,
  wallpaperBlur: null,
  wallpaperOverlay: null,
};

function formatPreviewTime(hhmm: string | null): string {
  if (!hhmm || !hhmm.includes(':')) return '09:00 AM';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

interface ColumnReminderSettingsSectionProps {
  title: string;
  value: ColumnReminderConfig;
  onChange: (patch: Partial<ColumnReminderConfig>) => void;
}

export function ColumnReminderSettingsSection({
  title,
  value,
  onChange,
}: ColumnReminderSettingsSectionProps) {
  const { user } = useAuth();
  const [globalPrefs, setGlobalPrefs] = useState<ExtendedPreferences>(DEFAULT_EXTENDED_PREFS);

  useEffect(() => {
    if (!user?.id) return;
    getExtendedPreferences(user.id)
      .then((p) => setGlobalPrefs(p))
      .catch(() => {});
  }, [user?.id]);

  const effectivePlayInSilent =
    value.playInSilent ??
    (value.notificationLevel === 'hard'
      ? globalPrefs.hardPlayInSilent
      : globalPrefs.normalPlayInSilent);

  const effectiveVibrate = value.vibrationEnabled ?? globalPrefs.vibrationEnabled;
  const usingGlobalWallpaper = !value.wallpaperType && !value.wallpaperValue;

  const wallpaperPrefsValue = {
    wallpaperType: value.wallpaperType || globalPrefs.wallpaperType,
    wallpaperValue: value.wallpaperValue || globalPrefs.wallpaperValue,
    wallpaperBrightness: value.wallpaperBrightness ?? globalPrefs.wallpaperBrightness,
    wallpaperBlur: value.wallpaperBlur ?? globalPrefs.wallpaperBlur,
    wallpaperOverlay: value.wallpaperOverlay ?? globalPrefs.wallpaperOverlay,
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/70 dark:bg-[#111724]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-violet-500 shrink-0" />
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Daily Reminder
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {value.notificationEnabled && value.reminderTime
                ? `Scheduled daily at ${formatPreviewTime(value.reminderTime)} if not yet completed`
                : 'Off — tap switch to configure reminder schedule & alarm options'}
            </div>
          </div>
        </div>
        <Switch
          checked={value.notificationEnabled}
          onChange={(enabled) => {
            if (enabled) {
              onChange({
                notificationEnabled: true,
                reminderTime: value.reminderTime || '09:00',
              });
            } else {
              onChange({ notificationEnabled: false });
            }
          }}
          label="Enable daily reminder"
        />
      </div>

      {value.notificationEnabled && (
        <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          {/* Reminder Time */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Reminder Time
            </label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={value.reminderTime || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange({
                    reminderTime: val || null,
                    notificationEnabled: Boolean(val),
                  });
                }}
                className="flex-1 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/60"
              />
              {value.reminderTime && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onChange({
                      reminderTime: null,
                      notificationEnabled: false,
                    })
                  }
                >
                  Clear
                </Button>
              )}
            </div>
          </div>

          {/* Reminder Level */}
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Reminder Level
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChange({ notificationLevel: 'normal' })}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  value.notificationLevel === 'normal'
                    ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                Normal Reminder
              </button>
              <button
                type="button"
                onClick={() => onChange({ notificationLevel: 'hard' })}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                  value.notificationLevel === 'hard'
                    ? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Hard Reminder
              </button>
            </div>
          </div>

          {/* Separated Sound Selector + Preview */}
          <SoundSelector
            label={value.notificationLevel === 'hard' ? 'Alarm Sound' : 'Notification Sound'}
            level={value.notificationLevel}
            valueUri={value.soundUri}
            valueName={value.soundName}
            allowInheritDefault
            volume={globalPrefs.reminderVolume}
            vibrationEnabled={effectiveVibrate}
            vibrationPattern={globalPrefs.vibrationPattern}
            playInSilent={effectivePlayInSilent}
            onChange={(uri, sName) => onChange({ soundUri: uri, soundName: sName })}
          />

          {/* Silent / Vibrate + Vibration overrides */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Play Sound in Silent or Vibrate
              </label>
              <select
                value={value.playInSilent == null ? 'inherit' : value.playInSilent ? 'on' : 'off'}
                onChange={(e) => {
                  const v = e.target.value;
                  onChange({ playInSilent: v === 'inherit' ? null : v === 'on' });
                }}
                className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="inherit">
                  Use Global Default ({value.notificationLevel === 'hard' ? (globalPrefs.hardPlayInSilent ? 'On' : 'Off') : (globalPrefs.normalPlayInSilent ? 'On' : 'Off')})
                </option>
                <option value="on">Always Play Sound in Silent / Vibrate</option>
                <option value="off">Respect Phone Sound Mode</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Vibration
              </label>
              <select
                value={value.vibrationEnabled == null ? 'inherit' : value.vibrationEnabled ? 'on' : 'off'}
                onChange={(e) => {
                  const v = e.target.value;
                  onChange({ vibrationEnabled: v === 'inherit' ? null : v === 'on' });
                }}
                className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="inherit">
                  Use Global Default ({globalPrefs.vibrationEnabled ? 'On' : 'Off'})
                </option>
                <option value="on">Vibrate on Reminder</option>
                <option value="off">No Vibration</option>
              </select>
            </div>
          </div>

          {/* Ringing Duration & Snooze Duration overrides */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Ringing Duration
              </label>
              <select
                value={value.ringingDurationSec == null ? 'inherit' : String(value.ringingDurationSec)}
                onChange={(e) => {
                  const v = e.target.value;
                  onChange({ ringingDurationSec: v === 'inherit' ? null : Number(v) });
                }}
                className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="inherit">
                  Use Global Default ({globalPrefs.ringingDurationSec}s)
                </option>
                <option value="15">15 seconds</option>
                <option value="30">30 seconds</option>
                <option value="45">45 seconds</option>
                <option value="60">60 seconds</option>
                <option value="90">90 seconds</option>
                <option value="120">2 minutes</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Default Snooze Duration
              </label>
              <select
                value={value.snoozeMinutes == null ? 'inherit' : String(value.snoozeMinutes)}
                onChange={(e) => {
                  const v = e.target.value;
                  onChange({ snoozeMinutes: v === 'inherit' ? null : Number(v) });
                }}
                className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="inherit">
                  Use Global Default ({globalPrefs.defaultSnoozeMinutes}m)
                </option>
                <option value="1">1 minute</option>
                <option value="5">5 minutes</option>
                <option value="10">10 minutes</option>
                <option value="15">15 minutes</option>
                <option value="20">20 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
                <option value="60">60 minutes</option>
              </select>
            </div>
          </div>

          {/* Hard Reminder Custom Wallpaper + Gallery + Preview */}
          {value.notificationLevel === 'hard' && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Full-Screen Alarm Wallpaper & Appearance
              </div>
              <WallpaperAppearanceEditor
                prefs={wallpaperPrefsValue}
                allowUseGlobal
                usingGlobal={usingGlobalWallpaper}
                previewTitle={title || 'Daily Task'}
                previewTime={formatPreviewTime(value.reminderTime)}
                onUseGlobalChange={(useGlobal) => {
                  if (useGlobal) {
                    onChange({
                      wallpaperType: null,
                      wallpaperValue: null,
                      wallpaperBrightness: null,
                      wallpaperBlur: null,
                      wallpaperOverlay: null,
                    });
                  } else {
                    onChange({
                      wallpaperType: globalPrefs.wallpaperType,
                      wallpaperValue: globalPrefs.wallpaperValue,
                      wallpaperBrightness: globalPrefs.wallpaperBrightness,
                      wallpaperBlur: globalPrefs.wallpaperBlur,
                      wallpaperOverlay: globalPrefs.wallpaperOverlay,
                    });
                  }
                }}
                onChange={(wpPatch) => onChange(wpPatch)}
                onReset={() =>
                  onChange({
                    wallpaperType: null,
                    wallpaperValue: null,
                    wallpaperBrightness: null,
                    wallpaperBlur: null,
                    wallpaperOverlay: null,
                  })
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
