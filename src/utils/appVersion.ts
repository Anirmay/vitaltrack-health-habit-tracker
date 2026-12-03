import { LocalNotifications } from '@capacitor/local-notifications';
import { apiRequest, buildApiUrl, isNativeCapacitor } from './api';

export const CURRENT_APP_VERSION = '2.0.2';
const NOTIFIED_VERSION_KEY = 'vitaltrack_notified_update_version';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  updateAvailable: boolean;
  downloadUrl: string;
  releaseUrl: string;
  releaseNotes: string;
}

export function isNewerVersion(latest: string, current: string): boolean {
  const clean = (v: string) =>
    v
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

  const a = clean(latest);
  const b = clean(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo> {
  const data = await apiRequest<{
    latestVersion: string;
    tagName: string;
    downloadUrl: string;
    releaseUrl: string;
    releaseNotes: string;
  }>('/api/app/version');

  const updateAvailable = isNewerVersion(data.latestVersion, CURRENT_APP_VERSION);
  return {
    currentVersion: CURRENT_APP_VERSION,
    latestVersion: data.latestVersion,
    tagName: data.tagName,
    updateAvailable,
    downloadUrl: buildApiUrl(data.downloadUrl || '/api/downloads/android-apk'),
    releaseUrl: data.releaseUrl,
    releaseNotes: data.releaseNotes,
  };
}

export async function notifyUpdateIfAvailable(): Promise<AppUpdateInfo | null> {
  try {
    const info = await checkForAppUpdate();
    if (!info.updateAvailable) return info;

    if (isNativeCapacitor()) {
      const alreadyNotified = localStorage.getItem(NOTIFIED_VERSION_KEY);
      if (alreadyNotified !== info.latestVersion) {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted') {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: 888888,
                title: `VitalTrack ${info.tagName} Available`,
                body: 'A new Android APK update is ready to download in Settings.',
                channelId: 'vitaltrack_reminders',
                schedule: { at: new Date(Date.now() + 1000) },
                extra: { url: '/settings' },
              },
            ],
          });
          localStorage.setItem(NOTIFIED_VERSION_KEY, info.latestVersion);
        }
      }
    }
    return info;
  } catch {
    return null;
  }
}
