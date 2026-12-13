import { registerPlugin } from '@capacitor/core';

export interface VitalTrackDbPluginInterface {
  saveAuthSession(opts: {
    userId: string;
    token?: string | null;
    profile?: Record<string, unknown>;
  }): Promise<void>;
  getAuthSession(): Promise<{
    userId: string | null;
    token: string | null;
    profile?: Record<string, unknown>;
  }>;
  clearAuthSession(opts?: { wipeUserData?: boolean; userId?: string }): Promise<void>;
  querySql<T = Record<string, unknown>>(opts: {
    sql: string;
    params?: unknown[];
  }): Promise<{ rows: T[] }>;
  executeSql(opts: { sql: string; params?: unknown[] }): Promise<{ ok: boolean }>;
  executeBatch(opts: {
    statements: { sql: string; params?: unknown[] }[];
  }): Promise<{ ok: boolean }>;
  getDbStats(opts: { userId?: string }): Promise<{
    sizeBytes: number;
    pendingSyncCount: number;
  }>;
}

export interface SoundListItem {
  id: string;
  title: string;
  uri: string;
  source: string;
}

export interface SoundPickerPluginInterface {
  listSounds(opts?: { level?: 'normal' | 'hard' | 'all' }): Promise<{
    builtIn: SoundListItem[];
    system: SoundListItem[];
    builtInNormal: SoundListItem[];
    builtInHard: SoundListItem[];
    systemNotification: SoundListItem[];
    systemAlarm: SoundListItem[];
  }>;
  pickCustomAudio(): Promise<{
    cancelled?: boolean;
    uri?: string;
    relativePath?: string;
    name?: string;
  }>;
  previewSound(opts: {
    uri: string;
    level: 'normal' | 'hard';
    volume?: number;
    vibrationEnabled?: boolean;
    vibrationPattern?: string;
    playInSilent?: boolean;
  }): Promise<void>;
  stopPreview(): Promise<void>;
  openChannelSettings(opts: {
    level: 'normal' | 'hard';
    soundUri?: string;
    vibrationEnabled?: boolean;
    vibrationPattern?: string;
    playInSilent?: boolean;
  }): Promise<void>;
  getPermissionStatus(): Promise<{
    notificationsEnabled: boolean;
    exactAlarmGranted: boolean;
    fullScreenIntentGranted: boolean;
    canDrawOverlays?: boolean;
    ringerMode?: 'normal' | 'vibrate' | 'silent';
    dndFilter?: number;
    dndPolicyAccess?: boolean;
    hardChannelId?: string;
    hardChannelImportance?: number;
    hardChannelLockscreenVisibility?: number;
    hardChannelSound?: string;
    lockscreenNotificationsEnabled?: boolean;
    alarmStreamVolume?: number;
    alarmStreamMaxVolume?: number;
    alarmServicePlaying?: boolean;
  }>;
  openFullScreenIntentSettings(): Promise<void>;
  openDndSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  openHardChannelSettings(): Promise<void>;
}

export interface WallpaperPluginInterface {
  pickWallpaperImage(): Promise<{
    cancelled?: boolean;
    uri?: string;
    relativePath?: string;
    dataUrl?: string;
  }>;
  getImageDataUrl(opts: { uri: string }): Promise<{ dataUrl: string }>;
  readMediaBase64(opts: { uri: string }): Promise<{ base64: string; fileName: string }>;
  writeMediaBase64(opts: {
    folder: string;
    fileName: string;
    base64: string;
  }): Promise<{ uri: string; relativePath: string }>;
}

export interface SyncBridgePluginInterface {
  configureSyncSchedule(): Promise<{ ok: boolean }>;
  triggerSyncNowWorker(opts: { userId: string }): Promise<{ ok: boolean }>;
}

export interface BackupSharePluginInterface {
  shareBackupFile(opts: {
    fileName: string;
    mimeType: string;
    text?: string;
    base64?: string;
  }): Promise<{ ok: boolean; uri?: string }>;
}

export interface AlarmDiagnosticEntry {
  target_key: string;
  source_type: 'task' | 'reminder';
  source_id: string;
  title: string;
  level: 'normal' | 'hard';
  next_trigger_date: string | null;
  next_trigger_time: string | null;
  next_trigger_ms: number | null;
  repeat_type: string | null;
  sound_name: string | null;
  schedule_status: string;
  last_triggered_at: string | null;
  last_result: string | null;
  last_fs_launch_result?: string | null;
  last_screen_woke?: number | boolean | null;
  failure_reason: string | null;
  updated_at: string;
}

export interface AlarmDiagnosticLogRow {
  event_time: string;
  event_type: string;
  source_type: string | null;
  level: string | null;
  status: string | null;
  detail: string | null;
}

export interface VitalTrackAlarmBridgeInterface {
  rescheduleAll(opts?: { userId?: string }): Promise<{ ok: boolean }>;
  triggerTestReminder(opts: {
    userId?: string;
    level: 'normal' | 'hard';
    title?: string;
    description?: string;
    soundUri?: string;
    vibrationEnabled?: boolean;
    playInSilent?: boolean;
    ringingDurationSec?: number;
    snoozeMinutes?: number;
    wallpaperType?: string;
    wallpaperValue?: string;
    wallpaperBrightness?: number;
    wallpaperBlur?: number;
    wallpaperOverlay?: number;
  }): Promise<void>;
  getDiagnostics(opts: { userId: string }): Promise<{
    entries: AlarmDiagnosticEntry[];
    logs: AlarmDiagnosticLogRow[];
    androidSdk: number;
    deviceModel: string;
    alarmServicePlaying?: boolean;
  }>;
  showNativeToast(opts: { message: string }): Promise<void>;
  exitApp(): Promise<void>;
}

export const VitalTrackDb = registerPlugin<VitalTrackDbPluginInterface>('VitalTrackDb');
export const SoundPicker = registerPlugin<SoundPickerPluginInterface>('SoundPicker');
export const Wallpaper = registerPlugin<WallpaperPluginInterface>('Wallpaper');
export const SyncBridge = registerPlugin<SyncBridgePluginInterface>('SyncBridge');
export const BackupShare = registerPlugin<BackupSharePluginInterface>('BackupShare');
export const VitalTrackAlarmBridge = registerPlugin<VitalTrackAlarmBridgeInterface>('VitalTrackAlarmBridge');
