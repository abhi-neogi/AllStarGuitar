import { cleanAlbum, similar } from '@asg/core';
import { fetchText, TTL } from '../http';

/**
 * Apple's free iTunes Search API, used to find the real artist for songs that chord sites file under
 * placeholders like "Misc Soundtrack". Apple allows roughly 20 requests a minute, so uncached lookups
 * are spaced out; results are cached for a week.
 */
const MIN_GAP_MS = 3200;
let nextSlot = 0;
const throttle = async () => {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
};

interface ItunesTrack {
  trackName: string;
  artistName: string;
  collectionName?: string;
}

export interface CatalogMatch {
  artist: string;
  album: string | null;
}

const stripFrom = (t: string) => t.replace(/\s*[([]from\s+["“]?.*?["”]?[)\]]\s*/i, ' ').trim();

export async function lookupArtist(title: string, album: string | null): Promise<CatalogMatch | null> {
  const term = [title.replace(/\(title song\)/i, ''), album ?? ''].join(' ').trim();
  const url = `https://itunes.apple.com/search?entity=song&limit=10&country=in&term=${encodeURIComponent(term)}`;
  const body = await fetchText(url, TTL.page, { throttle }).catch(() => null);
  if (!body) return null;
  let results: ItunesTrack[];
  try {
    results = (JSON.parse(body) as { results: ItunesTrack[] }).results ?? [];
  } catch {
    return null;
  }
  const baseTitle = title.replace(/\s*\(title song\)/i, '');
  const titleOk = results.filter((r) => similar(stripFrom(r.trackName), baseTitle));
  const albumOk = album
    ? titleOk.filter((r) => similar(cleanAlbum(r.collectionName ?? ''), album) || new RegExp(album.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(r.trackName))
    : titleOk;
  const best = albumOk[0] ?? (album ? null : titleOk[0]);
  if (!best) return null;
  return { artist: best.artistName, album: best.collectionName ? cleanAlbum(best.collectionName) : album };
}
