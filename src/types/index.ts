export type CategoryType = 'meal' | 'protein' | 'exercise';
export type ViewMode = 'table' | 'calendar';
export type ThemeMode = 'dark' | 'light' | 'system';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  avatarColor: string;
  hasPassword: boolean;
  timezone: string;
  timeFormat: '12h' | '24h';
  dateFormat: string;
  theme: ThemeMode;
  defaultView: ViewMode;
  notificationsEnabled: boolean;
  showStrikethrough: boolean;
}

export interface TrackingColumn {
  id: string;
  category: CategoryType;
  name: string;
  color: string;
  displayOrder: number;
  reminderTime: string | null;
  notificationEnabled: boolean;
  isDefault: boolean;
  isArchived: boolean;
}

export interface CategorySettings {
  category?: CategoryType;
  startDate: string | null;
  defaultView: ViewMode | null;
  showStrikethrough: boolean;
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
  dayStatuses: Record<string, { noExercise: boolean }>;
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
  categories: Record<
    CategoryType,
    {
      category: CategoryType;
      startDate: string | null;
      activeColumns: {
        id: string;
        name: string;
        color: string;
        completedToday: boolean;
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
  >;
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
