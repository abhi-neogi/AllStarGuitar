import { makeLibraryFile, parseLibraryFile } from '@asg/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { api } from '../api/client';
import { apiBase } from '../config';
import { isNative } from '../platform/native';
import { deviceStorage } from '../platform/storage';
import { deviceLibrary } from './deviceLibrary';
import { library } from './index';

type Counts = { added: number; updated: number; unchanged: number };

export const describeCounts = (c: Counts) =>
  `${c.added} added, ${c.updated} updated${c.unchanged ? `, ${c.unchanged} already up to date` : ''}`;

/* Sync bookmarks, per computer address, so the next sync only moves what changed. */
const bookmark = (kind: 'pull' | 'push') => `sync:${kind}:${apiBase()}`;
const getMark = (kind: 'pull' | 'push') => deviceStorage.get<string | null>(bookmark(kind), null);
const setMark = (kind: 'pull' | 'push', iso: string) => deviceStorage.set(bookmark(kind), iso);

/** Copies songs from the computer onto this device. `full` copies everything, otherwise only changes since last time. */
export async function pullFromServer(full = false): Promise<Counts> {
  const { now, songs } = await api.library.changes(full ? undefined : getMark('pull') ?? undefined);
  const result = await deviceLibrary.merge(songs);
  setMark('pull', now);
  return result;
}

/** Sends this device's songs to the computer. `full` sends everything, otherwise only changes since last time. */
export async function pushToServer(full = false): Promise<Counts> {
  const startedAt = new Date().toISOString();
  const songs = await deviceLibrary.changedSince(full ? null : getMark('push'));
  const result = songs.length ? await api.library.importAll(makeLibraryFile(songs)) : { added: 0, updated: 0, unchanged: 0 };
  setMark('push', startedAt);
  return result;
}

/** Two-way sync of just the changes: bring the computer's new songs here, then send this device's changes back. */
export async function syncWithServer(): Promise<{ pulled: Counts; pushed: Counts }> {
  const pulled = await pullFromServer();
  const pushed = await pushToServer();
  return { pulled, pushed };
}

/** Saves the current library as one file: a download in the browser, the share sheet on Android. */
export async function exportLibraryFile(): Promise<number> {
  const songs = await library.all();
  const text = JSON.stringify(makeLibraryFile(songs));
  const name = `allstarguitar-library-${new Date().toISOString().slice(0, 10)}.json`;
  if (isNative()) {
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: 'AllStarGuitar library', files: [uri] });
  } else {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return songs.length;
}

/** Adds the songs from a library file to the current library. */
export async function importLibraryFile(file: File): Promise<Counts> {
  const parsed = parseLibraryFile(await file.text());
  return library.merge(parsed.songs);
}
