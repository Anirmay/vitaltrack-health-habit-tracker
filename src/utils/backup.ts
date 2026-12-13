import JSZip from 'jszip';
import {
  applySnapshotToLocal,
  exportFullLocalSnapshot,
  type LocalSnapshot,
} from './localDb';
import { isNativeCapacitor } from './api';
import { BackupShare, VitalTrackAlarmBridge, Wallpaper } from './nativePlugins';
import type { CategoryType } from '../types';

export interface BackupEnvelope {
  format: 'vitaltrack-backup';
  schemaVersion: 2;
  exportedAt: string;
  appVersion: string;
  encrypted: boolean;
  snapshot?: LocalSnapshot;
  mediaManifest?: { type: 'wallpaper' | 'sound'; uri: string; zipPath: string; fileName: string }[];
  // When encrypted: true
  salt?: string;
  iv?: string;
  ciphertext?: string;
}

export interface ImportPreviewSummary {
  valid: boolean;
  needsPassword?: boolean;
  error?: string;
  exportedAt?: string;
  categoriesCount: number;
  columnsCount: number;
  recordsCount: number;
  remindersCount: number;
  duplicateColumnsCount: number;
  duplicateRemindersCount: number;
  mediaFilesCount: number;
  snapshot?: LocalSnapshot;
  mediaPayloads?: { folder: string; fileName: string; base64: string }[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(password: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder().encode(password);
  const keyMaterial = await crypto.subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations: 120000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackupSnapshot(
  snapshot: LocalSnapshot,
  password: string,
): Promise<BackupEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt);
  const plainBytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return {
    format: 'vitaltrack-backup',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    appVersion: '2.0.4',
    encrypted: true,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptBackupEnvelope(
  envelope: BackupEnvelope,
  password: string,
): Promise<LocalSnapshot> {
  if (!envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error('Encrypted backup file is missing cryptographic fields.');
  }
  const key = await deriveAesKey(password, base64ToBytes(envelope.salt));
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) as unknown as BufferSource },
    key,
    base64ToBytes(envelope.ciphertext) as unknown as BufferSource,
  );
  return JSON.parse(new TextDecoder().decode(plainBuf)) as LocalSnapshot;
}

