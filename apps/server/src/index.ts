import { API_VERSION, makeLibraryFile, parseLibraryFile, type SearchQuery, type Song, type SongEdits, type SongPrefs } from '@asg/core';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config';
import { UpstreamError } from './http';
import { ImportQueue } from './services/importQueue';
import { SqliteLibrary } from './services/sqliteLibrary';
import { reviewSong } from './services/reviewService';
import { getSong, search } from './services/songService';

const app = express();
const library = new SqliteLibrary(config.dataDir);
const importQueue = new ImportQueue(config.dataDir, library);
void importQueue.init();

app.use(cors({ origin: config.corsOrigins }));
app.use(express.json({ limit: '50mb' })); // whole-library uploads can be large

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const chordUrlOk = (u: string) => /^https:\/\/tabs\.ultimate-guitar\.com\/tab\//.test(u);

/** Wi-Fi/LAN addresses a phone can use - only when the server listens beyond this computer (HOST=0.0.0.0). */
function lanAddresses(): string[] {
  if (config.host === '127.0.0.1' || config.host === 'localhost') return [];
  return Object.values(networkInterfaces())
    .flat()
    .filter((n): n is NonNullable<typeof n> => !!n && n.family === 'IPv4' && !n.internal)
    .map((n) => `http://${n.address}:${config.port}`);
}

app.get('/api/health', (_req, res) => res.json({ ok: true, apiVersion: API_VERSION, addresses: lanAddresses() }));

app.get(
  '/api/search',
  wrap(async (req, res) => {
    const title = str(req.query.title);
    const artist = str(req.query.artist);
    if (!title) return res.status(400).json({ error: 'Please enter a song title' });
    res.json(await search({ title, artist: artist || undefined }));
  }),
);

app.get(
  '/api/song',
  wrap(async (req, res) => {
    const url = str(req.query.url, 500);
    if (!url) return res.status(400).json({ error: 'Missing url' });
    res.json(await getSong(url));
  }),
);

app.get(
  '/api/song/review',
  wrap(async (req, res) => {
    const url = str(req.query.url, 500);
    if (!url) return res.status(400).json({ error: 'Missing url' });
    res.json(await reviewSong(url));
  }),
);

// Background import queue (staggered so Ultimate Guitar doesn't rate-limit us).
app.get('/api/import', (_req, res) => res.json(importQueue.status()));
app.post(
  '/api/import/jobs',
  wrap(async (req, res) => {
    const { jobs } = req.body as { jobs?: unknown };
    if (!Array.isArray(jobs) || jobs.length === 0) return res.status(400).json({ error: 'jobs required' });
    const valid = jobs
      .filter((j): j is Parameters<ImportQueue['add']>[0][number] => !!j && typeof j.key === 'string' && Array.isArray(j.versions) && j.versions.length > 0)
      .map((j) => ({
        key: str(j.key, 300),
        title: str(j.title, 300),
        artist: str(j.artist, 300),
        choice: j.choice ? str(j.choice, 30) : undefined,
        force: (j as { force?: unknown }).force === true,
        versions: j.versions.filter((v) => typeof v.url === 'string' && chordUrlOk(v.url)).slice(0, 30),
      }))
      .filter((j) => j.versions.length > 0);
    res.json(await importQueue.add(valid));
  }),
);
app.patch(
  '/api/import',
  wrap(async (req, res) => {
    const { paused, pauseAfterBatch, batchSize, intervalMinutes } = req.body as {
      paused?: boolean;
      pauseAfterBatch?: boolean;
      batchSize?: number;
      intervalMinutes?: number;
    };
    res.json(await importQueue.update({ paused, pauseAfterBatch, batchSize, intervalMinutes }));
  }),
);
app.post('/api/import/run-now', wrap(async (_req, res) => res.json(await importQueue.runNow())));
app.post('/api/import/retry-failed', wrap(async (_req, res) => res.json(await importQueue.retryFailed())));
app.post('/api/import/clear', wrap(async (req, res) => res.json(await importQueue.clear(Boolean((req.body as { all?: boolean })?.all)))));

app.get('/api/library', wrap(async (_req, res) => res.json(await library.list())));

// Whole library as one file (for the phone app, or as a backup).
app.get(
  '/api/library/export',
  wrap(async (_req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="allstarguitar-library-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(makeLibraryFile(await library.all()));
  }),
);

// Songs changed since a time (incremental sync). `now` becomes the caller's next `since`.
app.get(
  '/api/library/changes',
  wrap(async (req, res) => {
    const since = str(req.query.since, 40);
    if (since && Number.isNaN(Date.parse(since))) return res.status(400).json({ error: 'since must be an ISO time' });
    const now = new Date().toISOString();
    res.json({ now, songs: since ? await library.changedSince(since) : await library.all() });
  }),
);

// Merge a library file (or a phone's library) into this one. Newest copy of each song wins.
app.post(
  '/api/library/import',
  wrap(async (req, res) => {
    let file;
    try {
      file = parseLibraryFile(JSON.stringify(req.body));
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
    res.json(await library.merge(file.songs));
  }),
);

app.get(
  '/api/library/:id',
  wrap(async (req, res) => {
    const item = await library.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  }),
);

app.post(
  '/api/library',
  wrap(async (req, res) => {
    const { song, prefs, query, edits } = req.body as { song?: Song; prefs?: SongPrefs; query?: SearchQuery | null; edits?: SongEdits };
    if (!song?.id || !song.content || !prefs) return res.status(400).json({ error: 'song and prefs are required' });
    res.status(201).json(await library.save(song, prefs, query ?? null, edits));
  }),
);

app.patch(
  '/api/library/:id',
  wrap(async (req, res) => {
    const { prefs, edits } = req.body as { prefs?: SongPrefs; edits?: SongEdits };
    if (!prefs && !edits) return res.status(400).json({ error: 'prefs or edits required' });
    const item = await library.update(req.params.id, { prefs, edits });
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  }),
);

app.delete(
  '/api/library/:id',
  wrap(async (req, res) => {
    const ok = await library.remove(req.params.id);
    res.status(ok ? 204 : 404).end();
  }),
);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint' }));

// Serve the built web app (npm run build) so a single process can host everything.
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof UpstreamError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong', detail: err instanceof Error ? err.message : String(err) });
});

app.listen(config.port, config.host, () => {
  console.log(`AllStarGuitar API listening on http://${config.host}:${config.port}`);
});
