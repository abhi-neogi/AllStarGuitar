import { cleanAlbum, singerCandidates, songKey } from './credits';
import { applySongEdits } from './edits';
import type { SavedSong, SavedSongSummary, SearchQuery, Song, SongEdits, SongPrefs } from './types';

/**
 * Library rules shared by every place songs are stored (the server's file, the phone's storage):
 * one entry per song, newest change wins when merging, and a portable file format.
 */

/** Identity of a song across versions, from the chord site's own names. */
export const savedSongKey = (s: Song): string => songKey(s.sourceTitle ?? s.title, s.sourceArtist ?? s.artist);

/**
 * Bump whenever summarize() (or the rules it uses, like singer grouping) changes:
 * stored summaries are then rebuilt automatically on the computer and the phone.
 */
export const SUMMARY_VERSION = 1;

export function summarize(s: SavedSong): SavedSongSummary {
  const shown = applySongEdits(s.song, s.edits);
  return {
    id: s.id,
    songId: s.song.id,
    songKey: savedSongKey(s.song),
    title: shown.title,
    artist: shown.artist,
    album: shown.album ? cleanAlbum(shown.album) : null,
    singers: singerCandidates(shown.artist, shown.artistSource),
    groupOverride: s.edits?.groupArtist ?? null,
    key: shown.key,
    source: s.song.source,
    savedAt: s.savedAt,
    updatedAt: s.updatedAt,
  };
}

export function sortSummaries(list: SavedSongSummary[]): SavedSongSummary[] {
  return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Keeps only what the app uses: the first source chord shape per chord (UG sends up to 3). */
export function compactSong(song: Song): Song {
  const sv = song.sourceVoicings ?? {};
  if (!Object.values(sv).some((v) => v.length > 1)) return song;
  return { ...song, sourceVoicings: Object.fromEntries(Object.entries(sv).map(([k, v]) => [k, v.slice(0, 1)])) };
}

/**
 * The library entry after saving `input`, given the existing entry for the same song (if any).
 * Saving another version of a song replaces it; bar counts and sheet edits are dropped then, since they belong
 * to the old sheet. Storage backends look up `existing` themselves (by song id, then by song key).
 */
export function upsertEntry(
  existing: SavedSong | undefined,
  input: { song: Song; prefs: SongPrefs; query: SearchQuery | null; edits?: SongEdits },
  newId: () => string,
): SavedSong {
  const { prefs, query, edits } = input;
  const song = compactSong(input.song);
  const now = new Date().toISOString();
  if (existing) {
    const sameVersion = existing.song.id === song.id;
    return {
      ...existing,
      song,
      prefs: sameVersion ? prefs : { ...prefs, chordBeats: {} },
      edits: edits ?? (sameVersion ? existing.edits : undefined),
      query: query ?? existing.query,
      updatedAt: now,
    };
  }
  return { id: newId(), song, prefs, edits, query, savedAt: now, updatedAt: now };
}

/** Finds the entry for the same song: same song id first, then same song key (another version). */
export function findSameSong(songs: SavedSong[], song: Song): SavedSong | undefined {
  const key = savedSongKey(song);
  return songs.find((s) => s.song.id === song.id) ?? songs.find((s) => savedSongKey(s.song) === key);
}

/** Array version of upsertEntry (mutates `songs`). */
export function upsertSong(
  songs: SavedSong[],
  input: { song: Song; prefs: SongPrefs; query: SearchQuery | null; edits?: SongEdits },
  newId: () => string,
): SavedSong {
  const existing = findSameSong(songs, input.song);
  const entry = upsertEntry(existing, input, newId);
  if (existing) songs[songs.indexOf(existing)] = entry;
  else songs.push(entry);
  return entry;
}

/**
 * What to do with one incoming entry when merging libraries: newer copy wins, local id is kept.
 * Returns the entry to store, or null when the local copy is as new or newer.
 */
export function mergeEntry(local: SavedSong | undefined, incoming: SavedSong): SavedSong | null {
  if (!local) return { ...incoming, song: compactSong(incoming.song) };
  if (incoming.updatedAt > local.updatedAt) return { ...incoming, song: compactSong(incoming.song), id: local.id };
  return null;
}

/**
 * Merges `incoming` into `songs` (mutates `songs`). Same song = same entry id, same song id, or same song key.
 * The more recently updated copy wins. Returns counts for a friendly summary.
 */
export function mergeLibrary(songs: SavedSong[], incoming: SavedSong[]): { added: number; updated: number; unchanged: number } {
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const inc of incoming) {
    if (!inc?.song?.id || !inc.song.content) continue;
    const key = savedSongKey(inc.song);
    const idx = songs.findIndex((s) => s.id === inc.id || s.song.id === inc.song.id || savedSongKey(s.song) === key);
    const next = mergeEntry(idx < 0 ? undefined : songs[idx], inc);
    if (!next) unchanged++;
    else if (idx < 0) {
      songs.push(next);
      added++;
    } else {
      songs[idx] = next;
      updated++;
    }
  }
  return { added, updated, unchanged };
}

export const LIBRARY_FILE_FORMAT = 'allstarguitar-library';

/** A whole library as one portable file. */
export interface LibraryFile {
  format: typeof LIBRARY_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  songs: SavedSong[];
}

export function makeLibraryFile(songs: SavedSong[]): LibraryFile {
  return { format: LIBRARY_FILE_FORMAT, version: 1, exportedAt: new Date().toISOString(), songs };
}

/** Reads a library file (throws a friendly error if it isn't one). */
export function parseLibraryFile(text: string): LibraryFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't an AllStarGuitar library (not valid JSON).");
  }
  const f = data as Partial<LibraryFile>;
  if (f?.format !== LIBRARY_FILE_FORMAT || !Array.isArray(f.songs)) throw new Error("That file isn't an AllStarGuitar library.");
  return f as LibraryFile;
}
