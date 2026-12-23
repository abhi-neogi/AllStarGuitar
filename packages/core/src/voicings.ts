import { chordPitchClasses, type ParsedChord, parseChord } from './chord';
import { mod12 } from './notes';

/** A fretted-instrument chord shape. Arrays are indexed lowest (thickest) string first. */
export interface Voicing {
  /** Fret per string; 0 = open, null = muted. Absolute fret numbers. */
  frets: (number | null)[];
  /** Finger per string: 0 = none/open, 1 index .. 4 pinky. */
  fingers: number[];
  barres: Barre[];
  /** First fret shown in the diagram (1 = nut visible). */
  baseFret: number;
  source: 'generated' | 'sheet' | 'ultimate-guitar';
}

export interface Barre {
  fret: number;
  /** String indexes (lowest string = 0), inclusive. */
  fromString: number;
  toString: number;
  finger: number;
}

export interface VoicingOptions {
  /** Lowest sounding note must be the root/slash bass. Off for re-entrant ukulele. */
  bassMustBeRoot?: boolean;
  maxFret?: number;
  /** Max fret distance between lowest and highest fretted note. */
  maxStretch?: number;
  minSoundingStrings?: number;
  limit?: number;
}

/** Strings this many semitones apart or more, with a lower pitch at a higher index, mean re-entrant tuning. */
export function isReentrant(tuning: number[]): boolean {
  return tuning.some((n, i) => i > 0 && n < tuning[i - 1]);
}

function defaultOptions(tuning: number[]): Required<VoicingOptions> {
  const strings = tuning.length;
  return {
    bassMustBeRoot: !isReentrant(tuning),
    maxFret: 12,
    maxStretch: 3,
    minSoundingStrings: strings >= 6 ? 4 : strings,
    limit: 8,
  };
}

/** Assigns fingers (and a barre if needed). Returns null when the shape needs more than 4 fingers. */
export function assignFingers(frets: (number | null)[]): { fingers: number[]; barres: Barre[] } | null {
  const fingers = frets.map(() => 0);
  const fretted = frets
    .map((f, s) => ({ f, s }))
    .filter((x): x is { f: number; s: number } => x.f !== null && x.f > 0);
  if (fretted.length === 0) return { fingers, barres: [] };

  const minF = Math.min(...fretted.map((x) => x.f));
  const atMin = fretted.filter((x) => x.f === minF);
  const higher = fretted.filter((x) => x.f > minF);

  const tryBarre = fretted.length > 4 || (atMin.length >= 3 && higher.length > 0);
  if (tryBarre && atMin.length >= 2) {
    const from = Math.min(...atMin.map((x) => x.s));
    const to = Math.max(...atMin.map((x) => x.s));
    // A barre can't cross an open string.
    const blocked = frets.slice(from, to + 1).some((f) => f === 0);
    if (!blocked && higher.length <= 3) {
      atMin.forEach((x) => (fingers[x.s] = 1));
      // Strings under the barre that fret higher still need their own finger.
      sortForFingering(higher).forEach((x, i) => (fingers[x.s] = i + 2));
      return { fingers, barres: [{ fret: minF, fromString: from, toString: to, finger: 1 }] };
    }
  }
  if (fretted.length > 4) return null;
  sortForFingering(fretted).forEach((x, i) => (fingers[x.s] = i + 1));
  return { fingers, barres: [] };
}

function sortForFingering<T extends { f: number; s: number }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => a.f - b.f || a.s - b.s);
}

function baseFretFor(frets: (number | null)[]): number {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  if (fretted.length === 0) return 1;
  const max = Math.max(...fretted);
  return max <= 4 ? 1 : Math.min(...fretted);
}

export function makeVoicing(frets: (number | null)[], source: Voicing['source'] = 'generated'): Voicing | null {
  const f = assignFingers(frets);
  if (!f) return null;
  return { frets, fingers: f.fingers, barres: f.barres, baseFret: baseFretFor(frets), source };
}

/** MIDI notes a voicing produces on a tuning (capo added on top). */
export function voicingMidi(v: Voicing, tuning: number[], capo = 0): number[] {
  return v.frets.flatMap((f, i) => (f === null ? [] : [tuning[i] + capo + f]));
}

function score(frets: (number | null)[], tuning: number[], chord: ParsedChord, fingersUsed: number, barre: boolean): number {
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const opens = frets.filter((f) => f === 0).length;
  const muted = frets.filter((f) => f === null).length;
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  let s = 0;
  s += minF * 1.1;
  s += Math.max(0, maxF - minF - 1) * 1.2;
  s += fingersUsed * 0.5;
  s += barre ? 0.4 : 0;
  // Open strings sandwiched inside a stretched shape are hard to keep ringing.
  if (maxF >= 4) {
    const first = frets.findIndex((f) => f !== null && f > 0);
    const last = frets.length - 1 - [...frets].reverse().findIndex((f) => f !== null && f > 0);
    for (let i = first + 1; i < last; i++) if (frets[i] === 0) s += 1;
  }
  s += muted * 0.9;
  // Muting the top string is awkward (needs a finger to damp it).
  if (frets[frets.length - 1] === null && frets.some((f) => f !== null)) s += 1.1;
  s -= minF <= 3 ? opens * 0.4 : 0;
  // Prefer voicings that include the optional 5th, and the root on top-ish strings isn't required.
  const pcs = new Set(frets.flatMap((f, i) => (f === null ? [] : [mod12(tuning[i] + f)])));
  for (const opt of chord.optional) if (!pcs.has(mod12(chord.root + opt))) s += 0.6;
  return s;
}

const generatedCache = new Map<string, Voicing[]>();

