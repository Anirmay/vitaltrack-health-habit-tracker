const DB_NAME = 'vitaltrack_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_mutations';

export interface OfflineMutation {
  id?: number;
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

export async function enqueueOfflineMutation(mutation: Omit<OfflineMutation, 'id' | 'createdAt'>): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).add({ ...mutation, createdAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore if IndexedDB is blocked
  }
}

export async function getPendingMutationCount(): Promise<number> {
  try {
    const db = await openDb();
    return await new Promise<number>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    });
  } catch {
    return 0;
  }
}

export async function flushOfflineMutations(): Promise<{ synced: number; remaining: number }> {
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
      try {
        const res = await fetch(item.url, {
          method: item.method,
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(item.body),
        });
        if (res.ok || (res.status >= 400 && res.status < 500)) {
          // Remove succeeded or permanently invalid 4xx item
          await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).delete(item.id!);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
          if (res.ok) synced++;
        } else {
          break; // Retry later on 5xx
        }
      } catch {
        break; // Still offline
      }
    }

    const remaining = await getPendingMutationCount();
    return { synced, remaining };
  } catch {
    return { synced: 0, remaining: 0 };
  }
}
