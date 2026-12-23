import { isGenericArtist, sheetCredits, splitMovieTitle } from '@asg/core';
import { lookupArtist } from '../providers/itunes';

export interface ResolvedCredits {
  title: string;
  artist: string;
  album: string | null;
  artistSource: 'source' | 'sheet' | 'catalog';
}

/**
 * Replaces placeholder artists ("Misc Soundtrack", "Mixed Bollywood") with the real one:
 * first from credits written in the sheet, otherwise from the iTunes catalogue.
 * Also splits the movie out of "Movie - Song" titles. Real artist names are left alone.
 */
export async function resolveCredits(title: string, artist: string, content: string): Promise<ResolvedCredits> {
  if (!isGenericArtist(artist)) return { title, artist, album: null, artistSource: 'source' };
  const split = splitMovieTitle(title);
  const credits = sheetCredits(content);
  const album = credits.album ?? split.album;
  if (credits.artist) return { title: split.title, artist: credits.artist, album, artistSource: 'sheet' };
  const match = await lookupArtist(split.title, album).catch(() => null);
  if (match) return { title: split.title, artist: match.artist, album: match.album ?? album, artistSource: 'catalog' };
  // Nothing better found: keep the movie as the "artist" rather than "Misc Soundtrack".
  return { title: split.title, artist: album ?? artist, album, artistSource: 'source' };
}
