import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config';

export class UpstreamError extends Error {
  /** For 429s: when the site said we may try again (ms since epoch). */
  readonly retryAt?: number;
  constructor(message: string, readonly status = 502, retryAt?: number) {
    super(message);
    this.retryAt = retryAt;
  }
}

/** Sites that told us to slow down (HTTP 429), and until when. While cooling down we don't contact them at all. */
const cooldowns = new Map<string, number>();
const DEFAULT_COOLDOWN_MS = 30 * 60_000;

export function cooldownUntil(host: string): number {
  const t = cooldowns.get(host) ?? 0;
  return t > Date.now() ? t : 0;
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const slowDown = (host: string, until: number) =>
  new UpstreamError(`${host} asked us to slow down (too many requests). Try again after ${clock(until)}.`, 429, until);

const HOUR = 3600_000;
export const TTL = { search: 12 * HOUR, page: 7 * 24 * HOUR, miss: 6 * HOUR };

const inflight = new Map<string, Promise<string | null>>();

/**
 * Fetches a page as text with a disk cache, so we stay polite to the sites we read from
 * and repeat visits are instant. Returns null for 404s.
 */
export async function fetchText(
  url: string,
  ttlMs: number,
  opts: { throttle?: () => Promise<void> } = {},
): Promise<string | null> {
  const key = createHash('sha1').update(url).digest('hex');
  const file = path.join(config.cacheDir, `${key}.json`);
  try {
    const cached = JSON.parse(await readFile(file, 'utf8')) as { at: number; body: string | null };
    if (Date.now() - cached.at < (cached.body === null ? TTL.miss : ttlMs)) return cached.body;
  } catch {
    // no cache entry
  }
  const existing = inflight.get(url);
  if (existing) return existing;
  const host = new URL(url).host;
  const cooling = cooldownUntil(host);
  if (cooling) throw slowDown(host, cooling);
  const p = (async () => {
    await opts.throttle?.();
    const res = await fetch(url, {
      headers: { 'User-Agent': config.userAgent, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(15_000),
      redirect: 'follow',
    }).catch((e: Error) => {
      throw new UpstreamError(`Could not reach ${new URL(url).host}: ${e.message}`);
    });
    if (res.status === 404) {
      await store(file, null);
      return null;
    }
    if (res.status === 429) {
      const ra = Number(res.headers.get('retry-after'));
      const until = Date.now() + (ra > 0 ? Math.min(ra * 1000, 6 * 3600_000) : DEFAULT_COOLDOWN_MS);
      cooldowns.set(host, until);
      throw slowDown(host, until);
    }
    if (!res.ok) throw new UpstreamError(`${host} responded with ${res.status}`);
    const body = await res.text();
    await store(file, body);
    return body;
  })();
  inflight.set(url, p);
  try {
    return await p;
  } finally {
    inflight.delete(url);
  }
}

async function store(file: string, body: string | null) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ at: Date.now(), body }));
}

/** Decodes the HTML entities that appear inside attribute values. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
