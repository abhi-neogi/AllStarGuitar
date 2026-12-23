import { isChord } from './chord';
import type { Sheet, SheetToken } from './sheet';

/**
 * How long each chord lasts. Chord sheets don't say, so we estimate from the layout:
 * - chord-only lines (intros, "Em G D C x4"): one bar per chord
 * - chord + lyric lines: a line is usually 2 or 4 bars; chords share it by where they sit on the line
 * Users can override any chord; overrides are keyed by chord id.
 */

export interface TimedChord {
  /** `${lineIndex}:${chordIndexInLine}` - stable for a given sheet. Repeats of a line share the id. */
  id: string;
  chord: string;
  line: number;
  /** Index into sheet.sections, or -1 before the first section. */
  section: number;
  beats: number;
  /** True when `beats` is our guess rather than the user's. */
  estimated: boolean;
}

export const chordId = (line: number, index: number): string => `${line}:${index}`;

interface Placed {
  chord: string;
  index: number;
  col: number;
}

function placeChords(tokens: SheetToken[]): Placed[] {
  const out: Placed[] = [];
  let col = 0;
  let index = 0;
  for (const t of tokens) {
    if (t.type === 'chord') {
      if (isChord(t.chord)) out.push({ chord: t.chord, index, col });
      index++;
      col += t.chord.length;
    } else col += t.text.length;
  }
  return out;
}

/** Bars for a chord + lyric line. */
function lineBars(count: number, lineLength: number): number {
  const base = lineLength > 45 ? 4 : 2;
  const bars = Math.max(base, count <= 4 ? count : Math.ceil(count / 2));
  return bars <= 2 ? 2 : bars <= 4 ? 4 : bars <= 6 ? 6 : 8;
}

/** Splits `total` beats between chords by their horizontal space, in steps of `step` beats (min one step each). */
function distribute(weights: number[], total: number, step: number): number[] {
  const units = Math.round(total / step);
  const n = weights.length;
  if (units <= n) return weights.map(() => step);
  const sum = weights.reduce((a, b) => a + b, 0) || n;
  // Roughly even spacing -> split evenly when it divides cleanly (the common case).
  const max = Math.max(...weights);
  const min = Math.min(...weights);
  if (units % n === 0 && max <= min * 2.5) return weights.map(() => (units / n) * step);
  const raw = weights.map((w) => 1 + (w / sum) * (units - n));
  const out = raw.map(Math.floor);
  let left = units - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k].i]++;
  return out.map((u) => u * step);
}

/** Estimated beats for every chord on one sheet line, by chord index in the line. */
export function estimateLine(
  tokens: SheetToken[],
  lyric: string | null,
  beatsPerBar: number,
): { chord: string; index: number; beats: number }[] {
  const placed = placeChords(tokens);
  if (placed.length === 0) return [];
  if (lyric === null) return placed.map((p) => ({ chord: p.chord, index: p.index, beats: beatsPerBar }));
  const last = placed[placed.length - 1];
  const lineLength = Math.max(lyric.trimEnd().length, last.col + last.chord.length);
  const spans = placed.map((p, i) => (i + 1 < placed.length ? placed[i + 1].col - p.col : 0));
  const avg = placed.length > 1 ? spans.slice(0, -1).reduce((a, b) => a + b, 0) / (placed.length - 1) : lineLength;
  // The last chord usually rings into the gap before the next line.
  spans[spans.length - 1] = Math.max(lineLength - last.col, avg);
  const step = beatsPerBar % 2 === 0 ? beatsPerBar / 2 : beatsPerBar;
  const beats = distribute(spans.map((s) => Math.max(1, s)), lineBars(placed.length, lineLength) * beatsPerBar, step);
  return placed.map((p, i) => ({ chord: p.chord, index: p.index, beats: beats[i] }));
}

/** Every chord in playing order with its duration (overrides win over estimates). */
export function buildTimeline(sheet: Sheet, beatsPerBar: number, overrides: Record<string, number> = {}): TimedChord[] {
  const out: TimedChord[] = [];
  let section = -1;
  sheet.lines.forEach((l, lineIdx) => {
    if (l.type === 'section') section = sheet.sections.findIndex((s) => s.line === lineIdx);
    if (l.type !== 'chords') return;
    const est = estimateLine(l.tokens, l.lyric, beatsPerBar);
    const times = l.lyric === null ? l.repeat : 1;
    for (let r = 0; r < times; r++) {
      for (const e of est) {
        const id = chordId(lineIdx, e.index);
        const o = overrides[id];
        out.push({ id, chord: e.chord, line: lineIdx, section, beats: o ?? e.beats, estimated: o === undefined });
      }
    }
  });
  return out;
}

/** "½", "1", "1½", "2"... for a duration in beats. */
export function formatBars(beats: number, beatsPerBar: number): string {
  const bars = beats / beatsPerBar;
  const whole = Math.floor(bars + 1e-9);
  const frac = bars - whole;
  const fracText = Math.abs(frac - 0.5) < 0.01 ? '½' : Math.abs(frac - 0.25) < 0.01 ? '¼' : Math.abs(frac - 0.75) < 0.01 ? '¾' : frac > 0.01 ? frac.toFixed(2).slice(1) : '';
  return whole === 0 && fracText ? fracText : `${whole}${fracText}`;
}

/** Choices offered when editing a chord's length, in beats. */
export function barChoices(beatsPerBar: number): number[] {
  return [0.5, 1, 1.5, 2, 3, 4, 6, 8].map((b) => b * beatsPerBar).filter((b) => Number.isInteger(b * 2));
}

/**
 * Turns tap-along timestamps into chord lengths.
 * `taps[i]` is when chord `ids[i]` started (seconds); the final tap marks the end of the last chord,
 * so there is one more tap than chords measured. Lengths are rounded to half bars (whole bars in odd meters).
 * A chord id heard several times (repeated lines) takes the median.
 */
export function tapsToBeats(ids: string[], taps: number[], bpm: number, beatsPerBar: number): Record<string, number> {
  const step = beatsPerBar % 2 === 0 ? beatsPerBar / 2 : beatsPerBar;
  const samples = new Map<string, number[]>();
  for (let i = 0; i + 1 < taps.length && i < ids.length; i++) {
    const raw = ((taps[i + 1] - taps[i]) * bpm) / 60;
    const beats = Math.max(step, Math.round(raw / step) * step);
    samples.set(ids[i], [...(samples.get(ids[i]) ?? []), beats]);
  }
  const out: Record<string, number> = {};
  for (const [id, xs] of samples) out[id] = [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  return out;
}
