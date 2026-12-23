import type { SavedSong, SavedSongSummary, SearchQuery, Song, SongEdits, SongPrefs } from '@asg/core';
import { api } from '../api/client';
import { isNative } from '../platform/native';
import { deviceStorage } from '../platform/storage';
import { deviceLibrary } from './deviceLibrary';

/**
 * Where your saved songs live:
 * - 'server': on the computer running AllStarGuitar (default in the browser)
 * - 'device': on this phone/browser, works offline (default in the Android app)
 */
export type LibraryMode = 'server' | 'device';

export function libraryMode(): LibraryMode {
  return deviceStorage.get<LibraryMode>('libraryMode', isNative() ? 'device' : 'server');
}

export function setLibraryMode(mode: LibraryMode): void {
  deviceStorage.set('libraryMode', mode);
}

const server = {
  all: async () => (await api.library.exportAll()).songs,
  list: () => api.library.list(),
  get: (id: string) => api.library.get(id),
  save: (song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits) => api.library.save(song, prefs, query, edits),
  update: (id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }) => api.library.update(id, patch),
  remove: (id: string) => api.library.remove(id),
  merge: (songs: SavedSong[]) => api.library.importAll({ format: 'allstarguitar-library', version: 1, exportedAt: new Date().toISOString(), songs }),
};

const pick = () => (libraryMode() === 'device' ? deviceLibrary : server);

/** The library the app is currently using. Components talk to this, never to a specific store. */
export const library = {
  all: (): Promise<SavedSong[]> => pick().all(),
  list: (): Promise<SavedSongSummary[]> => pick().list(),
  get: async (id: string): Promise<SavedSong> => {
    const s = await pick().get(id);
    if (!s) throw new Error('That song is no longer in your library.');
    return s;
  },
  save: (song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits): Promise<SavedSong> =>
    pick().save(song, prefs, query, edits),
  update: (id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }) => pick().update(id, patch),
  remove: async (id: string): Promise<void> => {
    await pick().remove(id);
  },
  merge: (songs: SavedSong[]) => pick().merge(songs),
};
