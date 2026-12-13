import React, { useState } from 'react';
import { Trash2, Archive, ArrowLeft, ArrowRight } from 'lucide-react';
import type { TrackingColumn } from '../../types';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import {
  ColumnReminderSettingsSection,
  type ColumnReminderConfig,
  EMPTY_COLUMN_REMINDER_CONFIG,
} from './ColumnReminderSettingsSection';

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
    } & ColumnReminderConfig,
  ) => Promise<void>;
  onMove: (columnId: string, direction: 'left' | 'right') => Promise<void>;
  onArchive: (columnId: string) => Promise<void>;
  onDelete: (columnId: string) => Promise<void>;
}

function columnToReminderConfig(column: TrackingColumn | null): ColumnReminderConfig {
  if (!column) return { ...EMPTY_COLUMN_REMINDER_CONFIG };
  return {
    reminderTime: column.reminderTime || null,
    notificationEnabled: Boolean(column.notificationEnabled),
    notificationLevel: column.notificationLevel || 'normal',
    soundUri: column.soundUri ?? null,
    soundName: column.soundName ?? null,
    playInSilent: column.playInSilent ?? null,
    vibrationEnabled: column.vibrationEnabled ?? null,
    ringingDurationSec: column.ringingDurationSec ?? null,
    snoozeMinutes: column.snoozeMinutes ?? null,
    wallpaperType: column.wallpaperType ?? null,
    wallpaperValue: column.wallpaperValue ?? null,
    wallpaperBrightness: column.wallpaperBrightness ?? null,
    wallpaperBlur: column.wallpaperBlur ?? null,
    wallpaperOverlay: column.wallpaperOverlay ?? null,
  };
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
  const [reminderCfg, setReminderCfg] = useState<ColumnReminderConfig>(() =>
    columnToReminderConfig(column),
  );
  const [saving, setSaving] = useState(false);
  const [confirmMode, setConfirmMode] = useState<'archive' | 'delete' | null>(null);

  React.useEffect(() => {
    if (column) {
      setName(column.name);
      setColor(column.color);
      setReminderCfg(columnToReminderConfig(column));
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
        ...reminderCfg,
        notificationEnabled: Boolean(reminderCfg.notificationEnabled && reminderCfg.reminderTime),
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

          <ColumnReminderSettingsSection
            title={name || column.name}
            value={reminderCfg}
            onChange={(patch) => setReminderCfg((prev) => ({ ...prev, ...patch }))}
          />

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
