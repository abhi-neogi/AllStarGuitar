import {
  decodeUgStroke,
  makeVoicing,
  rankScore,
  type SearchQuery,
  type SearchResultItem,
  type SourceRef,
  type StrumPattern,
  type Voicing,
} from '@asg/core';
import { decodeEntities, fetchText, TTL, UpstreamError } from '../http';
import { normalize, similar } from '../text';
import type { ChordProvider, ChordSheetResult } from './types';

const SOURCE: SourceRef = { id: 'ultimate-guitar', label: 'Ultimate Guitar', url: 'https://www.ultimate-guitar.com' };

/* Shapes of the JSON embedded in UG pages (only the fields we use). */
interface UgResult {
  id?: number;
  song_name: string;
  artist_name: string;
  type?: string;
  rating?: number;
  votes?: number;
  version?: number;
  tab_url: string;
  tonality_name?: string;
  marketing_type?: string;
  tab_access_type?: string;
}
interface UgStrumming {
  part?: string;
  denuminator?: number;
  bpm?: number;
  is_triplet?: number;
  measures?: { measure: number }[];
}
interface UgApplicature {
  frets: number[];
}
interface UgTabPage {
  tab: UgResult & { tonality_name?: string; difficulty?: string };
  tab_view: {
    wiki_tab?: { content?: string };
    meta?: { capo?: number; tonality?: string; tuning?: { name?: string; value?: string }; difficulty?: string };
    strummings?: UgStrumming[];
    applicature?: Record<string, UgApplicature[]>;
    versions?: UgResult[];
    ug_difficulty?: string;
  };
}

/** Extracts the JSON store UG embeds in every page. */
function extractStore(html: string): any {
  const m = /class="js-store"\s+data-content="([^"]*)"/.exec(html);
  if (!m) throw new UpstreamError('Ultimate Guitar page format changed (no data store found)');
  return JSON.parse(decodeEntities(m[1]))?.store?.page?.data;
}

function toResult(r: UgResult, query?: SearchQuery): SearchResultItem | null {
  if (!r.id || r.type !== 'Chords' || r.marketing_type || r.tab_access_type === 'private') return null;
  const rating = r.rating ?? 0;
  const votes = r.votes ?? 0;
  // The "artist" box also accepts a movie/album name, which UG often puts in the title ("Aashiqui 2 - Tum Hi Ho").
  const artistMatch = query?.artist
    ? similar(r.artist_name, query.artist) || normalize(r.song_name).includes(normalize(query.artist))
    : true;
  return {
    source: SOURCE,
    id: String(r.id),
    url: r.tab_url,
    title: r.song_name,
    artist: r.artist_name,
    version: r.version ?? 1,
    rating,
    votes,
    score: rankScore(rating, votes),
    key: r.tonality_name || null,
    artistMatch,
  };
}

function convertStrummings(list: UgStrumming[] | undefined, sheetId: string, url: string, versionLabel: string): StrumPattern[] {
  if (!list) return [];
  return list
    .filter((s) => s.measures && s.measures.length > 0)
    .map((s, i): StrumPattern => {
      const triplet = !!s.is_triplet;
      const denom = s.denuminator === 16 ? 16 : 8;
      const subdivision = triplet ? 12 : denom;
      return {
        id: `ug-${sheetId}-${i}`,
        name: s.part?.trim() || `Pattern ${i + 1}`,
        source: { id: SOURCE.id, label: `${SOURCE.label} (${versionLabel})`, url },
        bpm: s.bpm && s.bpm > 20 ? s.bpm : null,
        subdivision: subdivision as 8 | 12 | 16,
        beatsPerBar: 4,
        strokes: s.measures!.map((m) => decodeUgStroke(m.measure)),
      };
    });
}

function convertApplicature(app: UgTabPage['tab_view']['applicature']): Record<string, Voicing[]> {
  const out: Record<string, Voicing[]> = {};
  if (!app) return out;
  for (const [name, shapes] of Object.entries(app)) {
    const voicings = (shapes ?? [])
      .slice(0, 3)
      .map((s) => (s.frets?.length === 6 ? makeVoicing([...s.frets].reverse().map((f) => (f < 0 ? null : f)), 'ultimate-guitar') : null))
      .filter((v): v is Voicing => v !== null);
    if (voicings.length) out[name] = voicings;
  }
  return out;
}

export class UltimateGuitarProvider implements ChordProvider {
  source = SOURCE;

  async search(query: SearchQuery): Promise<SearchResultItem[]> {
    const attempts = [query.artist ? `${query.title} ${query.artist}` : query.title];
    if (query.artist) attempts.push(query.title);
    for (const value of attempts) {
      const url = `https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(value)}`;
      const html = await fetchText(url, TTL.search);
      if (!html) continue;
      const data = extractStore(html);
      const results = ((data?.results ?? []) as UgResult[])
        .map((r) => toResult(r, query))
        .filter((r): r is SearchResultItem => r !== null)
        // keep only songs whose title resembles the query
        .filter((r) => similar(r.title, query.title) || normalize(r.title).startsWith(normalize(query.title)));
      if (results.length) return results;
    }
    return [];
  }

  canFetch(url: string): boolean {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' && (u.hostname === 'tabs.ultimate-guitar.com' || u.hostname === 'www.ultimate-guitar.com');
    } catch {
      return false;
    }
  }

  async fetchSheet(url: string): Promise<ChordSheetResult> {
    if (!this.canFetch(url)) throw new UpstreamError('Not an Ultimate Guitar tab URL', 400);
    const html = await fetchText(url, TTL.page);
    if (!html) throw new UpstreamError('That chord sheet no longer exists', 404);
    const data = extractStore(html) as UgTabPage;
    const tab = data?.tab;
    const view = data?.tab_view;
    const content = view?.wiki_tab?.content;
    if (!tab || !view || !content) throw new UpstreamError('This version is not publicly viewable', 404);
    const id = String(tab.id);
    const versionLabel = `v${tab.version ?? 1}`;
    return {
      source: SOURCE,
      id,
      url,
      title: tab.song_name,
      artist: tab.artist_name,
      version: tab.version ?? null,
      rating: tab.rating ?? null,
      votes: tab.votes ?? null,
      key: view.meta?.tonality || tab.tonality_name || null,
      capo: Number(view.meta?.capo ?? 0) || 0,
      tuning: { name: view.meta?.tuning?.name ?? 'Standard', value: view.meta?.tuning?.value ?? 'E A D G B E' },
      difficulty: view.meta?.difficulty || view.ug_difficulty || tab.difficulty || null,
      content,
      sourceVoicings: convertApplicature(view.applicature),
      strumPatterns: convertStrummings(view.strummings, id, url, versionLabel),
      versions: (view.versions ?? []).map((v) => toResult(v)).filter((v): v is SearchResultItem => v !== null),
    };
  }
}
