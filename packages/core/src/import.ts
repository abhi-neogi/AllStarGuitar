/**
 * Finding Ultimate Guitar tabs to import: from pasted links, a saved "My Tabs" page, or the bookmarklet.
 */

export type ImportKind = 'chords' | 'ukulele' | 'tab' | 'bass' | 'pro' | 'other';

export interface ImportCandidate {
  url: string;
  /** UG tab id (the number at the end of the URL). */
  tabId: string;
  title: string;
  artist: string;
  kind: ImportKind;
  rating?: number;
  votes?: number;
  version?: number;
  importable: boolean;
  reason?: string;
}

const TAB_URL_RE = /https?:\/\/(?:tabs|www)\.ultimate-guitar\.com\/(?:tab|pro)\/[^\s"'<>\\)]+/gi;

const titleCase = (slug: string) =>
  slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');

function kindFromSlug(slug: string, typeHint?: string): ImportKind {
  const t = (typeHint ?? '').toLowerCase();
  if (/pro|official|power|video/.test(t) || /-(guitar-pro|pro|official|power|video)(-\d+)?$/.test(slug)) return 'pro';
  if (/ukulele/.test(t) || /-ukulele(-chords)?$/.test(slug)) return 'ukulele';
  if (/chord/.test(t) || /-chords$/.test(slug)) return 'chords';
  if (/bass/.test(t) || /-bass$/.test(slug)) return 'bass';
  if (/tab/.test(t) || /-tabs$/.test(slug)) return 'tab';
  return 'other';
}

/** Builds a candidate from one link (plus optional title/artist/type from the page). */
export function candidateFromLink(rawUrl: string, title?: string, artist?: string, type?: string): ImportCandidate | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/(^|\.)ultimate-guitar\.com$/.test(u.hostname)) return null;
  if (u.pathname.startsWith('/pro/')) {
    const id = u.searchParams.get('tab_id') ?? '';
    return { url: u.href, tabId: id, title: title || 'Official/Pro tab', artist: artist || '', kind: 'pro', importable: false, reason: 'Pro/Official tabs are paid content' };
  }
  const m = /^\/tab\/([^/]+)\/(.+?)-(\d+)\/?$/.exec(u.pathname) ?? /^\/tab\/(\d+)\/?$/.exec(u.pathname);
  if (!m) return null;
  const [artistSlug, rest, id] = m.length === 4 ? [m[1], m[2], m[3]] : ['', '', m[1]];
  const kind = kindFromSlug(rest, type);
  const songSlug = rest.replace(/-(chords|tabs|ukulele-chords|ukulele|bass|guitar-pro|pro|official|power|video)$/, '');
  const url = `https://tabs.ultimate-guitar.com${u.pathname}`;
  const base = { url, tabId: id, title: title?.trim() || titleCase(songSlug) || `Tab ${id}`, artist: artist?.trim() || titleCase(artistSlug), kind };
  if (kind === 'pro') return { ...base, importable: false, reason: 'Pro/Official tabs are paid content' };
  if (kind === 'bass') return { ...base, importable: false, reason: 'Bass tabs have no chords' };
  if (kind === 'tab' || kind === 'other') return { ...base, importable: true, reason: 'Tab, not a chord sheet: will show as tablature' };
  return { ...base, importable: true };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

/** Finds every UG tab in pasted text or a saved HTML page (including UG's embedded data store). Deduped by tab id. */
export function extractUgTabs(input: string): ImportCandidate[] {
  const found = new Map<string, ImportCandidate>();
  const add = (c: ImportCandidate | null) => {
    if (!c) return;
    const key = c.tabId || c.url;
    const prev = found.get(key);
    // Prefer entries that carry real names from the page data.
    if (!prev || (prev.title.startsWith('Tab ') && !c.title.startsWith('Tab '))) found.set(key, c);
  };

  // UG pages embed their data as JSON in <div class="js-store" data-content="...">.
  for (const m of input.matchAll(/class="js-store"\s+data-content="([^"]*)"/g)) {
    try {
      walk(JSON.parse(decodeEntities(m[1])), add);
    } catch {
      // ignore malformed store
    }
  }
  for (const m of decodeEntities(input).matchAll(TAB_URL_RE)) add(candidateFromLink(m[0].replace(/[.,;]+$/, '')));
  return [...found.values()];
}

function walk(o: unknown, add: (c: ImportCandidate | null) => void): void {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) {
    o.forEach((x) => walk(x, add));
    return;
  }
  const r = o as Record<string, unknown>;
  if (typeof r.tab_url === 'string') {
    const c = candidateFromLink(r.tab_url, str(r.song_name), str(r.artist_name), str(r.type) ?? str(r.type_name));
    if (c) add({ ...c, rating: num(r.rating), votes: num(r.votes), version: num(r.version) });
  }
  for (const v of Object.values(r)) walk(v, add);
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);

/** Data the bookmarklet sends: [{u: url, t?: title, a?: artist, ty?: type, r?: rating, v?: votes, n?: version}]. */
export function candidatesFromBookmarklet(
  data: { u: string; t?: string; a?: string; ty?: string; r?: number; v?: number; n?: number }[],
): ImportCandidate[] {
  const seen = new Set<string>();
  const out: ImportCandidate[] = [];
  for (const d of data) {
    const found = candidateFromLink(d.u, d.t, d.a, d.ty);
    if (!found || seen.has(found.tabId || found.url)) continue;
    const c: ImportCandidate = {
      ...found,
      rating: typeof d.r === 'number' ? d.r : undefined,
      votes: typeof d.v === 'number' ? d.v : undefined,
      version: typeof d.n === 'number' ? d.n : undefined,
    };
    seen.add(c.tabId || c.url);
    out.push(c);
  }
  return out;
}
