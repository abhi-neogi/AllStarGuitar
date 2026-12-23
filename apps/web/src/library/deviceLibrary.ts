import {
  findSameSong,
  mergeEntry,
  savedSongKey,
  type SavedSong,
  type SavedSongSummary,
  type SearchQuery,
  type Song,
  type SongEdits,
  type SongPrefs,
  sortSummaries,
  upsertEntry,
} from '@asg/core';
import { songStore } from '../platform/db';

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Songs stored on this device (phone app / offline). Same rules as the computer's library, from @asg/core.
 * Lookups use the small summaries, so only the songs involved are read in full.
 */
export const deviceLibrary = {
  all: (): Promise<SavedSong[]> => songStore.all(),
  async list(): Promise<SavedSongSummary[]> {
    return sortSummaries(await songStore.summaries());
  },
  get: (id: string): Promise<SavedSong | null> => songStore.get(id),

  /** The stored entry for the same song (same entry id, same version, or another version of it). */
  async findSame(song: Song, id?: string): Promise<SavedSong | undefined> {
    const sums = await songStore.summaries();
    const key = savedSongKey(song);
    const hit = (id && sums.find((s) => s.id === id)) || sums.find((s) => s.songId === song.id) || sums.find((s) => s.songKey === key);
    if (!hit) return undefined;
    const full = await songStore.get(hit.id);
    return full ? findSameSong([full], song) ?? (id && full.id === id ? full : undefined) : undefined;
  },

  async save(song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits): Promise<SavedSong> {
    const entry = upsertEntry(await this.findSame(song), { song, prefs, query, edits }, newId);
    await songStore.put(entry);
    return entry;
  },
  async update(id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }): Promise<SavedSong | null> {
    const s = await this.get(id);
    if (!s) return null;
    if (patch.prefs) s.prefs = patch.prefs;
    if (patch.edits) s.edits = patch.edits;
    s.updatedAt = new Date().toISOString();
    await songStore.put(s);
    return s;
  },
  remove: (id: string): Promise<void> => songStore.delete(id),

  /** Songs changed on this device after `since` (ISO time). */
  async changedSince(since: string | null): Promise<SavedSong[]> {
    if (!since) return songStore.all();
    const ids = (await songStore.summaries()).filter((s) => s.updatedAt > since).map((s) => s.id);
    return songStore.getMany(ids);
  },

  /** Merges many songs at once (sync / library file). Builds the lookup once, so it stays fast at thousands of songs. */
  async merge(incoming: SavedSong[]) {
    const sums = await songStore.summaries();
    const byId = new Map(sums.map((x) => [x.id, x.id]));
    const bySong = new Map(sums.map((x) => [x.songId, x.id]));
    const byKey = new Map(sums.map((x) => [x.songKey, x.id]));
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    const writes = new Map<string, SavedSong>();
    for (const inc of incoming) {
      if (!inc?.song?.id || !inc.song.content) continue;
      const hitId = byId.get(inc.id) ?? bySong.get(inc.song.id) ?? byKey.get(savedSongKey(inc.song));
      const local = hitId ? writes.get(hitId) ?? (await songStore.get(hitId)) ?? undefined : undefined;
      const next = mergeEntry(local, inc);
      if (!next) {
        unchanged++;
        continue;
      }
      writes.set(next.id, next);
      byId.set(next.id, next.id);
      bySong.set(next.song.id, next.id);
      byKey.set(savedSongKey(next.song), next.id);
      if (local) updated++;
      else added++;
    }
    if (writes.size) await songStore.put(...writes.values());
    return { added, updated, unchanged };
  },
};
