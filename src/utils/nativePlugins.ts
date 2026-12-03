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

export interface SoundPickerPluginInterface {
  listSounds(): Promise<{
    builtIn: { id: string; title: string; uri: string; source: string }[];
    system: { id: string; title: string; uri: string; source: string }[];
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
  }): Promise<void>;
  stopPreview(): Promise<void>;
  openChannelSettings(opts: {
    level: 'normal' | 'hard';
    soundUri?: string;
    vibrationEnabled?: boolean;
    vibrationPattern?: string;
  }): Promise<void>;
  getPermissionStatus(): Promise<{
    notificationsEnabled: boolean;
    exactAlarmGranted: boolean;
    fullScreenIntentGranted: boolean;
  }>;
  openFullScreenIntentSettings(): Promise<void>;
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

export interface VitalTrackAlarmBridgeInterface {
  rescheduleAll(opts?: { userId?: string }): Promise<{ ok: boolean }>;
  triggerTestReminder(opts: {
    userId?: string;
    level: 'normal' | 'hard';
    title?: string;
    description?: string;
    soundUri?: string;
    wallpaperType?: string;
    wallpaperValue?: string;
  }): Promise<void>;
}

export const VitalTrackDb = registerPlugin<VitalTrackDbPluginInterface>('VitalTrackDb');
export const SoundPicker = registerPlugin<SoundPickerPluginInterface>('SoundPicker');
export const Wallpaper = registerPlugin<WallpaperPluginInterface>('Wallpaper');
export const SyncBridge = registerPlugin<SyncBridgePluginInterface>('SyncBridge');
export const BackupShare = registerPlugin<BackupSharePluginInterface>('BackupShare');
export const VitalTrackAlarmBridge = registerPlugin<VitalTrackAlarmBridgeInterface>('VitalTrackAlarmBridge');
