import type { ImportJob, ImportQueueState, LibraryFile, SavedSong, SavedSongSummary, SearchQuery, SearchResponse, Song, SongEdits, SongPrefs, SongReview } from '@asg/core';
import { apiBase } from '../config';
import { isNative } from '../platform/native';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const base = apiBase();
  // In the phone app there's no server on the same origin: it must be set in Settings.
  if (!base && isNative()) {
    throw new ApiError('Not connected to your AllStarGuitar computer. Open Settings to connect, or use songs saved on this phone.', 0);
  }
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(
      isNative()
        ? `Can't reach your AllStarGuitar computer at ${base}. Is it on the same Wi-Fi with the server running?`
        : 'Cannot reach the AllStarGuitar server. Is it running (npm run dev)?',
      0,
    );
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

const qs = (o: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();

/** Typed API client. The Android app uses the same calls against a configurable base URL. */
export const api = {
  health: () => request<{ ok: boolean; apiVersion: number; addresses: string[] }>('/api/health'),
  search: (q: SearchQuery) => request<SearchResponse>(`/api/search?${qs({ title: q.title, artist: q.artist })}`),
  song: (url: string) => request<Song>(`/api/song?${qs({ url })}`),
  /** What other versions/sources say about each part of a song ("look again"). */
  review: (url: string) => request<SongReview>(`/api/song/review?${qs({ url })}`),
  /** Background import queue on the server. */
  imports: {
    status: () => request<ImportQueueState>('/api/import'),
    /** Songs already in the library are skipped unless `force` (re-import) is set. */
    add: (jobs: (Pick<ImportJob, 'key' | 'title' | 'artist' | 'versions' | 'choice'> & { force?: boolean })[]) =>
      request<ImportQueueState & { skipped: number }>('/api/import/jobs', { method: 'POST', body: JSON.stringify({ jobs }) }),
    update: (patch: { paused?: boolean; pauseAfterBatch?: boolean; batchSize?: number; intervalMinutes?: number }) =>
      request<ImportQueueState>('/api/import', { method: 'PATCH', body: JSON.stringify(patch) }),
    runNow: () => request<ImportQueueState>('/api/import/run-now', { method: 'POST' }),
    retryFailed: () => request<ImportQueueState>('/api/import/retry-failed', { method: 'POST' }),
    clear: (all = false) => request<ImportQueueState>('/api/import/clear', { method: 'POST', body: JSON.stringify({ all }) }),
  },
  library: {
    list: () => request<SavedSongSummary[]>('/api/library'),
    get: (id: string) => request<SavedSong>(`/api/library/${encodeURIComponent(id)}`),
    save: (song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits) =>
      request<SavedSong>('/api/library', { method: 'POST', body: JSON.stringify({ song, prefs, query, edits }) }),
    update: (id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }) =>
      request<SavedSong>(`/api/library/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    remove: (id: string) => request<void>(`/api/library/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    exportAll: () => request<LibraryFile>('/api/library/export'),
    /** Songs changed since `since` (all songs when omitted); `now` is the next `since`. */
    changes: (since?: string) =>
      request<{ now: string; songs: SavedSong[] }>(`/api/library/changes${since ? `?since=${encodeURIComponent(since)}` : ''}`),
    importAll: (file: LibraryFile) =>
      request<{ added: number; updated: number; unchanged: number }>('/api/library/import', { method: 'POST', body: JSON.stringify(file) }),
  },
};
