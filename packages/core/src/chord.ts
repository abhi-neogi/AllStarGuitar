import { type Accidental, mod12, noteToPc, pcToName } from './notes';

export interface ParsedChord {
  /** The symbol exactly as written, e.g. "F#m7/C#". */
  symbol: string;
  root: number;
  rootName: string;
  /** Suffix exactly as written ("m7", "(add9)"). Kept so transposed chords look like the source. */
  suffix: string;
  /** Normalised quality key into QUALITY_INTERVALS ("m7", "add9", ...). */
  quality: string;
  bass?: number;
  bassName?: string;
  /** Intervals above the root (semitones, 0..11), root first. */
  intervals: number[];
  /** Intervals that may be dropped when a voicing can't fit every note (usually the 5th). */
  optional: number[];
}

/** Semitone intervals above the root for each normalised chord quality. */
export const QUALITY_INTERVALS: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '5': [0, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '69': [0, 4, 7, 9, 2],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  mmaj7: [0, 3, 7, 11],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  '7sus4': [0, 5, 7, 10],
  '7sus2': [0, 2, 7, 10],
  add9: [0, 4, 7, 2],
  madd9: [0, 3, 7, 2],
  add11: [0, 4, 7, 5],
  add4: [0, 4, 5, 7],
  '9': [0, 4, 7, 10, 2],
  m9: [0, 3, 7, 10, 2],
  maj9: [0, 4, 7, 11, 2],
  '9sus4': [0, 5, 7, 10, 2],
  '11': [0, 7, 10, 2, 5],
  m11: [0, 3, 7, 10, 5],
  '13': [0, 4, 7, 10, 9],
  m13: [0, 3, 7, 10, 9],
  maj13: [0, 4, 7, 11, 9],
  '7b9': [0, 4, 7, 10, 1],
  '7#9': [0, 4, 7, 10, 3],
  '7b5': [0, 4, 6, 10],
  '7#5': [0, 4, 8, 10],
  'maj7#11': [0, 4, 7, 11, 6],
};

/** Spelling variations seen on chord sites -> normalised quality. */
const ALIASES: Record<string, string> = {
  M: '', maj: '', major: '',
  min: 'm', mi: 'm', '-': 'm', minor: 'm',
  M7: 'maj7', Maj7: 'maj7', ma7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', j7: 'maj7', 'maj7th': 'maj7',
  min7: 'm7', mi7: 'm7', '-7': 'm7',
  'm(maj7)': 'mmaj7', mM7: 'mmaj7', mmaj7: 'mmaj7', 'm/maj7': 'mmaj7', minmaj7: 'mmaj7',
  o: 'dim', '°': 'dim', dim: 'dim', o7: 'dim7', '°7': 'dim7',
  'ø': 'm7b5', 'ø7': 'm7b5', 'm7-5': 'm7b5', 'min7b5': 'm7b5',
  '+': 'aug', '#5': 'aug', '+5': 'aug', aug7: '7#5', '+7': '7#5', '7+': '7#5', '7+5': '7#5',
  sus: 'sus4', '4': 'sus4', '2': 'sus2', sus9: 'sus2',
  '7sus': '7sus4', '9sus': '9sus4',
  add2: 'add9', '(add9)': 'add9', '(9)': 'add9', 'add9': 'add9',
  madd2: 'madd9', 'm(add9)': 'madd9', 'm2': 'madd9', 'madd9': 'madd9',
  '6/9': '69', '6add9': '69',
  'maj9': 'maj9', M9: 'maj9',
  '7-9': '7b9', '7+9': '7#9', '7-5': '7b5',
  M13: 'maj13',
};

