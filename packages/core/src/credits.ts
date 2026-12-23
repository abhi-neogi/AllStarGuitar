/**
 * Song identity and credits: fuzzy matching, spotting placeholder artists ("Misc Soundtrack"),
 * splitting "Movie - Song" titles, and a stable key so versions of one song group together.
 */

/** Lowercase, no accents, no punctuation or bracketed bits - for fuzzy title/artist matching. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bthe\b/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function similar(a: string, b: string): boolean {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;
  const ta = new Set(na.split(' '));
  const tb = nb.split(' ');
  const common = tb.filter((t) => ta.has(t)).length;
  return common / Math.max(ta.size, tb.length) >= 0.5;
}

/** UG files many songs under placeholder artists like "Misc Soundtrack" or "Mixed Bollywood". */
export function isGenericArtist(name: string | null | undefined): boolean {
  if (!name) return true;
  const n = name.trim().toLowerCase();
  return /^(misc|miscellaneous|mixed|various|unknown|traditional|anonymous|n\/?a)\b/.test(n) || /bollywood|soundtrack|cartoons?$|television$|computer games$/.test(n);
}

/**
 * "Aashiqui 2 - Tum Hi Ho" -> { title: "Tum Hi Ho", album: "Aashiqui 2" }.
 * "Kal Ho Naa Ho Title Song" -> { title: "Kal Ho Naa Ho (Title Song)", album: "Kal Ho Naa Ho" }.
 * Only meaningful for placeholder artists, where UG puts the movie in the title.
 */
export function splitMovieTitle(title: string): { title: string; album: string | null } {
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title.trim());
  if (dash) return { title: dash[2].trim(), album: dash[1].trim() };
  const ts = /^(.+?)\s+\(?title\s+(song|track)\)?$/i.exec(title.trim());
  if (ts) return { title: `${ts[1].trim()} (Title Song)`, album: ts[1].trim() };
  return { title: title.trim(), album: null };
}

/** Same song, any version. Placeholder artists are ignored in favour of the movie name in the title. */
export function songKey(title: string, artist: string): string {
  if (isGenericArtist(artist)) {
    const s = splitMovieTitle(title);
    return `${normalize(s.title)}|${normalize(s.album ?? '')}`;
  }
  return `${normalize(title)}|${normalize(artist)}`;
}

/** Credits written at the top of a chord sheet ("Singer: Arijit Singh", "Movie: Aashiqui 2"). */
export function sheetCredits(content: string): { artist: string | null; album: string | null } {
  const lines = content.replace(/\[\/?(ch|tab)\]/g, '').split(/\r?\n/).slice(0, 25);
  let artist: string | null = null;
  let album: string | null = null;
  for (const l of lines) {
    const a = /^\s*(?:singers?|sung by|vocals?|artists?|performed by|voice)\s*[:\-–]+\s*(.{2,80}?)\s*$/i.exec(l);
    if (a && !artist) artist = a[1];
    const m = /^\s*(?:movie|film|album)\s*[:\-–]+\s*(.{2,80}?)\s*$/i.exec(l);
    if (m && !album) album = m[1];
  }
  return { artist, album };
}

/** Removes "(Original Motion Picture Soundtrack)" and similar from album names. */
export function cleanAlbum(name: string): string {
  return name
    .replace(/\s*[([][^)\]]*\b(soundtrack|ost|edition|deluxe|remaster(ed)?|version|from the)\b[^)\]]*[)\]]\s*/gi, ' ')
    .replace(/\s*-\s*(ep|single)$/i, '')
    .trim();
}

/**
 * "Highest rated" = rating weighted by number of votes (a 5.0 with 3 votes shouldn't beat 4.8 with 10k).
 * Bayesian average towards 4.0 with a weight of 30 votes, plus a small popularity nudge.
 */
