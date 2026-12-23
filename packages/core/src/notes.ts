/** Pitch-class helpers. A pitch class (pc) is 0..11 where C = 0. */

export type Accidental = 'sharp' | 'flat';

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

/** "F#", "Bb", "e", "D♭" -> pitch class, or null if not a note name. */
export function noteToPc(name: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]*)$/.exec(name.trim());
  if (!m) return null;
  let pc = LETTER_PC[m[1].toUpperCase()];
  for (const ch of m[2]) pc += ch === '#' || ch === '♯' ? 1 : -1;
  return mod12(pc);
}

export function pcToName(pc: number, accidental: Accidental = 'sharp'): string {
  return (accidental === 'flat' ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];
}

/** MIDI note number -> "E2", "C#4"... */
export function midiToName(midi: number, accidental: Accidental = 'sharp'): string {
  return pcToName(midi, accidental) + (Math.floor(midi / 12) - 1);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Major-key roots that are conventionally written with flats. */
const FLAT_MAJOR_ROOTS = new Set([5, 10, 3, 8, 1]); // F Bb Eb Ab Db

/** Which accidental reads naturally in a given key. */
export function preferredAccidental(keyRootPc: number, minor: boolean): Accidental {
  const relativeMajor = minor ? mod12(keyRootPc + 3) : mod12(keyRootPc);
  return FLAT_MAJOR_ROOTS.has(relativeMajor) ? 'flat' : 'sharp';
}

/** Signed shortest distance between two pitch classes, in -5..+6. */
export function pcDistance(from: number, to: number): number {
  const d = mod12(to - from);
  return d > 6 ? d - 12 : d;
}

/** Normalises a semitone shift to -5..+6 (same pitch classes, smallest movement). */
export function normalizeShift(semitones: number): number {
  return pcDistance(0, semitones);
}
