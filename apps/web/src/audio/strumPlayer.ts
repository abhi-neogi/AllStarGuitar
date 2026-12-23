import { slotsPerBar, slotsPerBeat, type StrumPattern } from '@asg/core';
import { audio, type Timbre } from './engine';

/** One bar of the plan: which chord(s) to strum and from which slot each starts. */
export interface PlanChord {
  name: string;
  /** Strum notes (low string first). */
  notes: number[];
  /** Bass/root MIDI note, if known. */
  root?: number | null;
  /** Slot in the bar where this chord starts. */
  fromSlot: number;
  /** TimedChord id, so the UI can highlight the exact chord in the sheet. */
  id?: string;
  line?: number;
  /** False when this is the continuation of a chord from the previous bar. */
  change?: boolean;
}

export interface PlanBar {
  chords: PlanChord[];
}

/**
 * strum: the strumming pattern
 * strum-bass: pattern plus the root note on beat 1 and on chord changes
 * root: only the root note (on chord changes and each bar) - easiest to follow along with
 */
export type SoundMode = 'strum' | 'strum-bass' | 'root';

export interface PlayOptions {
  bars: PlanBar[];
  pattern: StrumPattern;
  bpm: number;
  timbre: Timbre;
  countIn: boolean;
  metronome: boolean;
  loop: boolean;
  sound?: SoundMode;
  /** Called (roughly in sync with the audio) for every slot: bar index, slot in bar, chord. Count-in bars are -1. */
  onTick?: (bar: number, slot: number, chord: PlanChord | null) => void;
  onEnd?: () => void;
}

const LOOKAHEAD_S = 0.15;
const TICK_MS = 25;

/**
 * Lookahead scheduler: every 25ms, schedules the audio events that fall in the next 150ms.
 * Tempo can change while playing.
 */
export class StrumPlayer {
  private timer: number | null = null;
  private timeouts: number[] = [];
  private opts: PlayOptions | null = null;
  private bar = 0;
  private slot = 0;
  private nextTime = 0;
  private bpm = 90;

  get playing(): boolean {
    return this.timer !== null;
  }

  setBpm(bpm: number): void {
    this.bpm = Math.max(30, Math.min(260, bpm));
  }

  async start(opts: PlayOptions): Promise<void> {
    this.stop();
    if (opts.bars.length === 0) return;
    await audio.resume();
    this.opts = opts;
    this.bpm = opts.bpm;
    this.bar = opts.countIn ? -1 : 0;
    this.slot = 0;
    this.nextTime = audio.now + 0.08;
    this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.timeouts.forEach((t) => window.clearTimeout(t));
    this.timeouts = [];
    if (this.opts) audio.dampAll(audio.now);
    this.opts = null;
  }

  private at(time: number, fn: () => void) {
    const ms = Math.max(0, (time - audio.now) * 1000);
    this.timeouts.push(window.setTimeout(fn, ms));
    if (this.timeouts.length > 200) this.timeouts = this.timeouts.slice(-100);
  }

  private schedule(): void {
    const o = this.opts;
    if (!o) return;
    const p = o.pattern;
    const perBar = slotsPerBar(p);
    const perBeat = slotsPerBeat(p);
    const patternBars = Math.max(1, Math.ceil(p.strokes.length / perBar));

    while (this.nextTime < audio.now + LOOKAHEAD_S) {
      const slotDur = 60 / this.bpm / perBeat;
      const t = this.nextTime;
      const bar = this.bar;
      const slot = this.slot;

      if (slot % perBeat === 0 && (o.metronome || bar < 0)) audio.click(t, slot === 0);

      if (bar >= 0) {
        const planBar = o.bars[bar];
        const chord = [...planBar.chords].reverse().find((c) => slot >= c.fromSlot) ?? planBar.chords[0];
        const stroke = p.strokes[(bar % patternBars) * perBar + slot] ?? { kind: 'rest' as const };
        const sound = o.sound ?? 'strum';
        if (sound !== 'root' && stroke.kind !== 'rest' && chord)
          this.strum(chord.notes, stroke.kind, !!stroke.muted, !!stroke.accent, t, o.timbre);
        if (sound !== 'strum' && chord?.root != null && slot === chord.fromSlot) {
          // Root on each chord change and at the start of every bar.
          const timbre: Timbre = o.timbre === 'piano' ? 'piano' : 'guitar';
          audio.note(chord.root, t, { gain: sound === 'root' ? 0.95 : 0.8, timbre, slot: 'bass' });
        }
        const current = chord ?? null;
        this.at(t, () => o.onTick?.(bar, slot, current));
      } else {
        this.at(t, () => o.onTick?.(-1, slot, null));
      }

      this.nextTime += slotDur;
      this.slot++;
      if (this.slot >= perBar) {
        this.slot = 0;
        this.bar++;
        if (this.bar >= o.bars.length) {
          if (o.loop) this.bar = 0;
          else {
            const end = this.nextTime;
            // Let the last chord ring out; just tidy up and notify.
            this.at(end, () => {
              this.timeouts = [];
              if (this.opts === o) this.opts = null;
              o.onEnd?.();
            });
            window.clearInterval(this.timer!);
            this.timer = null;
            return;
          }
        }
      }
    }
  }

  private strum(notes: number[], dir: 'down' | 'up', muted: boolean, accent: boolean, t: number, timbre: Timbre) {
    if (notes.length === 0) return;
    const base = accent ? 0.95 : dir === 'down' ? 0.75 : 0.55;
    if (timbre === 'piano') {
      if (muted) return;
      const chordNotes = dir === 'up' ? notes.slice(1) : notes;
      chordNotes.forEach((n, i) => audio.note(n, t, { gain: base * 0.55, timbre, slot: `p${i}` }));
      return;
    }
    // Strings are in low->high order. Up strums mostly hit the higher strings.
    const order = notes.map((n, i) => ({ n, i }));
    const hit = dir === 'down' ? order : order.slice(Math.max(0, order.length - 4)).reverse();
    const spread = accent ? 0.008 : 0.013;
    if (muted) {
      audio.chuck(t, base * 0.6);
      hit.forEach(({ n, i }, k) => audio.note(n, t + k * 0.004, { gain: base * 0.25, timbre, slot: `s${i}`, duration: 0.03 }));
      return;
    }
    hit.forEach(({ n, i }, k) => audio.note(n, t + k * spread, { gain: base * (0.85 + Math.random() * 0.15), timbre, slot: `s${i}` }));
  }
}

export const strumPlayer = new StrumPlayer();