export function rankScore(rating: number, votes: number): number {
  const m = 30;
  const prior = 4.0;
  const bayes = (votes / (votes + m)) * rating + (m / (votes + m)) * prior;
  return Math.round((bayes + Math.log10(1 + votes) * 0.02) * 1000) / 1000;
}

/* ---------- Grouping by singer ---------- */

/** Music directors / lyricists that catalogues list alongside singers. Used only to pick a song's singer. */
const NOT_SINGERS = new Set(
  [
    'pritam', 'mithoon', 'a r rahman', 'ar rahman', 'amit trivedi', 'vishal shekhar', 'shankar ehsaan loy', 'salim sulaiman',
    'ajay atul', 'jatin lalit', 'sachin jigar', 'nadeem shravan', 'laxmikant pyarelal', 'kalyanji anandji', 'shiv hari',
    'anu malik', 'ilaiyaraaja', 's d burman', 'sanjay leela bhansali', 'sahir ludhianvi', 'javed akhtar', 'gulzar',
    'amitabh bhattacharya', 'irshad kamil', 'raj shekhar', 'anurag saikia', 'prasoon joshi', 'kumaar', 'tanishk bagchi',
    'vishal bhardwaj', 'clinton cerejo', 'ram sampath', 'santhosh narayanan', 'm m kreem', 'anand bakshi', 'majrooh sultanpuri',
    'shailendra', 'hasrat jaipuri', 'sameer', 'neelesh misra', 'manoj muntashir', 'kausar munir',
  ],
);

/** "Calvin Harris feat. Rihanna" -> "Calvin Harris". */
export function stripFeatured(artist: string): string {
  return artist.replace(/\s*[([]?\s*(feat\.?|ft\.?|featuring)\s+.*$/i, '').trim() || artist;
}

/**
 * Possible singers for one song, best first.
 * Credits from the chord site are band/artist names and stay whole ("Simon & Garfunkel").
 * Catalogue credits ("Pritam & Arijit Singh") are split, and composers/lyricists are set aside.
 */
export function singerCandidates(artist: string, artistSource?: 'source' | 'sheet' | 'catalog'): string[] {
  const main = stripFeatured(artist);
  if (!artistSource || artistSource === 'source') return [main];
  const parts = main
    .split(/\s*(?:,|&|\+|\band\b|\bx\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return [main];
  const isNotSinger = (p: string) =>
    NOT_SINGERS.has(normalize(p)) ||
    /\bcast\b|orchestra|ensemble|chorus/i.test(p) ||
    /^[A-Z][a-z]+-[A-Z][a-z]+(-[A-Z][a-z]+)?$/.test(p); // composer duos: "Ajay-Atul", "Shankar-Ehsaan-Loy"
  const singers = parts.filter((p) => !isNotSinger(p));
  return singers.length ? singers : parts;
}

/**
 * Picks one group (singer) per song so no song appears twice. For duets, the singer with more
 * songs in the library wins, so songs collect under the same name. `override` (set by the user) always wins.
 */
export function assignGroups(items: { id: string; candidates: string[]; override?: string | null }[]): Map<string, string> {
  const freq = new Map<string, number>();
  for (const it of items) for (const c of new Set(it.candidates.map(normalize))) freq.set(c, (freq.get(c) ?? 0) + 1);
  const display = new Map<string, string>(); // normalized -> first spelling seen
  for (const it of items) for (const c of it.candidates) if (!display.has(normalize(c))) display.set(normalize(c), c);
  const out = new Map<string, string>();
  for (const it of items) {
    if (it.override?.trim()) {
      out.set(it.id, it.override.trim());
      continue;
    }
    let best = it.candidates[0] ?? 'Unknown';
    let bestN = -1;
    for (const c of it.candidates) {
      const n = freq.get(normalize(c)) ?? 0;
      if (n > bestN) {
        best = c;
        bestN = n;
      }
    }
    out.set(it.id, display.get(normalize(best)) ?? best);
  }
  return out;
}
