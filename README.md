# AllStarGuitar

Type a song title and an artist (or movie). AllStarGuitar picks the highest-rated chord sheet online and shows it with
chord diagrams (guitar, ukulele, piano, any tuning), transpose and capo advice, strumming patterns with tempo,
auto-scroll and play-along. Save songs to a library you can search, group by singer or movie, and edit;
import your Ultimate Guitar "My Tabs"; and take it all to your phone with the Android app.

- **[Features](docs/FEATURES.md)**: everything the app does, in detail
- **[Changelog](CHANGELOG.md)**: what changed and when
- **[Android app](docs/ANDROID.md)**: building, installing and connecting the phone

## Run it

Requires Node 22+.

```bash
npm install
npm run dev          # API on :8790, website on http://localhost:5174
npm run dev:lan      # same, but reachable from your phone on the same Wi-Fi
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Tests for the core music logic |
| `npm run typecheck` | Type-checks all packages |
| `npm run build` | Production web build (then `npm start -w @asg/server` serves API + site on :8790) |
| `npm run android:build` | Builds the Android app (APK) |
| `npm run android:install` | Installs it on the connected phone |
| `npm run android:open` | Opens the Android project in Android Studio |

Saved songs are stored in a SQLite database, `apps/server/data/library.db` (back it up by copying it, or use Settings → Export library file). The import queue is in `apps/server/data/import-queue.json`. Fetched pages are cached in `apps/server/.cache/`.

## Layout

```
packages/core   Shared TypeScript music logic + API types (no browser/Node code)
apps/server     Node/Express API: chord + tempo sources, ranking, saved library
apps/web        React + Vite website (mobile-first), also packaged as the Android app (apps/web/android)
docs/           Features, architecture, Android guide
CHANGELOG.md    History of changes
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together.

## Keeping the docs current

Every change adds an entry to [CHANGELOG.md](CHANGELOG.md) (newest first) and updates [docs/FEATURES.md](docs/FEATURES.md) so it describes the app as it is now.

Note: chord sheets come from Ultimate Guitar and tempo from SongBPM. This is meant for personal use; respect those sites' terms.