const CHORD_RE = /^([A-G](?:#|b|♯|♭)?)([^/]*?)(?:\/([A-G](?:#|b|♯|♭)?))?$/;

function normaliseQuality(raw: string): string | null {
  const s = raw.replace(/\s+/g, '').replace(/♯/g, '#').replace(/♭/g, 'b');
  if (s in QUALITY_INTERVALS) return s;
  if (s in ALIASES) return ALIASES[s];
  const noParens = s.replace(/[()]/g, '');
  if (noParens in QUALITY_INTERVALS) return noParens;
  if (noParens in ALIASES) return ALIASES[noParens];
  return null;
}

/** Best-effort quality for suffixes not in the table (e.g. "m7add11"). */
function guessQuality(raw: string): { intervals: number[]; quality: string } {
  const s = raw.replace(/[()\s]/g, '');
  const minor = /^(m(?!aj)|min|mi(?!n)|-)/.test(s);
  const intervals = minor ? [0, 3, 7] : [0, 4, 7];
  if (/sus2/.test(s)) intervals[1] = 2;
  else if (/sus/.test(s)) intervals[1] = 5;
  if (/maj7|M7|Δ/.test(s)) intervals.push(11);
  else if (/7|9|11|13/.test(s)) intervals.push(10);
  if (/9/.test(s)) intervals.push(2);
  if (/11/.test(s)) intervals.push(5);
  if (/13/.test(s)) intervals.push(9);
  if (/b5|-5/.test(s)) intervals[2] = 6;
  if (/#5|\+/.test(s)) intervals[2] = 8;
  return { intervals: [...new Set(intervals.map(mod12))], quality: s };
}

const cache = new Map<string, ParsedChord | null>();

/** Parses a chord symbol. Returns null for things that aren't chords ("N.C.", "x4"). */
export function parseChord(symbol: string): ParsedChord | null {
  const key = symbol.trim();
  if (cache.has(key)) return cache.get(key)!;
  const result = parseChordUncached(key);
  cache.set(key, result);
  return result;
}

function parseChordUncached(symbol: string): ParsedChord | null {
  const m = CHORD_RE.exec(symbol);
  if (!m) return null;
  const [, rootName, suffix, bassName] = m;
  const root = noteToPc(rootName);
  if (root === null) return null;
  let quality = normaliseQuality(suffix);
  let intervals: number[];
  if (quality !== null) {
    intervals = QUALITY_INTERVALS[quality];
  } else {
    if (/[^a-zA-Z0-9#b+\-()°øΔ/]/.test(suffix)) return null;
    const g = guessQuality(suffix);
    quality = g.quality;
    intervals = g.intervals;
  }
  const bass = bassName ? noteToPc(bassName) ?? undefined : undefined;
  // The 5th is the first thing to drop in a voicing - but only when it's an ordinary perfect 5th.
  const optional = intervals.length > 3 && intervals.includes(7) ? [7] : [];
  return { symbol, root, rootName, suffix, quality, bass, bassName, intervals, optional };
}

export function isChord(symbol: string): boolean {
  return parseChord(symbol) !== null;
}

/** Pitch classes in the chord (including a slash bass). */
export function chordPitchClasses(chord: ParsedChord): number[] {
  const pcs = chord.intervals.map((i) => mod12(chord.root + i));
  if (chord.bass !== undefined && !pcs.includes(chord.bass)) pcs.push(chord.bass);
  return pcs;
}

/** Is this chord minor-flavoured (for key detection / display)? */
export function chordFamily(chord: ParsedChord): 'major' | 'minor' | 'diminished' | 'augmented' | 'suspended' | 'power' {
  const iv = chord.intervals;
  if (iv.includes(3) && iv.includes(6) && !iv.includes(7)) return 'diminished';
  if (iv.includes(3)) return 'minor';
  if (iv.includes(4) && iv.includes(8) && !iv.includes(7)) return 'augmented';
  if (iv.includes(4)) return 'major';
  if (iv.length === 2) return 'power';
  return 'suspended';
}

/** Transposes a chord symbol, keeping its written suffix. Unparseable text is returned untouched. */
export function transposeChord(symbol: string, semitones: number, accidental: Accidental = 'sharp'): string {
  if (semitones % 12 === 0) return symbol;
  const c = parseChord(symbol);
  if (!c) return symbol;
  let out = pcToName(c.root + semitones, accidental) + c.suffix;
  if (c.bass !== undefined) out += '/' + pcToName(c.bass + semitones, accidental);
  return out;
}

/** Re-spells a chord with the given accidental without moving it ("A#m" -> "Bbm"). */
export function respellChord(symbol: string, accidental: Accidental): string {
  const c = parseChord(symbol);
  if (!c) return symbol;
  let out = pcToName(c.root, accidental) + c.suffix;
  if (c.bass !== undefined) out += '/' + pcToName(c.bass, accidental);
  return out;
}
