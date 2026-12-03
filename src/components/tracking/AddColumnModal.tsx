import React, { useState } from 'react';
import { Bell, Plus, ShieldAlert } from 'lucide-react';
import type { NotificationLevel } from '../../types';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';
import { SoundSelector } from '../reminders/SoundWallpaperSelectors';

const COLOR_SWATCHES = [
  '#8b5cf6',
  '#10b981',
  '#3b82f6',
  '#06b6d4',
  '#f59e0b',
  '#ec4899',
  '#ef4444',
];

interface AddColumnModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    color: string;
    reminderTime: string | null;
    notificationEnabled: boolean;
    notificationLevel: NotificationLevel;
    soundUri: string | null;
    soundName: string | null;
  }) => Promise<void>;
}

export function AddColumnModal({ open, onClose, onCreate }: AddColumnModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#10b981');
  const [reminderTime, setReminderTime] = useState('');
  const [notificationEnabled, setNotificationEnabled] = useState(false);
  const [notificationLevel, setNotificationLevel] = useState<NotificationLevel>('normal');
  const [soundUri, setSoundUri] = useState<string | null>(null);
  const [soundName, setSoundName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        color,
        reminderTime: reminderTime || null,
        notificationEnabled: Boolean(notificationEnabled && reminderTime),
        notificationLevel,
        soundUri,
        soundName,
      });
      setName('');
      setReminderTime('');
      setNotificationEnabled(false);
      setNotificationLevel('normal');
      setSoundUri(null);
      setSoundName(null);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Food / Protein Column"
      subtitle="Add a protein-rich food to track daily (e.g., Soya Bean, Egg, Milk, Chicken)"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Food / Protein Name"
          placeholder="e.g., Soya Bean, Boiled Eggs, Greek Yogurt"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={48}
          autoFocus
          required
        />

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Badge Color
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            {COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setColor(swatch)}
                className={`h-7 w-7 rounded-full transition-transform ${
                  color === swatch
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
            <div className="flex items-center gap-2 text-sm font-medium">
              <Bell className="h-4 w-4 text-violet-500" />
              <span>Optional Daily Reminder</span>
            </div>
            <Switch
              checked={notificationEnabled}
              onChange={setNotificationEnabled}
              disabled={!reminderTime}
            />
          </div>
          <input
            type="time"
            value={reminderTime}
            onChange={(e) => {
              const v = e.target.value;
              setReminderTime(v);
              if (v) setNotificationEnabled(true);
              else setNotificationEnabled(false);
            }}
            className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d111a] px-3 text-sm text-slate-900 dark:text-slate-100"
          />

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
              Normal Notification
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
            label={notificationLevel === 'hard' ? 'Custom Alarm Sound' : 'Custom Notification Sound'}
            level={notificationLevel}
            valueUri={soundUri}
            valueName={soundName}
            allowInheritDefault
            onChange={(uri, sName) => {
              setSoundUri(uri);
              setSoundName(sName);
            }}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            <Plus className="h-4 w-4" />
            <span>Add Column</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
