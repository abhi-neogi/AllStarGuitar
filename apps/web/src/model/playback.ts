import { parseChord, pianoVoicing, slotsPerBeat, type SongPrefs, voicingMidi } from '@asg/core';
import type { PlanBar } from '../audio/strumPlayer';
import type { SongModel } from './songModel';

/** Notes to play for a displayed chord, using the same shape the diagram shows. */
export function chordNotes(model: SongModel, prefs: SongPrefs, chord: string): number[] {
  if (prefs.instrument === 'piano') {
    const v = pianoVoicing(chord);
    return v ? [...v.left, ...v.right] : [];
  }
  const tuning = model.userTuning;
  if (!tuning) return [];
  const list = model.voicingsFor(chord);
  const idx = Math.min(prefs.voicingChoice[model.voicingKey(chord)] ?? 0, Math.max(0, list.length - 1));
  const v = list[idx];
  return v ? voicingMidi(v, tuning.notes, prefs.capo) : [];
}

/**
 * Bass note (slash bass or root) for a displayed chord, at concert pitch, in the C2..B2 octave.
 * On guitar/ukulele the capo raises the chord, so the root follows it.
 */
export function rootNote(model: SongModel, prefs: SongPrefs, chord: string): number | null {
  const c = parseChord(chord);
  if (!c) return null;
  const shift = prefs.instrument === 'piano' ? 0 : prefs.capo + (model.userTuning?.offset ?? 0);
  return 36 + ((((c.bass ?? c.root) + shift) % 12) + 12) % 12;
}

export type PlayLength = { kind: 'bars'; bars: number } | { kind: 'section' } | { kind: 'song' };

export interface PlanRequest {
  /** Index into sheet.sections, or -1 for the beginning. */
  startSection: number;
  length: PlayLength;
}

const MAX_BARS = 400;

/**
 * Lays the song's chords (with their lengths) out into bars, starting from a section.
 * A chord longer than a bar continues into the next; shorter ones share a bar.
 */
export function buildPlan(model: SongModel, prefs: SongPrefs, req: PlanRequest): PlanBar[] {
  const tl = model.timeline;
  if (tl.length === 0) return [];
  let start = req.startSection < 0 ? 0 : tl.findIndex((t) => t.section >= req.startSection);
  if (start < 0) start = 0;
  let items = tl.slice(start);
  if (req.length.kind === 'section') {
    const sec = items[0].section;
    const end = items.findIndex((t) => t.section !== sec);
    if (end > 0) items = items.slice(0, end);
  }
  const loopItems = req.length.kind === 'bars';
  const maxBars = req.length.kind === 'bars' ? req.length.bars : MAX_BARS;

  const bpb = model.beatsPerBar;
  const spb = slotsPerBeat(model.pattern);
  const bars: PlanBar[] = [];
  let bar: PlanBar = { chords: [] };
  let pos = 0; // beats into the current bar
  let i = 0;
  while (bars.length < maxBars) {
    if (i >= items.length) {
      if (!loopItems) break;
      i = 0;
    }
    const item = items[i++];
    const name = model.display(item.chord);
    const notes = chordNotes(model, prefs, name);
    const root = rootNote(model, prefs, name);
    let remaining = Math.max(0.5, item.beats);
    let first = true;
    while (remaining > 1e-6 && bars.length < maxBars) {
      const take = Math.min(remaining, bpb - pos);
      bar.chords.push({ name, notes, root, fromSlot: Math.round(pos * spb), id: item.id, line: item.line, change: first });
      first = false;
      pos += take;
      remaining -= take;
      if (pos >= bpb - 1e-6) {
        bars.push(bar);
        bar = { chords: [] };
        pos = 0;
      }
    }
  }
  if (bar.chords.length && bars.length < maxBars) bars.push(bar);
  return bars;
}
