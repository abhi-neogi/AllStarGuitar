import { defaultPrefs, type ImportJob, type ImportQueueState, rankScore, type Song } from '@asg/core';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cooldownUntil, UpstreamError } from '../http';
import type { LibraryRepository } from './library';
import { chordProviders, getSong } from './songService';

const UG_HOST = 'tabs.ultimate-guitar.com';
/** Pause between songs inside a batch. */
const SONG_GAP_MS = 5000;
/** Imports read fewer extra versions (for strumming) than normal searches, to go easy on UG. */
const IMPORT_EXTRA_VERSIONS = 2;
const DEFAULTS = { batchSize: 5, intervalMinutes: 10 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

type Persisted = Omit<ImportQueueState, 'running'>;

/**
 * Background importer: imports a few songs, waits, imports a few more - so big imports don't trip
 * Ultimate Guitar's rate limit. Runs while the server is up and resumes after a restart.
 */
export class ImportQueue {
  private state: Persisted = { jobs: [], ...DEFAULTS, paused: false, pauseAfterBatch: false, nextRunAt: null, note: null };
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly file: string;

  private readonly fetchSong: (job: ImportJob) => Promise<Song>;
  private readonly minuteMs: number;
  private readonly gapMs: number;

  /** `opts` exist for tests (fake fetcher, faster clock). */
  constructor(
    dataDir: string,
    private library: LibraryRepository,
    opts: { fetchSong?: (job: ImportJob) => Promise<Song>; minuteMs?: number; gapMs?: number } = {},
  ) {
    this.file = path.join(dataDir, 'import-queue.json');
    this.fetchSong = opts.fetchSong ?? ((job) => this.fetchBest(job));
    this.minuteMs = opts.minuteMs ?? 60_000;
    this.gapMs = opts.gapMs ?? SONG_GAP_MS;
  }

  async init(): Promise<void> {
    try {
      this.state = { ...this.state, ...(JSON.parse(await readFile(this.file, 'utf8')) as Persisted) };
    } catch {
      // first run
    }
    // A song that was mid-import when the server stopped goes back in the queue.
    this.state.jobs.forEach((j) => j.state === 'working' && (j.state = 'queued'));
    this.schedule();
  }

  status(): ImportQueueState {
    return { ...this.state, running: this.running };
  }

  private writes: Promise<void> = Promise.resolve();

  /** Saves the queue to disk. Writes are serialised so overlapping saves can't clash. */
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state, null, 2);
    const run = this.writes.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot);
      await rename(tmp, this.file);
    });
    this.writes = run.catch(() => undefined);
    return run;
  }

  /**
   * Queues songs. Songs already in the library (same song, or any of its versions) are skipped
   * unless `force` is set (an explicit re-import).
   */
  async add(
    items: (Pick<ImportJob, 'key' | 'title' | 'artist' | 'versions' | 'choice'> & { force?: boolean })[],
  ): Promise<ImportQueueState & { skipped: number }> {
    const now = new Date().toISOString();
    const lib = await this.library.list();
    const keys = new Set(lib.map((l) => l.songKey));
    const ids = new Set(lib.map((l) => l.songId));
    let skipped = 0;
    for (const { force, ...it } of items) {
      if (!force && (keys.has(it.key) || it.versions.some((v) => ids.has(`ultimate-guitar:${v.tabId}`)))) {
        skipped++;
        continue;
      }
      // One job per song: re-adding replaces a queued/failed/finished job for the same song.
      const existing = this.state.jobs.find((j) => j.key === it.key && j.state !== 'working');
      const job: ImportJob = { id: existing?.id ?? randomUUID(), ...it, state: 'queued', addedAt: now };
      if (existing) Object.assign(existing, job, { message: undefined, finishedAt: undefined });
      else if (!this.state.jobs.some((j) => j.key === it.key)) this.state.jobs.push(job);
    }
    // If nothing is scheduled, start right away.
    if (!this.state.nextRunAt) this.state.nextRunAt = now;
    await this.persist();
    this.schedule();
    return { ...this.status(), skipped };
  }

  async update(patch: { paused?: boolean; pauseAfterBatch?: boolean; batchSize?: number; intervalMinutes?: number }): Promise<ImportQueueState> {
    if (patch.batchSize !== undefined) this.state.batchSize = Math.max(1, Math.min(100, Math.round(patch.batchSize)));
    if (patch.intervalMinutes !== undefined) this.state.intervalMinutes = Math.max(1, Math.min(240, Math.round(patch.intervalMinutes)));
    if (patch.paused !== undefined) {
      this.state.paused = patch.paused;
      if (!patch.paused) this.state.pauseAfterBatch = false;
    }
    if (patch.pauseAfterBatch !== undefined) {
      // Nothing running: "after this batch" is simply now.
      if (patch.pauseAfterBatch && !this.running) this.state.paused = true;
      else this.state.pauseAfterBatch = patch.pauseAfterBatch;
    }
    await this.persist();
    this.schedule();
    return this.status();
  }

  /** Starts the next batch now (still respecting a rate-limit cool-down). */
  async runNow(): Promise<ImportQueueState> {
    this.state.paused = false;
    this.state.nextRunAt = new Date().toISOString();
    await this.persist();
    this.schedule();
    return this.status();
  }

  async retryFailed(): Promise<ImportQueueState> {
    this.state.jobs.forEach((j) => {
      if (j.state === 'failed') Object.assign(j, { state: 'queued', message: undefined, finishedAt: undefined });
    });
    if (!this.state.nextRunAt) this.state.nextRunAt = new Date().toISOString();
    await this.persist();
    this.schedule();
    return this.status();
  }

  /** Removes finished jobs, or (all=true) everything that isn't currently importing. */
  async clear(all = false): Promise<ImportQueueState> {
    this.state.jobs = this.state.jobs.filter((j) => j.state === 'working' || (!all && (j.state === 'queued' || j.state === 'failed')));
    if (!this.state.jobs.some((j) => j.state === 'queued')) this.state.nextRunAt = null;
    await this.persist();
    this.schedule();
    return this.status();
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.running || this.state.paused) return;
    if (!this.state.jobs.some((j) => j.state === 'queued')) {
      this.state.nextRunAt = null;
      return;
    }
    const planned = this.state.nextRunAt ? Date.parse(this.state.nextRunAt) : Date.now();
    const at = Math.max(planned, cooldownUntil(UG_HOST));
    this.timer = setTimeout(() => void this.runBatch(), Math.max(0, at - Date.now()));
  }

  private async runBatch() {
    if (this.running) return;
    this.running = true;
    this.state.note = null;
    let rateLimitedUntil = 0;
    try {
      for (let n = 0; n < this.state.batchSize && !this.state.paused; n++) {
        const job = this.state.jobs.find((j) => j.state === 'queued');
        if (!job) break;
        if (n > 0) await sleep(this.gapMs);
        job.state = 'working';
        await this.persist();
        try {
          const song = await this.fetchSong(job);
          await this.library.save(song, defaultPrefs(song), { title: song.title, artist: song.artist });
          Object.assign(job, { state: 'done', message: `v${song.version ?? '?'} · ${song.artist}`, finishedAt: new Date().toISOString() });
        } catch (e) {
          if (e instanceof UpstreamError && e.status === 429) {
            // Not this song's fault: put it back and wait out the cool-down.
            job.state = 'queued';
            rateLimitedUntil = e.retryAt ?? Date.now() + 30 * this.minuteMs;
            break;
          }
          Object.assign(job, { state: 'failed', message: e instanceof Error ? e.message : String(e), finishedAt: new Date().toISOString() });
        }
        await this.persist();
      }
    } finally {
      this.running = false;
      const next = rateLimitedUntil || Date.now() + this.state.intervalMinutes * this.minuteMs;
      this.state.nextRunAt = new Date(next).toISOString();
      if (rateLimitedUntil) this.state.note = `Ultimate Guitar asked us to slow down. Resuming at ${clock(rateLimitedUntil)}.`;
      if (this.state.pauseAfterBatch) {
        this.state.paused = true;
        this.state.pauseAfterBatch = false;
      }
      await this.persist();
      this.schedule();
    }
  }

  /** The chosen version, or the best-rated of the user's saved versions. */
  private async fetchBest(job: ImportJob): Promise<Song> {
    const ug = chordProviders[0];
    let target = job.choice ? job.versions.find((v) => v.tabId === job.choice) : undefined;
    if (!target) {
      const rated = job.versions.filter((v) => v.rating !== undefined);
      if (rated.length === job.versions.length) {
        target = [...rated].sort((a, b) => rankScore(b.rating!, b.votes ?? 0) - rankScore(a.rating!, a.votes ?? 0))[0];
      } else if (job.versions.length > 1) {
        // No ratings from the page: one sheet fetch tells us the ratings of every version.
        const sheet = await ug.fetchSheet(job.versions[0].url);
        const ids = new Set(job.versions.map((v) => v.tabId));
        const scores = new Map([[sheet.id, rankScore(sheet.rating ?? 0, sheet.votes ?? 0)], ...sheet.versions.filter((v) => ids.has(v.id)).map((v) => [v.id, v.score] as const)]);
        target = [...job.versions].sort((a, b) => (scores.get(b.tabId) ?? 0) - (scores.get(a.tabId) ?? 0))[0];
      } else target = job.versions[0];
    }
    return getSong(target.url, { extraVersions: IMPORT_EXTRA_VERSIONS });
  }
}