/**
 * Finds playable shapes for a chord on any fretted tuning by searching 4-fret windows up the neck.
 * Works for guitar, ukulele and alternate tunings alike.
 */
export function generateVoicings(symbol: string, tuning: number[], options: VoicingOptions = {}): Voicing[] {
  const opts = { ...defaultOptions(tuning), ...options };
  const cacheKey = `${symbol}|${tuning.join(',')}|${JSON.stringify(opts)}`;
  const hit = generatedCache.get(cacheKey);
  if (hit) return hit;

  const chord = parseChord(symbol);
  if (!chord) return [];
  const pcs = chordPitchClasses(chord);
  const required = new Set(pcs.filter((pc) => !chord.optional.some((o) => mod12(chord.root + o) === pc)));
  const bassPc = chord.bass ?? chord.root;
  const strings = tuning.length;
  // A 4-string instrument can't hold 5-note chords: also allow dropping extensions beyond the 7th/9th.
  const maxDistinct = strings;
  if (required.size > maxDistinct) {
    // Drop upper extensions until it fits; keep root, 3rd and 7th.
    const keep = [chord.root, ...chord.intervals.slice(1).map((i) => mod12(chord.root + i))];
    required.clear();
    keep.slice(0, maxDistinct).forEach((pc) => required.add(pc));
  }

  const found = new Map<string, { v: Voicing; score: number }>();
  const frets: (number | null)[] = new Array(strings).fill(null);

  for (let start = 1; start <= opts.maxFret - opts.maxStretch; start++) {
    const options: (number | null)[][] = tuning.map((open) => {
      const o: (number | null)[] = [null];
      if (pcs.includes(mod12(open))) o.push(0);
      for (let f = start; f <= start + opts.maxStretch; f++) if (pcs.includes(mod12(open + f))) o.push(f);
      return o;
    });

    const dfs = (s: number, startedSounding: boolean, stoppedSounding: boolean) => {
      if (s === strings) {
        evaluate();
        return;
      }
      for (const f of options[s]) {
        if (f === null) {
          // Mutes allowed only below the lowest sounding string or above the highest (no gaps), max 1 on top.
          if (startedSounding && !stoppedSounding && s < strings - 1) continue;
          frets[s] = null;
          dfs(s + 1, startedSounding, startedSounding);
        } else {
          if (stoppedSounding) continue;
          frets[s] = f;
          dfs(s + 1, true, false);
        }
      }
      frets[s] = null;
    };

    const evaluate = () => {
      const sounding = frets.filter((f) => f !== null).length;
      if (sounding < opts.minSoundingStrings) return;
      if (frets.every((f) => f === null || f === 0) && start > 1) return; // all-open: only count once
      const present = new Set<number>();
      let lowestMidi = Infinity;
      let lowestPc = -1;
      frets.forEach((f, i) => {
        if (f === null) return;
        const midi = tuning[i] + f;
        present.add(mod12(midi));
        if (midi < lowestMidi) {
          lowestMidi = midi;
          lowestPc = mod12(midi);
        }
      });
      for (const r of required) if (!present.has(r)) return;
      if (opts.bassMustBeRoot && lowestPc !== bassPc) return;
      const fretted = frets.filter((f): f is number => f !== null && f > 0);
      if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > opts.maxStretch) return;
      const key = frets.map((f) => (f === null ? 'x' : f)).join('-');
      if (found.has(key)) return;
      const v = makeVoicing([...frets]);
      if (!v) return;
      const used = new Set(v.fingers.filter((x) => x > 0)).size;
      found.set(key, { v, score: score(frets, tuning, chord, used, v.barres.length > 0) });
    };

    dfs(0, false, false);
  }

  const result = [...found.values()].sort((a, b) => a.score - b.score).slice(0, opts.limit).map((x) => x.v);
  generatedCache.set(cacheKey, result);
  return result;
}

/** Parses "x32010", "x-3-2-0-1-0" or "x 3 2 0 1 0" (lowest string first). */
export function parseFretString(text: string, strings = 6): (number | null)[] | null {
  const t = text.trim().toLowerCase();
  let parts: string[];
  if (/[-\s]/.test(t)) parts = t.split(/[-\s]+/).filter(Boolean);
  else if (t.length === strings) parts = t.split('');
  else return null;
  if (parts.length !== strings) return null;
  const out: (number | null)[] = [];
  for (const p of parts) {
    if (p === 'x') out.push(null);
    else if (/^\d{1,2}$/.test(p)) out.push(Number(p));
    else return null;
  }
  return out;
}

export function voicingKey(v: Voicing): string {
  return v.frets.map((f) => (f === null ? 'x' : f)).join('-');
}

/** Puts preferred voicings (from the sheet/source) first, then generated ones, without duplicates. */
export function mergeVoicings(preferred: Voicing[], generated: Voicing[]): Voicing[] {
  const seen = new Set<string>();
  const out: Voicing[] = [];
  for (const v of [...preferred, ...generated]) {
    const k = voicingKey(v);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

/** Piano: root-position close voicing around middle C, with the bass an octave below. */
export function pianoVoicing(symbol: string): { left: number[]; right: number[] } | null {
  const chord = parseChord(symbol);
  if (!chord) return null;
  const rootMidi = 60 + chord.root - (chord.root > 6 ? 12 : 0); // keep it around middle C
  // Stack intervals upwards so extensions (9th, 11th, 13th) land above the triad.
  const right: number[] = [];
  for (const i of chord.intervals) {
    let n = rootMidi + i;
    while (right.length && n <= right[right.length - 1]) n += 12;
    right.push(n);
  }
  const bassPc = chord.bass ?? chord.root;
  const bass = 36 + bassPc + (bassPc > 7 ? 0 : 12);
  return { left: [bass], right };
}
