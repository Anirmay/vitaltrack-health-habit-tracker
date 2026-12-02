const DB_NAME = 'vitaltrack_offline_db';
const DB_VERSION = 2;
const STORE_NAME = 'pending_mutations';
const READ_CACHE_PREFIX = 'vitaltrack_read_cache_';

export interface OfflineMutation {
  id?: number;
  userId: string;
  url: string;
  method: 'PUT' | 'POST' | 'PATCH';
  body: unknown;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let activeUserId: string | null = null;

export function setOfflineQueueUserId(userId: string | null): void {
  activeUserId = userId;
}

export function saveOfflineReadCache<T>(userId: string, key: string, data: T): void {
  try {
    localStorage.setItem(`${READ_CACHE_PREFIX}${userId}_${key}`, JSON.stringify(data));
  } catch {
    // Ignore storage limits
  }
}

export function loadOfflineReadCache<T>(userId: string, key: string): T | null {
  try {
    const raw = localStorage.getItem(`${READ_CACHE_PREFIX}${userId}_${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineMutation(
  mutation: Omit<OfflineMutation, 'id' | 'createdAt' | 'userId'>,
): Promise<void> {
  if (!activeUserId) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).add({
        ...mutation,
        userId: activeUserId,
        createdAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore if IndexedDB is blocked
  }
}

export async function getPendingMutationCount(): Promise<number> {
  if (!activeUserId) return 0;
  try {
    const db = await openDb();
    const all = await new Promise<OfflineMutation[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    return all.filter((m) => m.userId === activeUserId).length;
  } catch {
    return 0;
  }
}

export async function clearUserOfflineData(): Promise<void> {
  activeUserId = null;

  // 1. Wipe IndexedDB queued mutations
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }

  // 2. Wipe user-scoped offline read caches from localStorage
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(READ_CACHE_PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch {
    // Ignore
  }
}

export async function flushOfflineMutations(
  currentUserId: string,
  buildUrl: (path: string) => string = (p) => p,
  extraHeaders: Record<string, string> = {},
): Promise<{ synced: number; remaining: number }> {
  try {
    const db = await openDb();
    const items = await new Promise<OfflineMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    if (items.length === 0) return { synced: 0, remaining: 0 };

    let synced = 0;
    for (const item of items) {
      // Security: never replay another user's queued mutations
      if (item.userId !== currentUserId) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(item.id!);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        continue;
      }

      try {
        const res = await fetch(buildUrl(item.url), {
          method: item.method,
          headers: { 'Content-Type': 'application/json', ...extraHeaders },
          credentials: 'include',
          body: JSON.stringify(item.body),
        });
        if (res.ok || (res.status >= 400 && res.status < 500)) {
          await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(item.id!);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
          if (res.ok) synced++;
        } else {
          break;
        }
      } catch {
        break;
      }
    }

    const remaining = await getPendingMutationCount();
    return { synced, remaining };
  } catch {
    return { synced: 0, remaining: 0 };
  }
}
