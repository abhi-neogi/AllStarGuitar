import {
  chordSequence,
  detectKey,
  formatKey,
  matchTuning,
  parseSheet,
  patternSignature,
  type SearchQuery,
  type SearchResponse,
  type SearchResultItem,
  type Song,
  type StrumPattern,
  type TempoInfo,
  type TempoSource,
  transposeKey,
} from '@asg/core';
import { UpstreamError } from '../http';
import { SongBpmProvider } from '../providers/songBpm';
import type { ChordProvider, ChordSheetResult, TempoProvider } from '../providers/types';
import { UltimateGuitarProvider } from '../providers/ultimateGuitar';
import { resolveCredits } from './artistService';

export const chordProviders: ChordProvider[] = [new UltimateGuitarProvider()];
const tempoProviders: TempoProvider[] = [new SongBpmProvider()];

/** How many extra versions to read when collecting strumming patterns from multiple sources. */
const EXTRA_VERSIONS_FOR_STRUMMING = 3;
const MAX_PATTERNS = 8;

export function rankResults(results: SearchResultItem[]): SearchResultItem[] {
  return [...results].sort((a, b) => Number(b.artistMatch) - Number(a.artistMatch) || b.score - a.score);
}

export async function search(query: SearchQuery): Promise<SearchResponse> {
  const lists = await Promise.all(chordProviders.map((p) => p.search(query).catch(() => [] as SearchResultItem[])));
  return { query, results: rankResults(lists.flat()).slice(0, 30) };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function mergePatterns(groups: StrumPattern[][]): StrumPattern[] {
  const seen = new Set<string>();
  const out: StrumPattern[] = [];
  for (const p of groups.flat()) {
    const sig = patternSignature(p);
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(p);
    if (out.length >= MAX_PATTERNS) break;
  }
  return out;
}

/**
 * Combines tempo from chord-sheet strumming data and tempo sites.
 * Tempo sites often report double-time (e.g. 175 for a song strummed at 88), so we reconcile.
 */
function combineTempo(patternBpm: number | null, patternSource: TempoSource | null, others: TempoSource[]): TempoInfo {
  const sources: TempoSource[] = [];
  if (patternSource) sources.push(patternSource);
  let bpm = patternBpm;
  for (const o of others) {
    let note: string | undefined;
    if (bpm) {
      const ratio = o.bpm / bpm;
      if (ratio > 1.8 && ratio < 2.2) note = `double-time of ~${Math.round(o.bpm / 2)} bpm`;
      else if (ratio > 0.45 && ratio < 0.55) note = `half-time of ~${o.bpm * 2} bpm`;
    }
    sources.push({ ...o, note });
  }
  if (bpm === null && others.length) {
    bpm = others[0].bpm;
    // Strumming at >160 bpm is unusual; the site probably counts double-time.
    if (bpm > 160) {
      sources[sources.length - 1].note = `using half-time ${Math.round(bpm / 2)} bpm for strumming`;
      bpm = Math.round(bpm / 2);
    }
  }
  return { bpm, sources };
}

function soundingKey(sheet: ChordSheetResult): { key: string | null; keySource: Song['keySource'] } {
  if (sheet.key) return { key: sheet.key, keySource: 'source' };
  const written = detectKey(chordSequence(parseSheet(sheet.content)).map((s) => s.chord));
  if (!written) return { key: null, keySource: null };
  const tuning = matchTuning(sheet.tuning.value);
  return { key: formatKey(transposeKey(written, sheet.capo + tuning.offset)), keySource: 'detected' };
}

export async function getSong(url: string, opts: { extraVersions?: number } = {}): Promise<Song> {
  const provider = chordProviders.find((p) => p.canFetch(url));
  if (!provider) throw new UpstreamError('Unsupported source URL', 400);
  const sheet = await provider.fetchSheet(url);

  const alternatives = rankResults(sheet.versions.filter((v) => v.id !== sheet.id));
  const extra = alternatives.slice(0, opts.extraVersions ?? EXTRA_VERSIONS_FOR_STRUMMING);

  const credits = await resolveCredits(sheet.title, sheet.artist, sheet.content);
  const [extraSheets, tempoHits] = await Promise.all([
    Promise.all(extra.map((v) => provider.fetchSheet(v.url).catch(() => null))),
    Promise.all(tempoProviders.map((t) => t.lookup(credits.title, credits.artist).catch(() => null))),
  ]);

  const strumPatterns = mergePatterns([sheet.strumPatterns, ...extraSheets.map((s) => s?.strumPatterns ?? [])]);
  const ownBpm = median(sheet.strumPatterns.map((p) => p.bpm).filter((b): b is number => !!b));
  const anyBpm = ownBpm ?? median(strumPatterns.map((p) => p.bpm).filter((b): b is number => !!b));
  const patternSource: TempoSource | null = anyBpm
    ? { source: { id: provider.source.id, label: `${provider.source.label} strumming data` }, bpm: anyBpm }
    : null;
  const tempo = combineTempo(anyBpm, patternSource, tempoHits.filter((t): t is TempoSource => t !== null));

  return {
    id: `${sheet.source.id}:${sheet.id}`,
    source: sheet.source,
    title: credits.title,
    artist: credits.artist,
    album: credits.album,
    artistSource: credits.artistSource,
    sourceTitle: sheet.title,
    sourceArtist: sheet.artist,
    version: sheet.version,
    rating: sheet.rating,
    votes: sheet.votes,
    url: sheet.url,
    ...soundingKey(sheet),
    capo: sheet.capo,
    tuning: sheet.tuning,
    difficulty: sheet.difficulty,
    content: sheet.content,
    sourceVoicings: sheet.sourceVoicings,
    strumPatterns,
    tempo,
    alternatives,
    fetchedAt: new Date().toISOString(),
  };
}
