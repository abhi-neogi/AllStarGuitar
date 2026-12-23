import {
  type Candidate,
  chordSequence,
  detectKey,
  formatKey,
  matchTuning,
  parseKey,
  parseSheet,
  patternSignature,
  type ReviewVersion,
  type SongReview,
  type StrumPattern,
  transposeKey,
  uniqueChords,
} from '@asg/core';
import { UpstreamError } from '../http';
import { SongBpmProvider } from '../providers/songBpm';
import type { ChordSheetResult } from '../providers/types';
import { UltimateGuitarProvider } from '../providers/ultimateGuitar';
import { rankResults } from './songService';

const ug = new UltimateGuitarProvider();
const songBpm = new SongBpmProvider();

/** How many versions "look again" reads (the page cache makes repeats free). */
const REVIEW_VERSIONS = 10;

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

class Tally<T> {
  private map = new Map<string, Candidate<T>>();
  add(key: string, value: T, source: string) {
    const c = this.map.get(key) ?? { value, sources: [] };
    if (!c.sources.includes(source)) c.sources.push(source);
    this.map.set(key, c);
  }
  list(): Candidate<T>[] {
    return [...this.map.values()].sort((a, b) => b.sources.length - a.sources.length);
  }
}

const label = (s: ChordSheetResult) => `v${s.version ?? '?'}${s.votes ? ` (${s.votes} votes)` : ''}`;
const normKey = (k: string | null) => {
  const p = parseKey(k);
  return p ? formatKey(p) : null;
};

/** Reads many versions of a song and collects what each says about chords, strumming, key, tempo and capo. */
export async function reviewSong(url: string): Promise<SongReview> {
  if (!ug.canFetch(url)) throw new UpstreamError('Unsupported source URL', 400);
  const current = await ug.fetchSheet(url);
  const others = rankResults(current.versions.filter((v) => v.id !== current.id)).slice(0, REVIEW_VERSIONS - 1);
  const [fetched, tempoHit] = await Promise.all([
    mapLimit(others, 3, (v) => ug.fetchSheet(v.url).catch(() => null)),
    songBpm.lookup(current.title, current.artist).catch(() => null),
  ]);
  const sheets = [current, ...fetched.filter((s): s is ChordSheetResult => s !== null)];

  const versions: ReviewVersion[] = [];
  const patterns = new Tally<StrumPattern>();
  const keys = new Tally<string>();
  const tempos = new Tally<number>();
  const setups = new Tally<{ capo: number; tuning: { name: string; value: string } }>();

  for (const s of sheets) {
    const name = label(s);
    const sheet = parseSheet(s.content);
    const item = current.versions.find((v) => v.id === s.id) ?? {
      source: s.source, id: s.id, url: s.url, title: s.title, artist: s.artist, version: s.version ?? 1,
      rating: s.rating ?? 0, votes: s.votes ?? 0, score: 0, key: s.key, artistMatch: true,
    };
    versions.push({
      item,
      key: s.key,
      capo: s.capo,
      tuning: s.tuning,
      content: s.content,
      sourceVoicings: s.sourceVoicings,
      chords: uniqueChords(sheet),
      isCurrent: s.id === current.id,
    });

    for (const p of s.strumPatterns) patterns.add(patternSignature(p), p, name);
    for (const p of s.strumPatterns) if (p.bpm) tempos.add(String(p.bpm), p.bpm, `${name} strumming`);

    const k = normKey(s.key);
    if (k) keys.add(k, k, `${name} (listed)`);
    const written = detectKey(chordSequence(sheet).map((c) => c.chord));
    if (written) {
      const detected = formatKey(transposeKey(written, s.capo + matchTuning(s.tuning.value).offset));
      keys.add(detected, detected, `${name} (from its chords)`);
    }
    setups.add(`${s.capo}|${s.tuning.value}`, { capo: s.capo, tuning: s.tuning }, name);
  }
  if (tempoHit) {
    tempos.add(String(tempoHit.bpm), tempoHit.bpm, 'SongBPM');
    if (tempoHit.bpm > 130) tempos.add(String(Math.round(tempoHit.bpm / 2)), Math.round(tempoHit.bpm / 2), 'SongBPM (half-time)');
  }

  return { versions, patterns: patterns.list(), keys: keys.list(), tempos: tempos.list(), setups: setups.list() };
}
