import {
  mergeEntry,
  savedSongKey,
  type SavedSong,
  type SavedSongSummary,
  type SearchQuery,
  type Song,
  type SongEdits,
  type SongPrefs,
  SUMMARY_VERSION,
  summarize,
  upsertEntry,
} from '@asg/core';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { LibraryRepository } from './library';

/**
 * Saved songs in SQLite (data/library.db). One row per song: small columns for the list/search,
 * plus the full entry as JSON. Changing one song writes one row, and the list never loads chord sheets.
 */
export class SqliteLibrary implements LibraryRepository {
  private db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(path.join(dataDir, 'library.db'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS songs (
        id         TEXT PRIMARY KEY,
        song_id    TEXT NOT NULL,
        song_key   TEXT NOT NULL,
        summary    TEXT NOT NULL,   -- SavedSongSummary JSON (for the list)
        data       TEXT NOT NULL,   -- full SavedSong JSON
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS songs_song_id ON songs(song_id);
      CREATE INDEX IF NOT EXISTS songs_song_key ON songs(song_key);
      CREATE INDEX IF NOT EXISTS songs_updated ON songs(updated_at);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    this.migrateFromJson(path.join(dataDir, 'library.json'));
    this.refreshSummaries();
    this.compact();
  }

  /** Folds SQLite's temporary change log (library.db-wal) back into library.db so it doesn't grow. */
  private compact() {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  /** Rebuilds the stored list summaries when the summary rules changed (see SUMMARY_VERSION). */
  private refreshSummaries() {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'summary_version'").get() as { value: string } | undefined;
    if (row?.value === String(SUMMARY_VERSION)) return;
    this.transaction(() => {
      const update = this.db.prepare('UPDATE songs SET summary = ? WHERE id = ?');
      for (const r of this.db.prepare('SELECT data FROM songs').all() as { data: string }[]) {
        const s = JSON.parse(r.data) as SavedSong;
        update.run(JSON.stringify(summarize(s)), s.id);
      }
      this.db.prepare("INSERT INTO meta (key, value) VALUES ('summary_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(SUMMARY_VERSION));
    });
  }

  /** One-time move from the old library.json. The old file is kept, renamed, as a backup. */
  private migrateFromJson(file: string) {
    if (!existsSync(file)) return;
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM songs').get() as { n: number }).n;
    if (count > 0) return;
    const { songs } = JSON.parse(readFileSync(file, 'utf8')) as { songs: SavedSong[] };
    this.transaction(() => songs.forEach((s) => this.write(mergeEntry(undefined, s)!)));
    const backup = `${file}.migrated-${new Date().toISOString().slice(0, 10)}.bak`;
    renameSync(file, backup);
    console.log(`Library: moved ${songs.length} songs from library.json to library.db (old file kept as ${path.basename(backup)})`);
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private write(s: SavedSong) {
    this.db
      .prepare(
        `INSERT INTO songs (id, song_id, song_key, summary, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET song_id = excluded.song_id, song_key = excluded.song_key,
           summary = excluded.summary, data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(s.id, s.song.id, savedSongKey(s.song), JSON.stringify(summarize(s)), JSON.stringify(s), s.updatedAt);
  }

  private row(sql: string, ...args: string[]): SavedSong | undefined {
    const r = this.db.prepare(sql).get(...args) as { data: string } | undefined;
    return r ? (JSON.parse(r.data) as SavedSong) : undefined;
  }

  /** Same song: same entry id, same song id (version), or same song key (another version). */
  private findSame(id: string | null, song: Song): SavedSong | undefined {
    return (
      (id ? this.row('SELECT data FROM songs WHERE id = ?', id) : undefined) ??
      this.row('SELECT data FROM songs WHERE song_id = ?', song.id) ??
      this.row('SELECT data FROM songs WHERE song_key = ?', savedSongKey(song))
    );
  }

  async list(): Promise<SavedSongSummary[]> {
    const rows = this.db.prepare('SELECT summary FROM songs ORDER BY updated_at DESC').all() as { summary: string }[];
    return rows.map((r) => JSON.parse(r.summary) as SavedSongSummary);
  }

  async get(id: string): Promise<SavedSong | null> {
    return this.row('SELECT data FROM songs WHERE id = ?', id) ?? null;
  }

  async all(): Promise<SavedSong[]> {
    return (this.db.prepare('SELECT data FROM songs').all() as { data: string }[]).map((r) => JSON.parse(r.data) as SavedSong);
  }

  /** Songs changed after `since` (ISO time), for incremental sync. */
  async changedSince(since: string): Promise<SavedSong[]> {
    return (this.db.prepare('SELECT data FROM songs WHERE updated_at > ?').all(since) as { data: string }[]).map(
      (r) => JSON.parse(r.data) as SavedSong,
    );
  }

  async save(song: Song, prefs: SongPrefs, query: SearchQuery | null, edits?: SongEdits): Promise<SavedSong> {
    return this.transaction(() => {
      const entry = upsertEntry(this.findSame(null, song), { song, prefs, query, edits }, randomUUID);
      this.write(entry);
      return entry;
    });
  }

  async update(id: string, patch: { prefs?: SongPrefs; edits?: SongEdits }): Promise<SavedSong | null> {
    return this.transaction(() => {
      const s = this.row('SELECT data FROM songs WHERE id = ?', id);
      if (!s) return null;
      if (patch.prefs) s.prefs = patch.prefs;
      if (patch.edits) s.edits = patch.edits;
      s.updatedAt = new Date().toISOString();
      this.write(s);
      return s;
    });
  }

  async merge(incoming: SavedSong[]) {
    const result = this.transaction(() => {
      let added = 0;
      let updated = 0;
      let unchanged = 0;
      for (const inc of incoming) {
        if (!inc?.song?.id || !inc.song.content) continue;
        const local = this.findSame(inc.id, inc.song);
        const next = mergeEntry(local, inc);
        if (!next) unchanged++;
        else {
          if (local && local.id !== next.id) this.db.prepare('DELETE FROM songs WHERE id = ?').run(local.id);
          this.write(next);
          if (local) updated++;
          else added++;
        }
      }
      return { added, updated, unchanged };
    });
    if (result.added + result.updated > 50) this.compact();
    return result;
  }

  async remove(id: string): Promise<boolean> {
    return this.db.prepare('DELETE FROM songs WHERE id = ?').run(id).changes > 0;
  }
}
