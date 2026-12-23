import type { SavedSong, SavedSongSummary, SearchQuery, Song, SongEdits, SongPrefs } from '@asg/core';

/**
 * Storage for saved songs (implemented by SqliteLibrary). The rules (one entry per song, merging) live in
 * @asg/core so the phone app behaves the same.
 */
export interface LibraryRepository {
  list(): Promise<SavedSongSummary[]>;
  get(id: string): Promise<SavedSong | null>;
  all(): Promise<SavedSong[]>;
  save(song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits): Promise<SavedSong>;
  update(id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }): Promise<SavedSong | null>;
  merge(incoming: SavedSong[]): Promise<{ added: number; updated: number; unchanged: number }>;
  remove(id: string): Promise<boolean>;
  /** Songs changed after `since` (ISO time), for incremental sync. */
  changedSince(since: string): Promise<SavedSong[]>;
}
