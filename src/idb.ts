// Audio persistence for the synthesis history.
//
// Two layers, both best-effort:
//   1. IndexedDB ("cosyvoice-studio"/"audio") — fast, same-origin.
//      In the packaged app the origin is `file://`, where Chromium does not
//      always allow IndexedDB, so it can silently fail.
//   2. Main-process disk cache (%APPDATA%\cosyvoice-studio\audio\<id>.wav) —
//      reached through `window.studio.media`, works in dev and packaged builds.
//
// Reads walk IndexedDB first (fast) and fall back to disk. Writes mirror to
// both, and never throw: a failed write must not break synthesis.

const DB_NAME = 'cosyvoice-studio';
const STORE = 'audio';

function mediaApi() {
  return typeof window === 'undefined' ? undefined : window.studio?.media;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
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
    tx.onabort = () => db.close();
  });
}

async function idbSafe(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch {
    /* file:// origin or private mode — disk layer covers it */
  }
}

/** Persist a clip. Never throws. */
export async function idbPut(key: string, blob: Blob): Promise<void> {
  const media = mediaApi();
  if (media) {
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await media.saveAudio(key, bytes);
    } catch {
      /* disk layer unavailable — IndexedDB may still hold it */
    }
  }
  await idbSafe(() => withStore('readwrite', (s) => s.put(blob, key)));
}

/** Read a clip back: IndexedDB → disk → undefined. Never throws. */
export async function idbGet(key: string): Promise<Blob | undefined> {
  try {
    const hit = await withStore<Blob | undefined>('readonly', (s) => s.get(key));
    if (hit) return hit;
  } catch {
    /* fall through to disk */
  }
  const media = mediaApi();
  if (media) {
    try {
      const bytes = await media.readAudio(key);
      if (bytes && bytes.byteLength > 0) {
        const copy = new Uint8Array(bytes);
        return new Blob([copy], { type: 'audio/wav' });
      }
    } catch {
      /* nothing recoverable */
    }
  }
  return undefined;
}

export async function idbDel(key: string): Promise<void> {
  await idbSafe(() => withStore('readwrite', (s) => s.delete(key)));
  try {
    await mediaApi()?.deleteAudio(key);
  } catch {
    /* noop */
  }
}

export async function idbClear(): Promise<void> {
  await idbSafe(() => withStore('readwrite', (s) => s.clear()));
  try {
    await mediaApi()?.clearAudio();
  } catch {
    /* noop */
  }
}
