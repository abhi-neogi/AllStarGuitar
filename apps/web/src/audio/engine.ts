import { midiToFrequency } from '@asg/core';

export type Timbre = 'guitar' | 'ukulele' | 'piano';

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * Web Audio synth: Karplus-Strong plucked strings and a simple additive piano, all generated
 * in code (no samples to download). Works in Android WebViews too.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private body!: BiquadFilterNode;
  private buffers = new Map<string, AudioBuffer>();
  private voices = new Map<string, Voice>();
  private noise: AudioBuffer | null = null;

  get context(): AudioContext {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      // Gentle low-pass "body" so synthesized strings sound less harsh.
      this.body = this.ctx.createBiquadFilter();
      this.body.type = 'lowpass';
      this.body.frequency.value = 4200;
      this.body.connect(this.master);
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Must be called from a user gesture (click) before playing. */
  async resume(): Promise<void> {
    if (this.context.state === 'suspended') await this.context.resume();
  }

  get now(): number {
    return this.context.currentTime;
  }

  private pluckBuffer(midi: number, timbre: Timbre): AudioBuffer {
    const key = `${timbre}:${midi}`;
    const hit = this.buffers.get(key);
    if (hit) return hit;
    const ctx = this.context;
    const sr = ctx.sampleRate;
    const freq = midiToFrequency(midi);
    const seconds = timbre === 'piano' ? 3 : 3.5;
    const len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);

    if (timbre === 'piano') {
      // Additive partials with faster decay on higher harmonics.
      const partials = [1, 0.5, 0.28, 0.14, 0.08, 0.04];
      for (let t = 0; t < len; t++) {
        const time = t / sr;
        let v = 0;
        partials.forEach((amp, i) => {
          const h = i + 1;
          v += amp * Math.sin(2 * Math.PI * freq * h * time * (1 + 0.0004 * h * h)) * Math.exp(-time * (1.2 + h * 0.9));
        });
        const attack = Math.min(1, time / 0.004);
        out[t] = v * attack * 0.5;
      }
    } else {
      // Karplus-Strong: a burst of filtered noise in a delay line that averages itself = plucked string.
      const n = Math.max(2, Math.round(sr / freq));
      const ring = new Float32Array(n);
      let prev = 0;
      const brightness = timbre === 'ukulele' ? 0.55 : 0.45;
      for (let i = 0; i < n; i++) {
        const white = Math.random() * 2 - 1;
        prev = prev + brightness * (white - prev);
        ring[i] = prev;
      }
      const sustain = timbre === 'ukulele' ? 0.994 : 0.997;
      let idx = 0;
      let peak = 0;
      for (let t = 0; t < len; t++) {
        const cur = ring[idx];
        const next = ring[(idx + 1) % n];
        ring[idx] = sustain * 0.5 * (cur + next);
        out[t] = cur;
        peak = Math.max(peak, Math.abs(cur));
        idx = (idx + 1) % n;
      }
      const norm = peak > 0 ? 0.6 / peak : 1;
      for (let t = 0; t < len; t++) out[t] *= norm;
    }
    this.buffers.set(key, buf);
    return buf;
  }

  /** Plays one note. `slot` identifies a string: a new note on the same string cuts the old one off. */
  note(midi: number, time: number, opts: { gain: number; timbre: Timbre; slot: string; duration?: number }): void {
    const ctx = this.context;
    this.damp(opts.slot, time);
    const src = ctx.createBufferSource();
    src.buffer = this.pluckBuffer(midi, opts.timbre);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(opts.gain, time);
    if (opts.duration) {
      gain.gain.setValueAtTime(opts.gain, time + opts.duration);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + opts.duration + 0.08);
    }
    src.connect(gain);
    gain.connect(this.body);
    src.start(time);
    src.stop(time + (opts.duration ? opts.duration + 0.1 : src.buffer.duration));
    const voice = { src, gain };
    this.voices.set(opts.slot, voice);
    src.onended = () => {
      if (this.voices.get(opts.slot) === voice) this.voices.delete(opts.slot);
    };
  }

  /** Quickly fades whatever is ringing on a string (used before re-striking, and for muted strums). */
  damp(slot: string, time: number): void {
    const v = this.voices.get(slot);
    if (!v) return;
    try {
      v.gain.gain.cancelScheduledValues(time);
      v.gain.gain.setTargetAtTime(0, time, 0.015);
      v.src.stop(time + 0.12);
    } catch {
      // already stopped
    }
    this.voices.delete(slot);
  }

  dampAll(time: number): void {
    for (const slot of [...this.voices.keys()]) this.damp(slot, time);
  }

  /** Percussive "chuck" for muted strums. */
  chuck(time: number, gain: number): void {
    const ctx = this.context;
    if (!this.noise) {
      const len = Math.floor(ctx.sampleRate * 0.08);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len / 6));
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(time);
  }

  /** Metronome click. */
  click(time: number, accent: boolean): void {
    const ctx = this.context;
    const osc = ctx.createOscillator();
    osc.frequency.value = accent ? 1600 : 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    osc.connect(g);
    g.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.06);
  }
}

export const audio = new AudioEngine();
