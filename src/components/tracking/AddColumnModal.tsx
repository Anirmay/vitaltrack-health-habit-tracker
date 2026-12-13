import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import {
  ColumnReminderSettingsSection,
  type ColumnReminderConfig,
  EMPTY_COLUMN_REMINDER_CONFIG,
} from './ColumnReminderSettingsSection';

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
  onCreate: (
    input: {
      name: string;
      color: string;
    } & ColumnReminderConfig,
  ) => Promise<void>;
}

export function AddColumnModal({ open, onClose, onCreate }: AddColumnModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#10b981');
  const [reminderCfg, setReminderCfg] = useState<ColumnReminderConfig>({
    ...EMPTY_COLUMN_REMINDER_CONFIG,
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        color,
        ...reminderCfg,
        notificationEnabled: Boolean(reminderCfg.notificationEnabled && reminderCfg.reminderTime),
      });
      setName('');
      setReminderCfg({ ...EMPTY_COLUMN_REMINDER_CONFIG });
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

        <ColumnReminderSettingsSection
          title={name || 'New Column'}
          value={reminderCfg}
          onChange={(patch) => setReminderCfg((prev) => ({ ...prev, ...patch }))}
        />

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
