import React, { useState } from 'react';
import { Bell, BellOff, Trash2, Archive, ArrowLeft, ArrowRight, ShieldAlert } from 'lucide-react';
import type { NotificationLevel, TrackingColumn } from '../../types';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SoundSelector } from '../reminders/SoundWallpaperSelectors';

const COLOR_SWATCHES = [
  '#8b5cf6',
  '#3b82f6',
  '#10b981',
  '#06b6d4',
  '#f59e0b',
  '#ec4899',
  '#ef4444',
  '#6366f1',
];

interface ColumnSettingsModalProps {
  open: boolean;
  column: TrackingColumn | null;
  columnIndex: number;
  totalColumns: number;
  canArchiveOrDelete: boolean;
  onClose: () => void;
  onSave: (
    columnId: string,
    updates: {
      name: string;
      color: string;
      reminderTime: string | null;
      notificationEnabled: boolean;
      notificationLevel: NotificationLevel;
      soundUri: string | null;
      soundName: string | null;
      playInSilent?: boolean | null;
    },
  ) => Promise<void>;
  onMove: (columnId: string, direction: 'left' | 'right') => Promise<void>;
  onArchive: (columnId: string) => Promise<void>;
  onDelete: (columnId: string) => Promise<void>;
}

export function ColumnSettingsModal({
  open,
  column,
  columnIndex,
  totalColumns,
  canArchiveOrDelete,
  onClose,
  onSave,
  onMove,
  onArchive,
  onDelete,
}: ColumnSettingsModalProps) {
  const [name, setName] = useState(column?.name || '');
  const [color, setColor] = useState(column?.color || '#8b5cf6');
  const [reminderTime, setReminderTime] = useState(column?.reminderTime || '');
  const [notificationEnabled, setNotificationEnabled] = useState(
    column?.notificationEnabled || false,
  );
  const [notificationLevel, setNotificationLevel] = useState<NotificationLevel>(
    column?.notificationLevel || 'normal',
  );
  const [soundUri, setSoundUri] = useState<string | null>(column?.soundUri ?? null);
  const [soundName, setSoundName] = useState<string | null>(column?.soundName ?? null);
  const [playInSilent, setPlayInSilent] = useState<boolean | null>(column?.playInSilent ?? null);
  const [saving, setSaving] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'archive' | 'delete' | null>(null);

  React.useEffect(() => {
    if (column) {
      setName(column.name);
      setColor(column.color);
      setReminderTime(column.reminderTime || '');
      setNotificationEnabled(column.notificationEnabled);
      setNotificationLevel(column.notificationLevel || 'normal');
      setSoundUri(column.soundUri ?? null);
      setSoundName(column.soundName ?? null);
      setPlayInSilent(column.playInSilent ?? null);
    }
  }, [column]);

  if (!column) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSave(column.id, {
        name: name.trim(),
        color,
        reminderTime: reminderTime || null,
        notificationEnabled: Boolean(notificationEnabled && reminderTime),
        notificationLevel,
        soundUri,
        soundName,
        playInSilent,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Column Settings"
        subtitle={`Configure ${column.name} display and daily reminder`}
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          <Input
            label="Column Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={48}
            required
          />

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Indicator Color
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  className={`h-7 w-7 rounded-full transition-transform ${
                    color.toLowerCase() === swatch.toLowerCase()
                      ? 'ring-2 ring-offset-2 ring-violet-500 ring-offset-white dark:ring-offset-[#0d111a] scale-110'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Select color ${swatch}`}
                />
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/70 dark:bg-[#111724]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {notificationEnabled && reminderTime ? (
                  <Bell className="h-4 w-4 text-violet-500" />
                ) : (
                  <BellOff className="h-4 w-4 text-slate-400" />
                )}
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Daily Reminder
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {reminderTime
                      ? 'Notifies daily if task is not yet completed'
                      : 'Select a reminder time to enable'}
                  </div>
                </div>
              </div>
              <Switch
                checked={notificationEnabled}
                onChange={(val) => setNotificationEnabled(val)}
                disabled={!reminderTime}
                label="Enable daily reminder"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="time"
                value={reminderTime}
                onChange={(e) => {
                  const val = e.target.value;
                  setReminderTime(val);
                  if (val && !notificationEnabled) setNotificationEnabled(true);
                  if (!val) setNotificationEnabled(false);
                }}
                className="flex-1 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/60"
              />
              {reminderTime && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReminderTime('');
                    setNotificationEnabled(false);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNotificationLevel('normal')}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  notificationLevel === 'normal'
                    ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                Normal Reminder
              </button>
              <button
                type="button"
                onClick={() => setNotificationLevel('hard')}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                  notificationLevel === 'hard'
                    ? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Hard Reminder
              </button>
            </div>

            <SoundSelector
              label={notificationLevel === 'hard' ? 'Alarm Sound' : 'Notification Sound'}
              level={notificationLevel}
              valueUri={soundUri}
              valueName={soundName}
              allowInheritDefault
              playInSilent={Boolean(playInSilent)}
              onChange={(uri, sName) => {
                setSoundUri(uri);
                setSoundName(sName);
              }}
            />

            <div className="space-y-1.5 pt-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Play Sound in Silent or Vibrate Mode
              </label>
              <select
                value={playInSilent == null ? 'inherit' : playInSilent ? 'on' : 'off'}
                onChange={(e) => {
                  const v = e.target.value;
                  setPlayInSilent(v === 'inherit' ? null : v === 'on');
                }}
                className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="inherit">Use Global Setting ({notificationLevel === 'hard' ? 'Hard' : 'Normal'})</option>
                <option value="on">Always Play Sound in Silent / Vibrate</option>
                <option value="off">Respect Phone Sound Mode</option>
              </select>
            </div>
          </div>

          {totalColumns > 1 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Column Display Order ({columnIndex + 1} of {totalColumns})
              </label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={columnIndex <= 0}
                  onClick={() => onMove(column.id, 'left')}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Move Left</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  disabled={columnIndex >= totalColumns - 1}
                  onClick={() => onMove(column.id, 'right')}
                >
                  <span>Move Right</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {canArchiveOrDelete && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => setConfirmMode('archive')}
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Archive</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex-1 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10"
                onClick={() => setConfirmMode('delete')}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmMode === 'archive'}
        onClose={() => setConfirmMode(null)}
        onConfirm={async () => {
          setSaving(true);
          try {
            await onArchive(column.id);
            setConfirmMode(null);
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        title={`Archive "${column.name}"?`}
        message="Archiving hides this column from today and future months while preserving all past historical records."
        confirmLabel="Archive Column"
        variant="primary"
        loading={saving}
      />

      <ConfirmDialog
        open={confirmMode === 'delete'}
        onClose={() => setConfirmMode(null)}
        onConfirm={async () => {
          setSaving(true);
          try {
            await onDelete(column.id);
            setConfirmMode(null);
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        title={`Permanently delete "${column.name}"?`}
        message="This will permanently delete this column and all of its historical tracking records across every month. Consider archiving instead."
        confirmLabel="Delete Permanently"
        variant="danger"
        loading={saving}
      />
    </>
  );
}
