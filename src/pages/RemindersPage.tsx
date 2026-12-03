import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Plus,
  Check,
  X,
  Clock,
  Calendar,
  Repeat,
  Pencil,
  Trash2,
  ShieldAlert,
  Volume2,
  Vibrate,
  Image as ImageIcon,
  CalendarDays,
  AlertTriangle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useClock } from '../context/ClockContext';
import {
  type ExtendedPreferences,
  type NotificationLevel,
  type ReminderItem,
  type ReminderOccurrence,
  type RepeatType,
} from '../types';
import {
  generateUuid,
  getExtendedPreferences,
  listOccurrencesLocal,
  listRemindersLocal,
  upsertOccurrenceLocal,
  upsertReminderLocal,
} from '../utils/localDb';
import {
  getLocalReminderDiagnostics,
  openFullScreenIntentSettings,
  syncAndroidLocalReminders,
} from '../utils/localReminders';
import { formatDisplayDate } from '../utils/date';
import {
  SoundSelector,
  WallpaperAppearanceEditor,
  type WallpaperConfigValue,
} from '../components/reminders/SoundWallpaperSelectors';
import { CalendarDatePickerModal } from '../components/reminders/CalendarDatePickerModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useRegisterBackHandler } from '../utils/backNavigation';
import { isNativeCapacitor } from '../utils/api';

type ReminderTab = 'upcoming' | 'completed' | 'missed' | 'dismissed' | 'all';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const REPEAT_LABELS: Record<RepeatType, string> = {
  once: 'Once',
  daily: 'Daily',
  weekdays: 'Selected Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
  custom: 'Custom Interval',
  dates: 'Select Dates from Calendar',
};

