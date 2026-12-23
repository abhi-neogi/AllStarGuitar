import { type SavedSong, type SavedSongSummary, SUMMARY_VERSION, summarize } from '@asg/core';

/**
 * The phone's song storage (IndexedDB, works in the Android WebView). Two stores:
 * - songs: full entries (chord sheets etc.), read only when a song is opened
 * - summaries: title/artist/key per song, so the Library list loads instantly even with thousands of songs
 */
const DB_NAME = 'allstarguitar';
const DB_VERSION = 2;
const SONGS = 'songs';
const SUMMARIES = 'summaries';
const SUMMARY_VERSION_KEY = 'asg:summaryVersion';

let dbPromise: Promise<IDBDatabase> | null = null;

const reqP = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Storage write aborted'));
  });
}

async function rebuildSummaries(db: IDBDatabase) {
  const songs = await reqP(db.transaction(SONGS).objectStore(SONGS).getAll() as IDBRequest<SavedSong[]>);
  const tx = db.transaction(SUMMARIES, 'readwrite');
  const store = tx.objectStore(SUMMARIES);
  store.clear();
  songs.forEach((s) => store.put(summarize(s)));
  await done(tx);
  try {
    localStorage.setItem(SUMMARY_VERSION_KEY, String(SUMMARY_VERSION));
  } catch {
    // ignore
  }
}

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SONGS)) db.createObjectStore(SONGS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(SUMMARIES)) db.createObjectStore(SUMMARIES, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open device storage'));
    }).then(async (db) => {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(SUMMARY_VERSION_KEY);
      } catch {
        // ignore
      }
      // First run after an upgrade, or the summary rules changed: rebuild the list summaries.
      if (stored !== String(SUMMARY_VERSION)) await rebuildSummaries(db);
      return db;
    });
  }
  return dbPromise;
}

export const songStore = {
  async all(): Promise<SavedSong[]> {
    const db = await open();
    return reqP(db.transaction(SONGS).objectStore(SONGS).getAll() as IDBRequest<SavedSong[]>);
  },
  /** Only the small per-song summaries: what the Library list needs. */
  async summaries(): Promise<SavedSongSummary[]> {
    const db = await open();
    return reqP(db.transaction(SUMMARIES).objectStore(SUMMARIES).getAll() as IDBRequest<SavedSongSummary[]>);
  },
  async get(id: string): Promise<SavedSong | null> {
    const db = await open();
    return ((await reqP(db.transaction(SONGS).objectStore(SONGS).get(id))) as SavedSong | undefined) ?? null;
  },
  async getMany(ids: string[]): Promise<SavedSong[]> {
    const db = await open();
    const store = db.transaction(SONGS).objectStore(SONGS);
    const rows = await Promise.all(ids.map((id) => reqP(store.get(id) as IDBRequest<SavedSong | undefined>)));
    return rows.filter((r): r is SavedSong => !!r);
  },
  /** Writes songs and their summaries together. */
  async put(...items: SavedSong[]): Promise<void> {
    const db = await open();
    const tx = db.transaction([SONGS, SUMMARIES], 'readwrite');
    for (const s of items) {
      tx.objectStore(SONGS).put(s);
      tx.objectStore(SUMMARIES).put(summarize(s));
    }
    await done(tx);
  },
  async delete(id: string): Promise<void> {
    const db = await open();
    const tx = db.transaction([SONGS, SUMMARIES], 'readwrite');
    tx.objectStore(SONGS).delete(id);
    tx.objectStore(SUMMARIES).delete(id);
    await done(tx);
  },
};
