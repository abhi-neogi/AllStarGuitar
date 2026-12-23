import { midiToName, mod12, noteToPc, pcToName } from './notes';

export type InstrumentId = 'guitar' | 'ukulele' | 'piano';

export interface Tuning {
  id: string;
  instrument: Exclude<InstrumentId, 'piano'>;
  name: string;
  /** Open-string MIDI notes, lowest (thickest) string first. */
  notes: number[];
  /**
   * How far this tuning sounds from the instrument's standard tuning, for chord-name purposes.
   * Chord sheets for "Eb tuning" are written as standard shapes, so the shapes sound 1 semitone lower: offset -1.
   * Tunings that change shapes (Drop D, DADGAD, open tunings) use 0 and the diagrams are generated for the real strings.
   */
  offset: number;
}

const g = (id: string, name: string, notes: number[], offset = 0): Tuning => ({ id, instrument: 'guitar', name, notes, offset });
const u = (id: string, name: string, notes: number[], offset = 0): Tuning => ({ id, instrument: 'ukulele', name, notes, offset });

export const TUNINGS: Tuning[] = [
  g('guitar-standard', 'Standard', [40, 45, 50, 55, 59, 64]),
  g('guitar-half-down', 'Half step down (Eb)', [39, 44, 49, 54, 58, 63], -1),
  g('guitar-full-down', 'Full step down (D)', [38, 43, 48, 53, 57, 62], -2),
  g('guitar-half-up', 'Half step up (F)', [41, 46, 51, 56, 60, 65], 1),
  g('guitar-drop-d', 'Drop D', [38, 45, 50, 55, 59, 64]),
  g('guitar-drop-csharp', 'Drop C#', [37, 44, 49, 54, 58, 63], -1),
  g('guitar-drop-c', 'Drop C', [36, 43, 48, 53, 57, 62], -2),
  g('guitar-double-drop-d', 'Double Drop D', [38, 45, 50, 55, 59, 62]),
  g('guitar-dadgad', 'DADGAD', [38, 45, 50, 55, 57, 62]),
  g('guitar-open-g', 'Open G', [38, 43, 50, 55, 59, 62]),
  g('guitar-open-d', 'Open D', [38, 45, 50, 54, 57, 62]),
  g('guitar-open-e', 'Open E', [40, 47, 52, 56, 59, 64]),
  g('guitar-open-c', 'Open C', [36, 43, 48, 55, 60, 64]),
  u('ukulele-standard', 'Standard (GCEA)', [67, 60, 64, 69]),
  u('ukulele-low-g', 'Low G (GCEA)', [55, 60, 64, 69]),
  u('ukulele-d', 'D tuning (ADF#B)', [69, 62, 66, 71], 2),
  u('ukulele-baritone', 'Baritone (DGBE)', [50, 55, 59, 64]),
];

export const DEFAULT_TUNING: Record<Exclude<InstrumentId, 'piano'>, string> = {
  guitar: 'guitar-standard',
  ukulele: 'ukulele-standard',
};

export function getTuning(id: string): Tuning {
  return TUNINGS.find((t) => t.id === id) ?? TUNINGS[0];
}

export function tuningsFor(instrument: InstrumentId): Tuning[] {
  return TUNINGS.filter((t) => t.instrument === instrument);
}

/** The tuning the chord *names* refer to: real strings minus the offset (e.g. Eb tuning -> standard). */
export function nominalNotes(t: Tuning): number[] {
  return t.notes.map((n) => n - t.offset);
}

export function tuningLabel(t: Tuning): string {
  return t.notes.map((n) => pcToName(n, t.offset < 0 ? 'flat' : 'sharp')).join(' ');
}

export function tuningNoteNames(t: Tuning): string[] {
  return t.notes.map((n) => midiToName(n, t.offset < 0 ? 'flat' : 'sharp'));
}

const STANDARD_GUITAR = [40, 45, 50, 55, 59, 64];

/**
 * Matches a tuning description like "E A D G B E" or "Eb Ab Db Gb Bb Eb" (low to high) to a preset.
 * Unknown 6-string tunings become a custom tuning so the app still works.
 */
export function matchTuning(value: string | null | undefined): Tuning {
  if (!value) return TUNINGS[0];
  const names = value.trim().split(/[\s,-]+/).filter(Boolean);
  const pcs = names.map(noteToPc);
  if (pcs.some((p) => p === null) || pcs.length === 0) return TUNINGS[0];
  const instrument = pcs.length === 4 ? 'ukulele' : 'guitar';
  const preset = TUNINGS.find(
    (t) => t.instrument === instrument && t.notes.length === pcs.length && t.notes.every((n, i) => mod12(n) === pcs[i]),
  );
  if (preset) return preset;
  if (pcs.length !== 6) return TUNINGS[0];
  // Custom guitar tuning: put each string in the octave nearest standard.
  const notes = pcs.map((pc, i) => {
    const std = STANDARD_GUITAR[i];
    const diff = mod12(pc! - std);
    return std + (diff > 6 ? diff - 12 : diff);
  });
  const shifts = notes.map((n, i) => n - STANDARD_GUITAR[i]);
  const uniform = shifts.every((s) => s === shifts[0]);
  // Uniform shift (all strings down 1) or "drop" variant (top 5 uniform) -> sheets are written as shapes.
  const top5 = shifts.slice(1).every((s) => s === shifts[1]);
  const offset = uniform ? shifts[0] : top5 ? shifts[1] : 0;
  return { id: 'guitar-custom', instrument: 'guitar', name: `Custom (${names.join(' ')})`, notes, offset };
}
