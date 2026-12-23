import { chordFamily, parseChord } from './chord';
import { type Accidental, mod12, noteToPc, pcToName, preferredAccidental } from './notes';

export interface MusicalKey {
  root: number;
  minor: boolean;
}

/** "F#m", "F# minor", "Bb", "Am", "C major" -> key. */
export function parseKey(text: string | null | undefined): MusicalKey | null {
  if (!text) return null;
  const m = /^\s*([A-G][#b♯♭]?)\s*(m|min|minor|maj|major|M)?\s*$/.exec(text);
  if (!m) return null;
  const root = noteToPc(m[1]);
  if (root === null) return null;
  const q = m[2];
  return { root, minor: q === 'm' || q === 'min' || q === 'minor' };
}

export function keyAccidental(key: MusicalKey): Accidental {
  return preferredAccidental(key.root, key.minor);
}

export function formatKey(key: MusicalKey | null, accidental?: Accidental): string {
  if (!key) return '?';
  return pcToName(key.root, accidental ?? keyAccidental(key)) + (key.minor ? 'm' : '');
}

export function transposeKey(key: MusicalKey, semitones: number): MusicalKey {
  return { root: mod12(key.root + semitones), minor: key.minor };
}

type Family = ReturnType<typeof chordFamily>;

/** Diatonic triads per scale degree (semitones above tonic). */
const MAJOR_DEGREES: Array<[number, Family]> = [
  [0, 'major'], [2, 'minor'], [4, 'minor'], [5, 'major'], [7, 'major'], [9, 'minor'], [11, 'diminished'],
];
const MINOR_DEGREES: Array<[number, Family]> = [
  [0, 'minor'], [2, 'diminished'], [3, 'major'], [5, 'minor'], [7, 'minor'], [7, 'major'], [8, 'major'], [10, 'major'],
];

/**
 * Guesses the key from a chord progression (in order of appearance).
 * Scores all 24 keys by how diatonic the chords are, with a bonus for starting/ending on the tonic.
 */
export function detectKey(chords: string[]): MusicalKey | null {
  const parsed = chords.map(parseChord).filter((c): c is NonNullable<typeof c> => c !== null);
  if (parsed.length === 0) return null;
  let best: { key: MusicalKey; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const minor of [false, true]) {
      const degrees = minor ? MINOR_DEGREES : MAJOR_DEGREES;
      let score = 0;
      parsed.forEach((c, i) => {
        const rel = mod12(c.root - root);
        const fam = chordFamily(c);
        const matches = degrees.filter(([d]) => d === rel);
        if (matches.length === 0) score -= 0.6;
        else if (matches.some(([, f]) => f === fam)) score += 1;
        else if (fam === 'suspended' || fam === 'power') score += 0.8;
        else score += 0.2;
        const isTonicChord = rel === 0 && (fam === (minor ? 'minor' : 'major') || fam === 'power' || fam === 'suspended');
        if (isTonicChord) {
          score += 0.5;
          if (i === 0) score += 2;
          if (i === parsed.length - 1) score += 1.5;
        }
      });
      if (!best || score > best.score) best = { key: { root, minor }, score };
    }
  }
  return best?.key ?? null;
}
