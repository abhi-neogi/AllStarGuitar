import type { SearchQuery, SearchResultItem, SourceRef, StrumPattern, TempoSource, Voicing } from '@asg/core';

/** Everything a chord source can tell us about one version of a song. */
export interface ChordSheetResult {
  source: SourceRef;
  id: string;
  url: string;
  title: string;
  artist: string;
  version: number | null;
  rating: number | null;
  votes: number | null;
  key: string | null;
  capo: number;
  tuning: { name: string; value: string };
  difficulty: string | null;
  content: string;
  sourceVoicings: Record<string, Voicing[]>;
  strumPatterns: StrumPattern[];
  /** Other versions of this song the source knows about. */
  versions: SearchResultItem[];
}

/** A site we can search for chord sheets. Add new sources by implementing this. */
export interface ChordProvider {
  source: SourceRef;
  search(query: SearchQuery): Promise<SearchResultItem[]>;
  canFetch(url: string): boolean;
  fetchSheet(url: string): Promise<ChordSheetResult>;
}

/** A site that knows a song's tempo. */
export interface TempoProvider {
  source: SourceRef;
  lookup(title: string, artist: string): Promise<TempoSource | null>;
}