export async function deliverExportFile(
  fileName: string,
  mimeType: string,
  payload: { text?: string; base64?: string },
): Promise<void> {
  if (isNativeCapacitor()) {
    await BackupShare.shareBackupFile({
      fileName,
      mimeType,
      text: payload.text,
      base64: payload.base64,
    });
    return;
  }

  const blob =
    payload.base64 != null
      ? new Blob([base64ToBytes(payload.base64) as unknown as BlobPart], { type: mimeType })
      : new Blob([payload.text || ''], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportCompleteBackup(
  userId: string,
  kind: 'json' | 'encrypted-json' | 'zip',
  password?: string,
): Promise<{ fileName: string }> {
  const snapshot = await exportFullLocalSnapshot(userId);
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (kind === 'encrypted-json') {
    if (!password || password.length < 4) {
      throw new Error('Password must be at least 4 characters.');
    }
    const env = await encryptBackupSnapshot(snapshot, password);
    const fileName = `vitaltrack-backup-${dateStamp}.vtbak.json`;
    await deliverExportFile(fileName, 'application/json', {
      text: JSON.stringify(env, null, 2),
    });
    return { fileName };
  }

  if (kind === 'json') {
    const env: BackupEnvelope = {
      format: 'vitaltrack-backup',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      appVersion: '2.0.4',
      encrypted: false,
      snapshot,
    };
    const fileName = `vitaltrack-backup-${dateStamp}.json`;
    await deliverExportFile(fileName, 'application/json', {
      text: JSON.stringify(env, null, 2),
    });
    return { fileName };
  }

  // ZIP including media if on Android
  const zip = new JSZip();
  const manifest: NonNullable<BackupEnvelope['mediaManifest']> = [];

  if (isNativeCapacitor()) {
    const mediaUris = new Map<string, 'wallpaper' | 'sound'>();
    if (
      snapshot.extendedPreferences.wallpaperType === 'image' &&
      snapshot.extendedPreferences.wallpaperValue
    ) {
      mediaUris.set(snapshot.extendedPreferences.wallpaperValue, 'wallpaper');
    }
    for (const s of [
      snapshot.extendedPreferences.normalSoundUri,
      snapshot.extendedPreferences.hardSoundUri,
      ...snapshot.columns.map((c) => c.soundUri),
      ...snapshot.reminders.map((r) => r.soundUri),
    ]) {
      if (s && s.startsWith('file://')) mediaUris.set(s, 'sound');
    }
      for (const r of snapshot.reminders) {
      if (r.wallpaperType === 'image' && r.wallpaperValue?.startsWith('file://')) {
        mediaUris.set(r.wallpaperValue, 'wallpaper');
      }
    }
    for (const c of snapshot.columns) {
      if (c.wallpaperType === 'image' && c.wallpaperValue?.startsWith('file://')) {
        mediaUris.set(c.wallpaperValue, 'wallpaper');
      }
    }

    for (const [uri, kindType] of mediaUris.entries()) {
      try {
        const res = await Wallpaper.readMediaBase64({ uri });
        const folder = kindType === 'wallpaper' ? 'wallpapers' : 'sounds';
        const zipPath = `media/${folder}/${res.fileName}`;
        zip.file(zipPath, res.base64, { base64: true });
        manifest.push({ type: kindType, uri, zipPath, fileName: res.fileName });
      } catch {
        // Skip unreadable local file cleanly
      }
    }
  }

  const env: BackupEnvelope = {
    format: 'vitaltrack-backup',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    appVersion: '2.0.4',
    encrypted: false,
    snapshot,
    mediaManifest: manifest,
  };
  zip.file('backup.json', JSON.stringify(env, null, 2));
  const b64Zip = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
  const fileName = `vitaltrack-backup-${dateStamp}.zip`;
  await deliverExportFile(fileName, 'application/zip', { base64: b64Zip });
  return { fileName };
}

export async function exportCategoryData(
  userId: string,
  target: CategoryType | 'reminders',
  format: 'json' | 'csv',
): Promise<{ fileName: string }> {
  const snapshot = await exportFullLocalSnapshot(userId);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const escapeCsv = (v: unknown) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };

  if (target === 'reminders') {
    if (format === 'json') {
      const fileName = `vitaltrack-reminders-${dateStamp}.json`;
      await deliverExportFile(fileName, 'application/json', {
        text: JSON.stringify(
          { reminders: snapshot.reminders, occurrences: snapshot.occurrences },
          null,
          2,
        ),
      });
      return { fileName };
    }
    const header =
      'id,title,description,startDate,reminderTime,notificationLevel,repeatType,repeatDates,enabled';
    const rows = snapshot.reminders.map((r) =>
      [
        r.id,
        r.title,
        r.description || '',
        r.startDate,
        r.reminderTime,
        r.notificationLevel,
        r.repeatType,
        (r.repeatDates || []).join(';'),
        r.enabled,
      ]
        .map(escapeCsv)
        .join(','),
    );
    const fileName = `vitaltrack-reminders-${dateStamp}.csv`;
    await deliverExportFile(fileName, 'text/csv', { text: [header, ...rows].join('\n') });
    return { fileName };
  }

  const cols = snapshot.columns.filter((c) => c.category === target);
  const colNameMap = new Map(cols.map((c) => [c.id, c.name]));
  const recs = snapshot.records.filter((r) => r.category === target);
  const settings = snapshot.categories.find((c) => c.category === target);

  if (format === 'json') {
    const fileName = `vitaltrack-${target}-${dateStamp}.json`;
    await deliverExportFile(fileName, 'application/json', {
      text: JSON.stringify({ category: target, settings, columns: cols, records: recs }, null, 2),
    });
    return { fileName };
  }

  const header = 'category,recordDate,columnName,status,completed,dismissed,completedAt';
  const rows = recs.map((r) =>
    [
      r.category,
      r.recordDate,
      colNameMap.get(r.columnId) || r.columnId,
      r.completed ? 'completed' : r.dismissed ? 'not_completed' : 'pending',
      r.completed,
      r.dismissed,
      r.completedAt || '',
    ]
      .map(escapeCsv)
      .join(','),
  );
  const fileName = `vitaltrack-${target}-${dateStamp}.csv`;
  await deliverExportFile(fileName, 'text/csv', { text: [header, ...rows].join('\n') });
  return { fileName };
}

export async function parseAndValidateBackupFile(
  userId: string,
  file: File,
  password?: string,
): Promise<ImportPreviewSummary> {
  try {
    let envelope: BackupEnvelope | null = null;
    const mediaPayloads: NonNullable<ImportPreviewSummary['mediaPayloads']> = [];

    if (file.name.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const mainEntry = zip.file('backup.json');
      if (!mainEntry) {
        return emptyInvalid('Invalid ZIP archive: backup.json not found.');
      }
      envelope = JSON.parse(await mainEntry.async('string')) as BackupEnvelope;
      for (const relPath of Object.keys(zip.files)) {
        if (relPath.startsWith('media/') && !zip.files[relPath].dir) {
          const parts = relPath.split('/');
          const folder = parts[1] || 'wallpapers';
          const fileName = parts[parts.length - 1];
          const b64 = await zip.files[relPath].async('base64');
          mediaPayloads.push({ folder, fileName, base64: b64 });
        }
      }
    } else {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupEnvelope;
      envelope = parsed;
    }

    if (!envelope || envelope.format !== 'vitaltrack-backup') {
      return emptyInvalid('Unrecognized file format. Please select a valid VitalTrack backup.');
    }

    if (envelope.encrypted) {
      if (!password) {
        return {
          valid: false,
          needsPassword: true,
          exportedAt: envelope.exportedAt,
          categoriesCount: 0,
          columnsCount: 0,
          recordsCount: 0,
          remindersCount: 0,
          duplicateColumnsCount: 0,
          duplicateRemindersCount: 0,
          mediaFilesCount: 0,
        };
      }
      try {
        const snap = await decryptBackupEnvelope(envelope, password);
        return await buildPreviewSummary(userId, snap, envelope.exportedAt, mediaPayloads);
      } catch {
        return emptyInvalid('Incorrect backup password or corrupted encrypted file.');
      }
    }

    if (!envelope.snapshot) {
      return emptyInvalid('Backup file contains no snapshot payload.');
    }
    return await buildPreviewSummary(userId, envelope.snapshot, envelope.exportedAt, mediaPayloads);
  } catch (err) {
    return emptyInvalid(err instanceof Error ? err.message : 'Unable to parse backup file.');
  }
}

function emptyInvalid(error: string): ImportPreviewSummary {
  return {
    valid: false,
    error,
    categoriesCount: 0,
    columnsCount: 0,
    recordsCount: 0,
    remindersCount: 0,
    duplicateColumnsCount: 0,
    duplicateRemindersCount: 0,
    mediaFilesCount: 0,
  };
}

async function buildPreviewSummary(
  userId: string,
  snapshot: LocalSnapshot,
  exportedAt: string | undefined,
  mediaPayloads: NonNullable<ImportPreviewSummary['mediaPayloads']>,
): Promise<ImportPreviewSummary> {
  const existing = await exportFullLocalSnapshot(userId);
  const existingColIds = new Set(existing.columns.map((c) => c.id));
  const existingRemIds = new Set(existing.reminders.map((r) => r.id));

  return {
    valid: true,
    exportedAt,
    categoriesCount: snapshot.categories?.length || 0,
    columnsCount: snapshot.columns?.length || 0,
    recordsCount: snapshot.records?.length || 0,
    remindersCount: snapshot.reminders?.length || 0,
    duplicateColumnsCount: (snapshot.columns || []).filter((c) => existingColIds.has(c.id)).length,
    duplicateRemindersCount: (snapshot.reminders || []).filter((r) => existingRemIds.has(r.id))
      .length,
    mediaFilesCount: mediaPayloads.length,
    snapshot,
    mediaPayloads,
  };
}

export async function applyValidatedBackupImport(
  userId: string,
  summary: ImportPreviewSummary,
  mode: 'merge' | 'replace',
): Promise<void> {
  if (!summary.valid || !summary.snapshot) {
    throw new Error(summary.error || 'Cannot import invalid backup.');
  }

  // Save local automatic recovery backup before mutating local DB
  const preImport = await exportFullLocalSnapshot(userId);
  try {
    localStorage.setItem(
      `vitaltrack_recovery_backup_${userId}`,
      JSON.stringify({ savedAt: new Date().toISOString(), snapshot: preImport }),
    );
  } catch {
    // Best-effort recovery point
  }

  // Restore packaged media files first on Android
  if (isNativeCapacitor() && summary.mediaPayloads?.length) {
    for (const m of summary.mediaPayloads) {
      try {
        await Wallpaper.writeMediaBase64({
          folder: m.folder,
          fileName: m.fileName,
          base64: m.base64,
        });
      } catch {
        // Ignore single media file error
      }
    }
  }

  await applySnapshotToLocal(userId, summary.snapshot, mode);

  if (isNativeCapacitor()) {
    await VitalTrackAlarmBridge.rescheduleAll({ userId });
  }
  window.dispatchEvent(new CustomEvent('vitaltrack:synced'));
}
