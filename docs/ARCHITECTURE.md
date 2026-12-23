# Architecture

## Pieces

| Package | What it does | Runs on |
|---|---|---|
| `@asg/core` | Chord parsing, transpose, key detection, tunings, capo math, chord-shape generator, chord-sheet parser, strum patterns, API types | anywhere (pure TS) |
| `@asg/server` | Fetches and ranks chord sheets, merges strumming from several versions, reconciles tempo, stores the library | Node |
| `@asg/web` | The UI, audio synth and playback | browser / Android WebView |

### Why a server?
Browsers can't fetch other sites directly (CORS), and the Android app needs the same data. Both clients call one API, so scraping logic and caching live in one place.

## Key ideas

**Pitch model** (`core/src/capo.ts`): `sounding = written chord + transpose + capo + tuning offset`.
A tuning's offset is how far it sounds from standard for chord-naming purposes (Eb tuning = −1; Drop D = 0, since its shapes differ).
Capo advice solves this for the capo: `capo = songCapo + songTuningOffset − transpose − userTuningOffset`.

**Chord shapes** (`core/src/voicings.ts`) are generated for any tuning by searching 4-fret windows and scoring playability, so ukulele and alternate tunings need no chord tables. Shapes written in the sheet are shown first when they apply.

**Ranking**: rating weighted by vote count (Bayesian average), artist/movie match first.

**Storage**: the server keeps saved songs in SQLite (`node:sqlite`, `apps/server/src/services/sqliteLibrary.ts`): one row
per song with a summary column for lists and the full entry as JSON. The phone uses IndexedDB with separate `songs` and
`summaries` stores (`apps/web/src/platform/db.ts`). Both apply the same rules from `packages/core/src/library.ts`
(one entry per song, newest-wins merge) and rebuild summaries when `SUMMARY_VERSION` changes. Sync is incremental
(`GET /api/library/changes?since=`).

**Sources** are plugins (`server/src/providers/types.ts`): add a `ChordProvider` or `TempoProvider` and register it in `songService.ts`.

## API (v1)

| Method | Path | |
|---|---|---|
| GET | `/api/search?title=&artist=` | ranked versions |
| GET | `/api/song?url=` | full song (sheet, key, tuning, capo, strumming, tempo, other versions) |
| GET/POST | `/api/library` | list / save song + settings |
| GET/PATCH/DELETE | `/api/library/:id` | read / update settings / remove |
| GET | `/api/song/review?url=` | what ~10 other versions say about each part ("look again") |
| GET | `/api/library/export` | whole library as a library file |
| POST | `/api/library/import` | merge a library file (newest copy of each song wins) |
| GET | `/api/library/changes?since=` | songs changed since a time (incremental sync) |
| GET/PATCH | `/api/import` | import queue status / pause, batch size, wait |
| POST | `/api/import/jobs` | add songs to the import queue (skips ones already saved) |
| POST | `/api/import/run-now`, `/retry-failed`, `/clear` | queue controls |
| GET | `/api/health` | status, plus Wi-Fi addresses when started with `dev:lan` |

Types for every response are in `packages/core/src/types.ts`.

## Android

Capacitor wraps `apps/web` (project in `apps/web/android`). See [ANDROID.md](ANDROID.md) for building and connecting.

- `apps/web/src/platform/` holds the device-specific bits (native detection, wake lock via keep-awake plugin, IndexedDB store).
- `apps/web/src/library/` picks where saved songs live: on the server, or on the device (default in the app). Sync and
  library files use the shared rules in `packages/core/src/library.ts`, so both sides behave the same.
- Requests from the app go through Capacitor's native HTTP (no CORS / mixed-content issues); the server address is set at runtime in Settings.
