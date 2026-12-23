import { transposeChord } from './chord';
import { formatKey, keyAccidental, type MusicalKey, transposeKey } from './key';
import { mod12, normalizeShift } from './notes';
import type { InstrumentId } from './tuning';

/**
 * Pitch model used everywhere in the app:
 *
 *   sounding pitch = written chord + transpose + capo + tuning offset
 *
 * - "written chord" is what the source chord sheet says (shapes).
 * - "transpose" is the user's shift of the shapes.
 * - "capo" is the fret the capo sits on.
 * - "tuning offset" is how far the tuning sounds from standard (Eb tuning = -1).
 */
export interface PitchSetup {
  transpose: number;
  capo: number;
  tuningOffset: number;
}

export const soundingShift = (s: PitchSetup): number => s.transpose + s.capo + s.tuningOffset;

export interface CapoSuggestion {
  /** Capo fret that puts the user back in the original key, or null if no capo is needed/possible. */
  capo: number;
  /** True when user's current capo already matches. */
  matchesCurrent: boolean;
  /** True when the capo makes the song sound an octave higher than the original (it can't go "down"). */
  octaveUp: boolean;
  /** Semitones the user would have to re-tune instead (negative = tune down), when relevant. */
  tuneInstead: number | null;
  message: string;
}

export const MAX_PRACTICAL_CAPO = 9;

/**
 * Where should the capo go so that the user's shapes (after transposing, in their tuning) sound in the
 * song's original key?
 *
 * Example: song is in standard tuning, no capo. User transposes -2 -> capo 2 restores the original key.
 */
export function suggestCapo(
  song: { capo: number; tuningOffset: number },
  user: { transpose: number; tuningOffset: number; capo: number },
): CapoSuggestion {
  const needed = song.capo + song.tuningOffset - user.transpose - user.tuningOffset;
  const capo = mod12(needed);
  const octaveUp = needed < 0;
  const tuneInstead = needed < 0 ? needed : capo > MAX_PRACTICAL_CAPO ? capo - 12 : null;
  let message: string;
  if (capo === 0 && !octaveUp) {
    message = 'No capo needed to play in the original key.';
  } else if (capo === 0) {
    message = `Your shapes sound ${-needed / 12} octave(s) above the original. No capo needed.`;
  } else {
    message = `Put the capo on fret ${capo} to play in the original key.`;
    if (octaveUp) message += ` (It will sound an octave higher; or tune down ${-needed} semitone${needed === -1 ? '' : 's'} with no capo.)`;
    else if (capo > MAX_PRACTICAL_CAPO) message += ` That's very high - you could tune down ${12 - capo} semitone${12 - capo === 1 ? '' : 's'} instead.`;
  }
  return { capo, matchesCurrent: capo === user.capo, octaveUp, tuneInstead, message };
}

/** Chords that are easy (open shapes) for each instrument. */
const EASY: Record<Exclude<InstrumentId, 'piano'>, Set<string>> = {
  guitar: new Set([
    'C', 'D', 'E', 'G', 'A', 'Am', 'Em', 'Dm',
    'A7', 'B7', 'C7', 'D7', 'E7', 'G7', 'Am7', 'Em7', 'Dm7',
    'Cmaj7', 'Dmaj7', 'Fmaj7', 'Amaj7', 'Gmaj7', 'Emaj7',
    'Asus2', 'Asus4', 'Dsus2', 'Dsus4', 'Esus4', 'Cadd9', 'Gadd9', 'Em9', 'A7sus4', 'E5', 'A5', 'D5', 'G5',
    'D/F#', 'G/B', 'C/G', 'C/E', 'A/C#', 'D/A', 'Am/G', 'Em/D', 'G/D', 'Am/C',
  ]),
  ukulele: new Set([
    'C', 'F', 'G', 'A', 'D', 'Am', 'Dm', 'Em', 'Gm', 'Bb',
    'C7', 'G7', 'A7', 'D7', 'E7', 'F7', 'Am7', 'Dm7', 'Cmaj7', 'Fmaj7', 'Gsus4', 'Csus4', 'Dsus4', 'Asus4', 'Cadd9',
  ]),
};
const MEDIUM: Record<Exclude<InstrumentId, 'piano'>, Set<string>> = {
  guitar: new Set(['F', 'Bm', 'Fm', 'Bb', 'B', 'F#m', 'Cm', 'Gm', 'Bm7', 'F#m7', 'C#m', 'F7', 'Bb7', 'Fmaj7']),
  ukulele: new Set(['E', 'Bm', 'B', 'Cm', 'Fm', 'Eb', 'Bb7', 'Bm7', 'F#m', 'C#m']),
};

/** 0..1 "how easy are these chord shapes" score. */
export function shapeEase(chords: string[], instrument: Exclude<InstrumentId, 'piano'> = 'guitar'): number {
  if (chords.length === 0) return 1;
  const total = chords.reduce((sum, c) => {
    const base = c.replace(/\(.*?\)/g, '');
    if (EASY[instrument].has(base)) return sum + 1;
    if (MEDIUM[instrument].has(base)) return sum + 0.45;
    return sum + 0.1;
  }, 0);
  return total / chords.length;
}

export interface CapoOption {
  capo: number;
  /** Shape transpose (relative to the written chords) needed with this capo to sound in the original key. */
  transpose: number;
  shapesKey: string;
  chords: string[];
  ease: number;
}

/**
 * For every capo position, which shapes would you play to sound in the original key, and how easy are they?
 * This powers the "capo helper" table.
 */
export function capoOptions(params: {
  writtenChords: string[];
  writtenKey: MusicalKey | null;
  songCapo: number;
  songTuningOffset: number;
  userTuningOffset: number;
  instrument: Exclude<InstrumentId, 'piano'>;
  maxCapo?: number;
}): CapoOption[] {
  const out: CapoOption[] = [];
  for (let capo = 0; capo <= (params.maxCapo ?? 7); capo++) {
    const transpose = normalizeShift(params.songCapo + params.songTuningOffset - params.userTuningOffset - capo);
    const key = params.writtenKey ? transposeKey(params.writtenKey, transpose) : null;
    const acc = key ? keyAccidental(key) : 'sharp';
    const chords = params.writtenChords.map((c) => transposeChord(c, transpose, acc));
    out.push({ capo, transpose, shapesKey: formatKey(key), chords, ease: shapeEase(chords, params.instrument) });
  }
  return out;
}
