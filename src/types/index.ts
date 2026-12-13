export type CategoryType = 'meal' | 'protein' | 'exercise';
export type ViewMode = 'table' | 'calendar';
export type ThemeMode = 'dark' | 'light' | 'system';
export type NotificationLevel = 'normal' | 'hard';
export type RepeatType =
  | 'once'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'custom'
  | 'dates';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  avatarColor: string;
  hasPassword: boolean;
  timezone: string;
  timeFormat: '12h' | '24h';
  dateFormat: 'DD MMM YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY';
  theme: ThemeMode;
  defaultView: 'table' | 'calendar';
  notificationsEnabled: boolean;
  showStrikethrough: boolean;
}

export interface ExtendedPreferences {
  defaultNotificationLevel: NotificationLevel;
  defaultSnoozeMinutes: number;
  normalSoundUri: string | null;
  normalSoundName: string;
  hardSoundUri: string | null;
  hardSoundName: string;
  normalPlayInSilent: boolean;
  hardPlayInSilent: boolean;
  reminderVolume: number;
  vibrationEnabled: boolean;
  vibrationPattern: 'default' | 'short' | 'double' | 'urgent' | 'heartbeat';
  repeatSound: boolean;
  ringingDurationSec: number;
  wallpaperType: 'gradient' | 'solid' | 'image';
  wallpaperValue: string;
  wallpaperBrightness: number;
  wallpaperBlur: number;
  wallpaperOverlay: number;
  syncFrequency: 'manual' | 'daily' | 'weekly' | 'monthly' | 'custom' | 'disabled';
  syncTime: string;
  syncWeekday: number;
  syncNetwork: 'wifi' | 'any';
  syncChargingOnly: boolean;
  syncWhenOnline: boolean;
  syncIncludeReminders: boolean;
  syncIncludeWallpapers: boolean;
  syncIncludePrefs: boolean;
  lastSyncAt: string | null;
  updatedAt: string;
}

export const DEFAULT_EXTENDED_PREFS: ExtendedPreferences = {
  defaultNotificationLevel: 'normal',
  defaultSnoozeMinutes: 15,
  normalSoundUri: 'system_default',
  normalSoundName: 'System Default',
  hardSoundUri: 'builtin:vital_alarm',
  hardSoundName: 'VitalTrack Alarm',
  normalPlayInSilent: false,
  hardPlayInSilent: false,
  reminderVolume: 85,
  vibrationEnabled: true,
  vibrationPattern: 'default',
  repeatSound: true,
  ringingDurationSec: 45,
  wallpaperType: 'gradient',
  wallpaperValue: 'aurora',
  wallpaperBrightness: 100,
  wallpaperBlur: 0,
  wallpaperOverlay: 35,
  syncFrequency: 'daily',
  syncTime: '23:00',
  syncWeekday: 0,
  syncNetwork: 'any',
  syncChargingOnly: false,
  syncWhenOnline: true,
  syncIncludeReminders: true,
  syncIncludeWallpapers: false,
  syncIncludePrefs: true,
  lastSyncAt: null,
  updatedAt: new Date(0).toISOString(),
};

export interface TrackingColumn {
  id: string;
  category: CategoryType;
  name: string;
  color: string;
  displayOrder: number;
  reminderTime: string | null;
  notificationEnabled: boolean;
  notificationLevel?: NotificationLevel;
  soundUri?: string | null;
  soundName?: string | null;
  playInSilent?: boolean | null;
  vibrationEnabled?: boolean | null;
  ringingDurationSec?: number | null;
  snoozeMinutes?: number | null;
  wallpaperType?: 'gradient' | 'solid' | 'image' | null;
  wallpaperValue?: string | null;
  wallpaperBrightness?: number | null;
  wallpaperBlur?: number | null;
  wallpaperOverlay?: number | null;
  isDefault: boolean;
  isArchived: boolean;
  isDeleted?: boolean;
  version?: number;
  updatedAt?: string;
}

export interface CategorySettings {
  category?: CategoryType;
  startDate: string | null;
  defaultView: 'table' | 'calendar' | null;
  showStrikethrough: boolean;
  updatedAt?: string;
}

export interface MonthData {
  category: CategoryType;
  year: number;
  month: number;
  yearMonth: string;
  daysInMonth: number;
  dates: string[];
  localToday: string;
  currentYearMonth: string;
  settings: CategorySettings;
  columns: TrackingColumn[];
  records: Record<string, Record<string, boolean>>;
  dismissedRecords?: Record<string, Record<string, boolean>>;
  dayStatuses: Record<string, { noExercise: boolean }>;
}

export interface DashboardCategorySummary {
  category: CategoryType;
  startDate: string | null;
  activeColumns: {
    id: string;
    name: string;
    color: string;
    completedToday: boolean;
    dismissedToday?: boolean;
    reminderTime: string | null;
    notificationEnabled: boolean;
  }[];
  todayCompleted: number;
  todayTotal: number;
  todayPct: number;
  noExerciseToday: boolean;
  monthlyStats: {
    trackedDays: number;
    fullyCompletedDays: number;
    partiallyCompletedDays: number;
    missedDays: number;
  };
}

export interface DashboardData {
  localToday: string;
  currentYearMonth: string;
  currentHHMM: string;
  overallTodayCompleted: number;
  overallTodayTotal: number;
  overallTodayPct: number;
  currentStreak: number;
  longestStreak: number;
  categories: Record<CategoryType, DashboardCategorySummary>;
  upcomingReminders: {
    columnId: string;
    category: CategoryType;
    name: string;
    color: string;
    reminderTime: string;
  }[];
  chartData: {
    date: string;
    label: string;
    meal: number;
    protein: number;
    exercise: number;
    overall: number;
  }[];
}

export interface ReminderItem {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  reminderTime: string;
  notificationLevel: NotificationLevel;
  repeatType: RepeatType;
  repeatWeekdays: number[] | null;
  repeatDates?: string[] | null;
  repeatIntervalDays: number | null;
  repeatUntilDate: string | null;
  soundUri: string | null;
  soundName: string | null;
  vibrationEnabled: boolean;
  playInSilent?: boolean | null;
  wallpaperType: 'gradient' | 'solid' | 'image' | null;
  wallpaperValue: string | null;
  wallpaperBrightness?: number | null;
  wallpaperBlur?: number | null;
  wallpaperOverlay?: number | null;
  enabled: boolean;
  isDeleted?: boolean;
  version?: number;
  createdAt?: string;
  updatedAt: string;
}

export interface ReminderOccurrence {
  id: string;
  sourceType: 'reminder' | 'task';
  sourceId: string;
  category: string | null;
  scheduledDate: string;
  scheduledTime: string;
  status: 'upcoming' | 'completed' | 'dismissed' | 'missed' | 'snoozed';
  snoozeUntil: string | null;
  actionAt: string | null;
  updatedAt: string;
}

export interface SoundOption {
  id: string;
  title: string;
  uri: string;
  source: string;
}
