/**
 * API contract between the server and any client (web now, Android later).
 * Keep these JSON-serialisable; bump API_VERSION on breaking changes.
 */
import type { SourceRef, StrumPattern } from './strum';
import type { InstrumentId } from './tuning';
import type { Voicing } from './voicings';

export const API_VERSION = 1;

export interface SearchQuery {
  title: string;
  /** Artist, band, or movie/album name. */
  artist?: string;
}

export interface SearchResultItem {
  source: SourceRef;
  /** Source-specific id (e.g. UG tab id). */
  id: string;
  url: string;
  title: string;
  artist: string;
  version: number;
  rating: number;
  votes: number;
  /** Ranking score used to pick the "highest rated" version (rating weighted by vote count). */
  score: number;
  key: string | null;
  artistMatch: boolean;
}

export interface SearchResponse {
  query: SearchQuery;
  results: SearchResultItem[];
}

export interface TempoSource {
  source: SourceRef;
  bpm: number;
  note?: string;
}

export interface TempoInfo {
  /** Best guess, or null if nobody knows. */
  bpm: number | null;
  sources: TempoSource[];
}

export interface Song {
  /** Stable id: `${sourceId}:${sourceSongId}`. */
  id: string;
  source: SourceRef;
  title: string;
  artist: string;
  /** Movie or album, when known (e.g. split out of "Aashiqui 2 - Tum Hi Ho"). */
  album?: string | null;
  /** Where `artist` came from: the chord site, the sheet's own credits, or a music catalogue lookup. */
  artistSource?: 'source' | 'sheet' | 'catalog';
  /** Title/artist exactly as the chord site lists them (e.g. "Misc Soundtrack"). */
  sourceTitle?: string;
  sourceArtist?: string;
  version: number | null;
  rating: number | null;
  votes: number | null;
  url: string | null;
  /** Key the recording sounds in (what you hear), e.g. "F#m". */
  key: string | null;
  keySource: 'source' | 'detected' | 'user' | null;
  /** Capo used by the chord sheet. */
  capo: number;
  /** Tuning as written by the source, lowest string first, e.g. "E A D G B E". */
  tuning: { name: string; value: string };
  difficulty: string | null;
  /** Raw chord-sheet markup ([ch]..[/ch], [tab]..[/tab], [Section]). Parse with parseSheet(). */
  content: string;
  /** Guitar shapes suggested by the source, keyed by chord name. */
  sourceVoicings: Record<string, Voicing[]>;
  strumPatterns: StrumPattern[];
  tempo: TempoInfo;
  /** Other versions of the same song, best first. */
  alternatives: SearchResultItem[];
  fetchedAt: string;
}

/** Per-song user settings. Saved with library entries so a song reopens exactly as you left it. */
export interface SongPrefs {
  instrument: InstrumentId;
  tuningId: string;
  transpose: number;
  capo: number;
  strumPatternId: string | null;
  /** User-edited patterns for this song. */
  customPatterns: StrumPattern[];
  bpm: number | null;
  scrollSpeed: number;
  fontScale: number;
  /** Chosen voicing index per displayed chord name. */
  voicingChoice: Record<string, number>;
  leftHanded: boolean;
  /** User-set chord lengths in beats, keyed by TimedChord.id. Missing = estimated. */
  chordBeats?: Record<string, number>;
}

/**
 * User corrections layered over the fetched song. The original stays untouched so any part can be reset.
 * Apply with applySongEdits().
 */
export interface SongEdits {
  title?: string;
  artist?: string;
  album?: string;
  /** Library group (singer) to file this song under, instead of the automatic pick. */
  groupArtist?: string;
  /** Replacement chord sheet (edited by hand, or taken from another version). */
  content?: string;
  sourceVoicings?: Record<string, Voicing[]>;
  /** Where replacement chords came from, if another version. */
  contentFrom?: { label: string; url: string | null };
  key?: string;
  capo?: number;
  tuning?: { name: string; value: string };
  bpm?: number;
  /** Patterns added via "look again". */
  extraPatterns?: StrumPattern[];
  /** Source patterns the user marked as wrong. */
  hiddenPatternIds?: string[];
}

export type SongPart = 'details' | 'chords' | 'strumming' | 'key' | 'tempo' | 'tuning';

export interface ReviewVersion {
  item: SearchResultItem;
  key: string | null;
  capo: number;
  tuning: { name: string; value: string };
  content: string;
  sourceVoicings: Record<string, Voicing[]>;
  /** Distinct chords, in order. */
  chords: string[];
  isCurrent: boolean;
}

/** A value suggested by one or more sources ("F#m - v1, v3, v4"). */
export interface Candidate<T> {
  value: T;
  sources: string[];
}

/** Everything other versions/sources say about a song, for "look again". */
export interface SongReview {
  versions: ReviewVersion[];
  patterns: Candidate<StrumPattern>[];
  keys: Candidate<string>[];
  tempos: Candidate<number>[];
  setups: Candidate<{ capo: number; tuning: { name: string; value: string } }>[];
}

export interface SavedSong {
  id: string;
  song: Song;
  prefs: SongPrefs;
  edits?: SongEdits;
  query: SearchQuery | null;
  savedAt: string;
  updatedAt: string;
}

export interface SavedSongSummary {
  id: string;
  /** Song.id of the saved song, to tell whether a search result is already saved. */
  songId: string;
  /** songKey() of the song: same for every version of it. */
  songKey: string;
  title: string;
  artist: string;
  album: string | null;
  /** Possible singers to group under, best first (see singerCandidates()). */
  singers: string[];
  /** Group chosen by the user, if any. */
  groupOverride: string | null;
  key: string | null;
  source: SourceRef;
  savedAt: string;
  updatedAt: string;
}

export interface ApiError {
  error: string;
  detail?: string;
}

/* ---------- Background import queue ---------- */

export interface ImportJobVersion {
  tabId: string;
  url: string;
  rating?: number;
  votes?: number;
  version?: number;
}

/** One song to import (all of the user's saved versions of it). */
export interface ImportJob {
  id: string;
  /** songKey() - one job per song. */
  key: string;
  title: string;
  artist: string;
  versions: ImportJobVersion[];
  /** Specific tab id to import, or absent for the best-rated version. */
  choice?: string;
  state: 'queued' | 'working' | 'done' | 'failed';
  message?: string;
  addedAt: string;
  finishedAt?: string;
}

export interface ImportQueueState {
  jobs: ImportJob[];
  /** Songs per batch. */
  batchSize: number;
  /** Wait between batches. */
  intervalMinutes: number;
  paused: boolean;
  /** Finish the batch that's running, then pause. */
  pauseAfterBatch: boolean;
  /** When the next batch starts (ISO), or null if nothing is waiting. */
  nextRunAt: string | null;
  /** e.g. "Ultimate Guitar asked us to slow down - resuming at 14:30". */
  note: string | null;
  running: boolean;
}