function formatTime12Or24(hhmm: string, fmt: '12h' | '24h'): string {
  if (fmt === '24h') return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${ampm}`;
}

export function isDateDueForReminder(rem: ReminderItem, dateStr: string): boolean {
  if (rem.repeatType === 'dates') {
    return (rem.repeatDates || []).includes(dateStr);
  }
  if (dateStr < rem.startDate) return false;
  if (rem.repeatUntilDate && dateStr > rem.repeatUntilDate) return false;
  if (rem.repeatType === 'once') return dateStr === rem.startDate;
  if (rem.repeatType === 'daily') return true;

  const [sy, sm, sd] = rem.startDate.split('-').map(Number);
  const [ty, tm, td] = dateStr.split('-').map(Number);
  const sDate = new Date(Date.UTC(sy, sm - 1, sd));
  const tDate = new Date(Date.UTC(ty, tm - 1, td));
  const diffDays = Math.round((tDate.getTime() - sDate.getTime()) / 86_400_000);

  if (rem.repeatType === 'weekdays') {
    const allowed = rem.repeatWeekdays || [];
    return allowed.includes(tDate.getUTCDay());
  }
  if (rem.repeatType === 'weekly') {
    return diffDays % 7 === 0;
  }
  if (rem.repeatType === 'custom') {
    const step = Math.max(1, rem.repeatIntervalDays || 1);
    return diffDays % step === 0;
  }
  if (rem.repeatType === 'monthly') {
    const maxDom = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    return td === Math.min(sd, maxDom);
  }
  if (rem.repeatType === 'yearly') {
    const maxDom = new Date(Date.UTC(ty, sm, 0)).getUTCDate();
    return tm === sm && td === Math.min(sd, maxDom);
  }
  return false;
}

export function computeReminderStatusForToday(
  rem: ReminderItem,
  today: string,
  nowHhmm: string,
  occurrences: ReminderOccurrence[],
): 'upcoming' | 'completed' | 'missed' | 'dismissed' | 'disabled' {
  if (!rem.enabled) return 'disabled';
  const todayOcc = occurrences.find(
    (o) => o.sourceType === 'reminder' && o.sourceId === rem.id && o.scheduledDate === today,
  );
  if (todayOcc?.status === 'completed') return 'completed';
  if (todayOcc?.status === 'dismissed') return 'dismissed';

  const dueToday = isDateDueForReminder(rem, today);
  if (dueToday && rem.reminderTime < nowHhmm && todayOcc?.status !== 'snoozed') {
    return 'missed';
  }
  if (rem.repeatType === 'once' && rem.startDate < today && !todayOcc) {
    const anyDone = occurrences.find(
      (o) => o.sourceId === rem.id && (o.status === 'completed' || o.status === 'dismissed'),
    );
    return anyDone ? (anyDone.status === 'completed' ? 'completed' : 'dismissed') : 'missed';
  }
  if (rem.repeatType === 'dates') {
    const sorted = [...(rem.repeatDates || [])].sort();
    const hasFuture = sorted.some((d) => {
      if (d < today) return false;
      if (d === today && rem.reminderTime < nowHhmm) return false;
      const occ = occurrences.find((o) => o.sourceId === rem.id && o.scheduledDate === d);
      return !occ || (occ.status !== 'completed' && occ.status !== 'dismissed');
    });
    if (hasFuture) return 'upcoming';
    if (sorted.length > 0) {
      const last = sorted[sorted.length - 1];
      const occ = occurrences.find((o) => o.sourceId === rem.id && o.scheduledDate === last);
      if (occ?.status === 'completed') return 'completed';
      if (occ?.status === 'dismissed') return 'dismissed';
      return 'missed';
    }
  }
  return 'upcoming';
}

function getNextTargetDateForAction(
  rem: ReminderItem,
  today: string,
  occurrences: ReminderOccurrence[],
): string {
  if (rem.repeatType === 'once') return rem.startDate;
  if (rem.repeatType === 'dates') {
    const sorted = [...(rem.repeatDates || [])].sort();
    if (sorted.includes(today)) return today;
    const nextFuture = sorted.find((d) => {
      if (d < today) return false;
      const occ = occurrences.find((o) => o.sourceId === rem.id && o.scheduledDate === d);
      return !occ || (occ.status !== 'completed' && occ.status !== 'dismissed');
    });
    return nextFuture || sorted[sorted.length - 1] || today;
  }
  return today;
}

export function RemindersPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { clock } = useClock();
  const navigate = useNavigate();

  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [occurrences, setOccurrences] = useState<ReminderOccurrence[]>([]);
  const [extPrefs, setExtPrefs] = useState<ExtendedPreferences | null>(null);
  const [tab, setTab] = useState<ReminderTab>('upcoming');
  const [editing, setEditing] = useState<ReminderItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [fullScreenMissing, setFullScreenMissing] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    const [rems, occs, prefs, diag] = await Promise.all([
      listRemindersLocal(user.id),
      listOccurrencesLocal(user.id),
      getExtendedPreferences(user.id),
      isNativeCapacitor() ? getLocalReminderDiagnostics() : Promise.resolve(null),
    ]);
    setReminders(rems);
    setOccurrences(occs);
    setExtPrefs(prefs);
    if (diag?.supported) {
      setFullScreenMissing(!diag.fullScreenIntentGranted);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
    const onSynced = () => void loadData();
    window.addEventListener('vitaltrack:synced', onSynced);
    return () => window.removeEventListener('vitaltrack:synced', onSynced);
  }, [loadData]);

  const enriched = useMemo(() => {
    return reminders.map((r) => ({
      reminder: r,
      status: computeReminderStatusForToday(r, clock.dateStr, clock.hhmm, occurrences),
    }));
  }, [reminders, clock.dateStr, clock.hhmm, occurrences]);

  const filtered = useMemo(() => {
    if (tab === 'all') return enriched;
    return enriched.filter((e) => e.status === tab);
  }, [enriched, tab]);

  const handleToggleEnabled = async (r: ReminderItem) => {
    if (!user) return;
    await upsertReminderLocal(user.id, { ...r, enabled: !r.enabled }, true);
    await syncAndroidLocalReminders(user.id, true);
    await loadData();
  };

  const handleActionOccurrence = async (
    r: ReminderItem,
    action: 'completed' | 'dismissed',
  ) => {
    if (!user) return;
    const targetDate = getNextTargetDateForAction(r, clock.dateStr, occurrences);
    await upsertOccurrenceLocal(
      user.id,
      {
        sourceType: 'reminder',
        sourceId: r.id,
        category: null,
        scheduledDate: targetDate,
        scheduledTime: r.reminderTime,
        status: action,
        snoozeUntil: null,
        actionAt: new Date().toISOString(),
      },
      true,
    );
    await syncAndroidLocalReminders(user.id, true);
    await loadData();
    showToast(
      action === 'completed' ? `Completed "${r.title}"` : `Dismissed "${r.title}"`,
      action === 'completed' ? 'success' : 'info',
    );
  };

  const handleDelete = async (r: ReminderItem) => {
    if (!user) return;
    await upsertReminderLocal(user.id, { ...r, enabled: false, isDeleted: true }, true);
    await syncAndroidLocalReminders(user.id, true);
    await loadData();
    showToast(`Deleted "${r.title}"`, 'info');
  };

  const openCreateModal = () => {
    setEditing({
      id: generateUuid(),
      title: '',
      description: null,
      startDate: clock.dateStr,
      reminderTime: '09:00',
      notificationLevel: extPrefs?.defaultNotificationLevel || 'normal',
      repeatType: 'daily',
      repeatWeekdays: [1, 2, 3, 4, 5],
      repeatDates: [clock.dateStr],
      repeatIntervalDays: 2,
      repeatUntilDate: null,
      soundUri: null,
      soundName: null,
      vibrationEnabled: true,
      playInSilent: null,
      wallpaperType: null,
      wallpaperValue: null,
      wallpaperBrightness: null,
      wallpaperBlur: null,
      wallpaperOverlay: null,
      enabled: true,
      isDeleted: false,
      updatedAt: new Date().toISOString(),
    });
    setModalOpen(true);
  };

  const handleSaveReminder = async (saved: ReminderItem) => {
    if (!user) return;
    await upsertReminderLocal(user.id, saved, true);
    await syncAndroidLocalReminders(user.id, true);
    setModalOpen(false);
    setEditing(null);
    await loadData();
    showToast('Reminder saved offline & scheduled.', 'success');
  };

  const counts = useMemo(() => {
    const c = { upcoming: 0, completed: 0, missed: 0, dismissed: 0, all: enriched.length };
    for (const item of enriched) {
      if (item.status === 'upcoming') c.upcoming++;
      else if (item.status === 'completed') c.completed++;
      else if (item.status === 'missed') c.missed++;
      else if (item.status === 'dismissed') c.dismissed++;
    }
    return c;
  }, [enriched]);

  const hasHardReminders = reminders.some((r) => r.enabled && r.notificationLevel === 'hard');

  if (!user) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-violet-600/20">
              <Bell className="h-5 w-5" />
            </span>
            Reminders
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Independent offline alarms stored locally — works without internet connectivity.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white px-4 py-2.5 text-sm font-semibold shadow-lg shadow-violet-600/25 transition-all"
        >
          <Plus className="h-4 w-4" />
          <span>New Reminder</span>
        </button>
      </div>

      {fullScreenMissing && hasHardReminders && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 dark:text-slate-200 space-y-0.5">
              <div className="font-bold">Full-Screen Lock Permission Needed for Hard Reminders</div>
              <p className="opacity-85">
                Android restricts automatic full-screen alarms on lock screen until "Full-Screen Intent" is enabled for VitalTrack. Until granted, Hard reminders show an urgent heads-up alarm banner.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void openFullScreenIntentSettings()}
              className="rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950"
            >
              Grant Permission
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings/diagnostics')}
              className="rounded-xl border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              Diagnostics
            </button>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['upcoming', 'Upcoming'],
            ['completed', 'Completed'],
            ['missed', 'Missed'],
            ['dismissed', 'Dismissed'],
            ['all', 'All'],
          ] as [ReminderTab, string][]
        ).map(([key, label]) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'bg-violet-600 text-white shadow-md shadow-violet-600/25'
                  : 'bg-white dark:bg-[#0e1422] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              {label} ({counts[key]})
            </button>
          );
        })}
      </div>

      {/* Reminder Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#0e1422]/60 p-10 text-center">
          <Bell className="h-10 w-10 text-slate-400 mx-auto mb-3" />
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            No {tab === 'all' ? '' : tab} reminders
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Create custom reminders for medicine, hydration, meetings, study, or anything outside meals, protein, and exercise.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Your First Reminder
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map(({ reminder: r, status }) => (
            <div
              key={r.id}
              className={`rounded-2xl border p-4 sm:p-5 bg-white dark:bg-[#0e1422] transition-all ${
                r.enabled
                  ? 'border-slate-200 dark:border-slate-800 shadow-sm'
                  : 'border-slate-200/60 dark:border-slate-800/50 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {r.title}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        r.notificationLevel === 'hard'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30'
                          : 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30'
                      }`}
                    >
                      {r.notificationLevel === 'hard' && <ShieldAlert className="h-3 w-3" />}
                      {r.notificationLevel}
                    </span>

                    {status === 'completed' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                        ✓ Completed
                      </span>
                    )}
                    {status === 'dismissed' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-300">
                        ✗ Dismissed
                      </span>
                    )}
                    {status === 'missed' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                        Missed
                      </span>
                    )}
                  </div>

                  {r.description && (
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {r.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1.5 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-violet-600 dark:text-violet-400">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTime12Or24(r.reminderTime, user.timeFormat)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {r.repeatType === 'dates'
                        ? `${r.repeatDates?.length || 0} custom date${(r.repeatDates?.length || 0) === 1 ? '' : 's'}`
                        : formatDisplayDate(r.startDate, user.dateFormat)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Repeat className="h-3.5 w-3.5" />
                      {r.repeatType === 'weekdays' && r.repeatWeekdays
                        ? r.repeatWeekdays.map((d) => WEEKDAY_LABELS[d]).join(', ')
                        : r.repeatType === 'custom'
                          ? `Every ${r.repeatIntervalDays || 1}d`
                          : REPEAT_LABELS[r.repeatType]}
                      {r.repeatUntilDate && r.repeatType !== 'dates' && r.repeatType !== 'once'
                        ? ` until ${formatDisplayDate(r.repeatUntilDate, user.dateFormat)}`
                        : ''}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleEnabled(r)}
                  role="switch"
                  aria-checked={r.enabled}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                    r.enabled ? 'bg-violet-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                  title={r.enabled ? 'Disable reminder' : 'Enable reminder'}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      r.enabled ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleActionOccurrence(r, 'completed')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Complete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleActionOccurrence(r, 'dismissed')}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Dismiss</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(r);
                      setModalOpen(true);
                    }}
                    className="rounded-lg p-2 text-slate-500 hover:text-violet-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    aria-label={`Edit ${r.title}`}
                    title="Edit / Reschedule"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(r)}
                    className="rounded-lg p-2 text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    aria-label={`Delete ${r.title}`}
                    title="Delete Reminder"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && editing && (
        <ReminderEditorModal
          initial={editing}
          todayStr={clock.dateStr}
          extPrefs={extPrefs}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
          onSave={handleSaveReminder}
        />
      )}
    </div>
  );
}

function ReminderEditorModal({
  initial,
  todayStr,
  extPrefs,
  onClose,
  onSave,
}: {
  initial: ReminderItem;
  todayStr: string;
  extPrefs: ExtendedPreferences | null;
  onClose: () => void;
  onSave: (item: ReminderItem) => void;
}) {
  const [form, setForm] = useState<ReminderItem>(initial);
  const [repeatForever, setRepeatForever] = useState(!initial.repeatUntilDate);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [error, setError] = useState('');

  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(initial),
    [form, initial],
  );

  const attemptClose = useCallback(() => {
    if (isDirty) {
      setDiscardConfirmOpen(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose]);

  useRegisterBackHandler(true, attemptClose);

  const toggleWeekday = (dow: number) => {
    const cur = form.repeatWeekdays || [];
    const next = cur.includes(dow) ? cur.filter((d) => d !== dow) : [...cur, dow].sort();
    setForm({ ...form, repeatWeekdays: next.length ? next : [dow] });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('Reminder title is required.');
      return;
    }
    if (form.repeatType === 'dates' && (!form.repeatDates || form.repeatDates.length === 0)) {
      setError('Please select at least one calendar date.');
      return;
    }

    const normalizedDates =
      form.repeatType === 'dates' ? [...new Set(form.repeatDates || [])].sort() : form.repeatDates;

    onSave({
      ...form,
      title: form.title.trim(),
      description: form.description?.trim() || null,
      startDate:
        form.repeatType === 'dates' && normalizedDates?.length
          ? normalizedDates[0]
          : form.startDate,
      repeatDates: normalizedDates || null,
      repeatUntilDate:
        form.repeatType === 'dates' || repeatForever
          ? null
          : form.repeatUntilDate || form.startDate,
    });
  };

  const wallpaperValueForEditor: WallpaperConfigValue = {
    wallpaperType: form.wallpaperType || extPrefs?.wallpaperType || 'gradient',
    wallpaperValue: form.wallpaperValue || extPrefs?.wallpaperValue || 'aurora',
    wallpaperBrightness: form.wallpaperBrightness ?? extPrefs?.wallpaperBrightness ?? 100,
    wallpaperBlur: form.wallpaperBlur ?? extPrefs?.wallpaperBlur ?? 0,
    wallpaperOverlay: form.wallpaperOverlay ?? extPrefs?.wallpaperOverlay ?? 35,
  };

  const EMPTY_DATES: string[] = useMemo(() => [], []);
  const selectedDatesList = form.repeatDates ?? EMPTY_DATES;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 pb-8">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] shadow-2xl my-auto max-h-[84vh] flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {initial.title ? 'Edit Reminder' : 'Create Reminder'}
            </h2>
            <button
              type="button"
              onClick={attemptClose}
              className="rounded-lg p-1.5 text-slate-400 hover:text-slate-200"
              aria-label="Close modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form
            id="reminder-editor-form"
            onSubmit={handleSubmit}
            className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0"
          >
            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-400">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Reminder Title *
              </label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g., Take Vitamin D, Drink Water, Team Sync"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={form.description || ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Optional notes shown inside notification or full-screen alert"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {form.repeatType !== 'dates' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              )}
              <div className={form.repeatType === 'dates' ? 'col-span-2' : ''}>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Reminder Time
                </label>
                <input
                  type="time"
                  value={form.reminderTime}
                  onChange={(e) => setForm({ ...form, reminderTime: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Notification Level */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Notification Level
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['normal', 'Normal Reminder', 'Standard notification with action buttons'],
                    ['hard', 'Hard Reminder', 'Full-screen alarm overlay over lock screen'],
                  ] as [NotificationLevel, string, string][]
                ).map(([lvl, heading, sub]) => {
                  const active = form.notificationLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setForm({ ...form, notificationLevel: lvl })}
                      className={`rounded-xl border p-2.5 text-left transition-all ${
                        active
                          ? lvl === 'hard'
                            ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-200'
                            : 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-200'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div className="text-xs font-bold">{heading}</div>
                      <div className="text-[11px] opacity-80 mt-0.5">{sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Repeat Frequency */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Repeat Frequency
              </label>
              <select
                value={form.repeatType}
                onChange={(e) => {
                  const nextType = e.target.value as RepeatType;
                  setForm({
                    ...form,
                    repeatType: nextType,
                    repeatDates:
                      nextType === 'dates' && (!form.repeatDates || form.repeatDates.length === 0)
                        ? [todayStr]
                        : form.repeatDates,
                  });
                  if (nextType === 'dates') {
                    setCalendarModalOpen(true);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {Object.entries(REPEAT_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              {form.repeatType === 'dates' && (
                <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <CalendarDays className="h-4 w-4 text-violet-500" />
                      <span>
                        {selectedDatesList.length} date
                        {selectedDatesList.length === 1 ? '' : 's'} selected
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCalendarModalOpen(true)}
                      className="rounded-lg bg-violet-600 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Open Calendar Picker
                    </button>
                  </div>
                  {selectedDatesList.length > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {selectedDatesList.slice(0, 5).join(', ')}
                      {selectedDatesList.length > 5
                        ? ` (+${selectedDatesList.length - 5} more)`
                        : ''}
                    </div>
                  )}
                </div>
              )}

              {form.repeatType === 'weekdays' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {WEEKDAY_LABELS.map((lbl, idx) => {
                    const sel = (form.repeatWeekdays || []).includes(idx);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => toggleWeekday(idx)}
                        className={`h-8 w-10 rounded-lg text-xs font-semibold transition-colors ${
                          sel
                            ? 'bg-violet-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              )}

              {form.repeatType === 'custom' && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-xs text-slate-500">Repeat every</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={form.repeatIntervalDays || 2}
                    onChange={(e) =>
                      setForm({ ...form, repeatIntervalDays: Math.max(1, Number(e.target.value)) })
                    }
                    className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-sm"
                  />
                  <span className="text-xs text-slate-500">days</span>
                </div>
              )}

              {form.repeatType !== 'once' && form.repeatType !== 'dates' && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={repeatForever}
                      onChange={(e) => setRepeatForever(e.target.checked)}
                      className="rounded text-violet-600"
                    />
                    Repeat indefinitely
                  </label>
                  {!repeatForever && (
                    <input
                      type="date"
                      value={form.repeatUntilDate || form.startDate}
                      min={form.startDate}
                      onChange={(e) => setForm({ ...form, repeatUntilDate: e.target.value })}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
              )}
            </div>

            <SoundSelector
              label={form.notificationLevel === 'hard' ? 'Alarm Sound' : 'Notification Sound'}
              level={form.notificationLevel}
              valueUri={form.soundUri}
              valueName={form.soundName}
              allowInheritDefault
              volume={extPrefs?.reminderVolume ?? 85}
              vibrationEnabled={form.vibrationEnabled}
              vibrationPattern={extPrefs?.vibrationPattern ?? 'default'}
              playInSilent={
                form.playInSilent ??
                (form.notificationLevel === 'hard'
                  ? extPrefs?.hardPlayInSilent
                  : extPrefs?.normalPlayInSilent) ??
                false
              }
              onChange={(uri, name) => setForm({ ...form, soundUri: uri, soundName: name })}
            />

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Play Sound in Silent or Vibrate Mode
              </label>
              <select
                value={form.playInSilent == null ? 'inherit' : form.playInSilent ? 'on' : 'off'}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm({
                    ...form,
                    playInSilent: v === 'inherit' ? null : v === 'on',
                  });
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="inherit">
                  Use Global Setting (
                  {(form.notificationLevel === 'hard'
                    ? extPrefs?.hardPlayInSilent
                    : extPrefs?.normalPlayInSilent)
                    ? 'ON'
                    : 'OFF'}
                  )
                </option>
                <option value="on">Always Play Sound in Silent / Vibrate</option>
                <option value="off">Respect Phone Sound Mode</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <Vibrate className="h-4 w-4 text-violet-500" />
                  Vibration
                </span>
                <input
                  type="checkbox"
                  checked={form.vibrationEnabled}
                  onChange={(e) => setForm({ ...form, vibrationEnabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-600"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <Volume2 className="h-4 w-4 text-emerald-500" />
                  Enable Reminder
                </span>
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  className="h-4 w-4 accent-violet-600"
                />
              </label>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/50 dark:bg-[#111724]">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <ImageIcon className="h-3.5 w-3.5 text-violet-500" />
                <span>Reminder Wallpaper (Hard Full-Screen Overlay)</span>
              </div>

              <WallpaperAppearanceEditor
                prefs={wallpaperValueForEditor}
                allowUseGlobal
                usingGlobal={!form.wallpaperType}
                previewTitle={form.title || 'Custom Reminder'}
                previewTime={form.reminderTime || '09:00'}
                onUseGlobalChange={(useGlobal) => {
                  if (useGlobal) {
                    setForm({
                      ...form,
                      wallpaperType: null,
                      wallpaperValue: null,
                      wallpaperBrightness: null,
                      wallpaperBlur: null,
                      wallpaperOverlay: null,
                    });
                  } else {
                    setForm({
                      ...form,
                      wallpaperType: form.wallpaperType || extPrefs?.wallpaperType || 'gradient',
                      wallpaperValue: form.wallpaperValue || extPrefs?.wallpaperValue || 'aurora',
                      wallpaperBrightness: form.wallpaperBrightness ?? extPrefs?.wallpaperBrightness ?? 100,
                      wallpaperBlur: form.wallpaperBlur ?? extPrefs?.wallpaperBlur ?? 0,
                      wallpaperOverlay: form.wallpaperOverlay ?? extPrefs?.wallpaperOverlay ?? 35,
                    });
                  }
                }}
                onChange={(patch) => {
                  setForm({
                    ...form,
                    wallpaperType: patch.wallpaperType ?? form.wallpaperType ?? 'gradient',
                    wallpaperValue: patch.wallpaperValue ?? form.wallpaperValue ?? 'aurora',
                    wallpaperBrightness:
                      patch.wallpaperBrightness ?? form.wallpaperBrightness ?? extPrefs?.wallpaperBrightness ?? 100,
                    wallpaperBlur:
                      patch.wallpaperBlur ?? form.wallpaperBlur ?? extPrefs?.wallpaperBlur ?? 0,
                    wallpaperOverlay:
                      patch.wallpaperOverlay ?? form.wallpaperOverlay ?? extPrefs?.wallpaperOverlay ?? 35,
                  });
                }}
                onReset={() =>
                  setForm({
                    ...form,
                    wallpaperType: null,
                    wallpaperValue: null,
                    wallpaperBrightness: null,
                    wallpaperBlur: null,
                    wallpaperOverlay: null,
                  })
                }
              />
            </div>

          </form>

          <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1422] shrink-0">
            <button
              type="button"
              onClick={attemptClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="reminder-editor-form"
              className="rounded-xl bg-violet-600 hover:bg-violet-500 px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-600/25"
            >
              Save Reminder
            </button>
          </div>
        </div>
      </div>

      <CalendarDatePickerModal
        open={calendarModalOpen}
        selectedDates={selectedDatesList}
        todayStr={todayStr}
        onClose={() => setCalendarModalOpen(false)}
        onConfirm={(dates) => {
          setForm({
            ...form,
            repeatType: 'dates',
            repeatDates: dates,
            startDate: dates[0] || form.startDate,
          });
          setCalendarModalOpen(false);
        }}
      />

      <ConfirmDialog
        open={discardConfirmOpen}
        onClose={() => setDiscardConfirmOpen(false)}
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          onClose();
        }}
        title="Discard unsaved reminder changes?"
        message="You have unsaved changes in this reminder. Leaving now will discard them."
        confirmLabel="Discard"
        variant="danger"
      />
    </>
  );
}
