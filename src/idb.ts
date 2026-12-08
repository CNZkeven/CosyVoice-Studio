// Tiny IndexedDB wrapper: persists synthesized WAV blobs across app restarts.
const DB_NAME = 'cosyvoice-studio';
const STORE = 'audio';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

export async function idbPut(key: string, blob: Blob): Promise<void> {
  await withStore('readwrite', (s) => s.put(blob, key));
}

export async function idbGet(key: string): Promise<Blob | undefined> {
  return withStore<Blob | undefined>('readonly', (s) => s.get(key));
}

export async function idbDel(key: string): Promise<void> {
  await withStore('readwrite', (s) => s.delete(key));
}

export async function idbClear(): Promise<void> {
  await withStore('readwrite', (s) => s.clear());
}
