export type StrokeKind = 'down' | 'up' | 'rest';

export interface Stroke {
  kind: StrokeKind;
  accent?: boolean;
  /** Percussive muted "chuck". */
  muted?: boolean;
}

export interface SourceRef {
  id: string;
  label: string;
  url?: string;
}

export interface StrumPattern {
  id: string;
  name: string;
  source: SourceRef;
  bpm: number | null;
  /** Slots per 4/4 bar: 8 = eighth notes, 16 = sixteenths, 12 = eighth-note triplets. */
  subdivision: 8 | 12 | 16;
  beatsPerBar: number;
  /** Strokes for one or more bars (length = bars * slotsPerBar). */
  strokes: Stroke[];
}

export const slotsPerBeat = (p: Pick<StrumPattern, 'subdivision'>): number => p.subdivision / 4;
export const slotsPerBar = (p: Pick<StrumPattern, 'subdivision' | 'beatsPerBar'>): number =>
  slotsPerBeat(p) * p.beatsPerBar;
export const patternBars = (p: StrumPattern): number => Math.max(1, Math.ceil(p.strokes.length / slotsPerBar(p)));

/** Count labels under each slot: "1 & 2 &", "1 e & a", or "1 & a" for triplets. */
export function slotLabel(p: Pick<StrumPattern, 'subdivision' | 'beatsPerBar'>, slot: number): string {
  const per = slotsPerBeat(p);
  const beat = Math.floor((slot % slotsPerBar(p)) / per) + 1;
  const sub = slot % per;
  if (sub === 0) return String(beat);
  if (per === 2) return '&';
  if (per === 3) return sub === 1 ? '&' : 'a';
  return ['', 'e', '&', 'a'][sub];
}

/**
 * Ultimate Guitar strumming codes: hundreds digit = direction (0 down, 1 up, 2 rest),
 * units digit = style (1 normal, 2 accent, 3 muted).
 */
export function decodeUgStroke(code: number): Stroke {
  const dir = Math.floor(code / 100);
  const style = code % 100;
  if (dir >= 2 || style === 0) return { kind: 'rest' };
  return { kind: dir === 1 ? 'up' : 'down', accent: style === 2 || undefined, muted: style === 3 || undefined };
}

export function patternSignature(p: Pick<StrumPattern, 'subdivision' | 'strokes'>): string {
  return (
    p.subdivision +
    ':' +
    p.strokes.map((s) => (s.kind === 'rest' ? '-' : (s.kind === 'down' ? 'D' : 'U') + (s.muted ? 'x' : s.accent ? '>' : ''))).join('')
  );
}

/** Compact text like "D - D U - U D U". */
export function patternText(p: StrumPattern): string {
  return p.strokes.map((s) => (s.kind === 'rest' ? '-' : s.muted ? 'x' : s.kind === 'down' ? 'D' : 'U')).join(' ');
}

/** Builds strokes from a compact string: D = down, U = up, > = accented down, X = muted down, x = muted up, - = rest. */
export function patternFromText(text: string): Stroke[] {
  return text
    .replace(/\s+/g, '')
    .split('')
    .map((ch): Stroke => {
      switch (ch) {
        case 'D':
          return { kind: 'down' };
        case 'U':
          return { kind: 'up' };
        case 'X':
          return { kind: 'down', muted: true };
        case 'x':
          return { kind: 'up', muted: true };
        case '>':
          return { kind: 'down', accent: true };
        default:
          return { kind: 'rest' };
      }
    });
}

const GENERIC = { id: 'generic', label: 'Common pattern' };

const generic = (id: string, name: string, subdivision: 8 | 12 | 16, text: string, beatsPerBar = 4): StrumPattern => ({
  id: `generic-${id}`,
  name,
  source: GENERIC,
  bpm: null,
  subdivision,
  beatsPerBar,
  strokes: patternFromText(text),
});

/** Widely used patterns, offered when sources have none (or as alternatives). */
export const GENERIC_PATTERNS: StrumPattern[] = [
  generic('folk', 'Folk / pop (D DU UDU)', 8, 'D-DU-UDU'),
  generic('eighths', 'Straight eighths', 8, 'DUDUDUDU'),
  generic('ballad', 'Ballad', 8, 'D-D-DUDU'),
  generic('rock', 'Rock downstrokes', 8, 'DDDDDDDD'),
  generic('chuck', 'Percussive chuck', 8, 'D-XUDUXU'),
  generic('reggae', 'Reggae offbeat', 8, '-U-U-U-U'),
  generic('sixteenth-pop', 'Sixteenth pop', 16, 'D-D-XUDUD-DUXUDU'),
  generic('waltz', 'Waltz 3/4', 8, 'D-DUDU', 3),
  generic('shuffle', 'Shuffle (triplet)', 12, 'D-UD-UD-UD-U'),
];

export function emptyPattern(subdivision: 8 | 12 | 16 = 8, beatsPerBar = 4): Stroke[] {
  return Array.from({ length: (subdivision / 4) * beatsPerBar }, () => ({ kind: 'rest' as const }));
}

/** Click-to-edit cycle: down -> up -> muted down -> muted up -> rest -> down. */
export function cycleStroke(s: Stroke): Stroke {
  if (s.kind === 'down' && !s.muted) return { kind: 'up' };
  if (s.kind === 'up' && !s.muted) return { kind: 'down', muted: true };
  if (s.kind === 'down' && s.muted) return { kind: 'up', muted: true };
  if (s.kind === 'up' && s.muted) return { kind: 'rest' };
  return { kind: 'down' };
}
