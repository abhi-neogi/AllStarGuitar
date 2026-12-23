import { describe, expect, it } from 'vitest';
import { buildTimeline, estimateLine, formatBars, parseSheet, tapsToBeats } from '../src';

const sheet = parseSheet(`[Intro]
[ch]Em7[/ch]   [ch]G[/ch]   [ch]Dsus4[/ch]   [ch]A7sus4[/ch]   x2

[Verse 1]
[tab][ch]Em7[/ch]      [ch]G[/ch]
Today is gonna be the day[/tab]
[tab][ch]Em7[/ch]                  [ch]G[/ch]       [ch]Dsus4[/ch]           [ch]A7sus4[/ch]
I don't believe that anybody feels the way I do[/tab]
[tab][ch]C[/ch]
Long held note here[/tab]`);

describe('timing estimates', () => {
  const tl = buildTimeline(sheet, 4);

  it('gives chord-only lines one bar per chord, with repeats', () => {
    const intro = tl.filter((t) => t.section === 0);
    expect(intro).toHaveLength(8);
    expect(intro.every((t) => t.beats === 4)).toBe(true);
  });

  it('splits lyric lines into 2 or 4 bars by chord position', () => {
    const verse = tl.filter((t) => t.section === 1);
    expect(verse.slice(0, 2).map((t) => t.beats)).toEqual([4, 4]); // 2 chords, short line = 2 bars
    expect(verse.slice(2, 6).map((t) => t.beats)).toEqual([4, 4, 4, 4]); // 4 chords, long line = 4 bars
    expect(verse[6]).toMatchObject({ chord: 'C', beats: 8 }); // single chord holds a 2-bar line
  });

  it('uneven spacing gives uneven lengths in half bars', () => {
    const tokens = parseSheet('[ch]G[/ch]                              [ch]C[/ch]  [ch]D[/ch]\nA long stretch of words over G then c d').lines[0];
    if (tokens.type !== 'chords') throw new Error();
    const est = estimateLine(tokens.tokens, tokens.lyric, 4).map((e) => e.beats);
    expect(est.reduce((a, b) => a + b, 0)).toBe(16);
    expect(est[0]).toBeGreaterThan(est[1]);
    expect(est.every((b) => b % 2 === 0)).toBe(true);
  });

  it('uses overrides', () => {
    const id = tl.find((t) => t.chord === 'C')!.id;
    const t2 = buildTimeline(sheet, 4, { [id]: 2 });
    expect(t2.find((t) => t.id === id)).toMatchObject({ beats: 2, estimated: false });
  });

  it('formats bar counts', () => {
    expect(formatBars(2, 4)).toBe('½');
    expect(formatBars(6, 4)).toBe('1½');
    expect(formatBars(8, 4)).toBe('2');
  });
});

describe('tap along', () => {
  it('converts taps to half-bar lengths at the given tempo', () => {
    // 120 bpm: 1 bar of 4/4 = 2s.
    const r = tapsToBeats(['a', 'b', 'c'], [0, 2.1, 5.9, 7.0], 120, 4);
    expect(r).toEqual({ a: 4, b: 8, c: 2 });
  });
  it('uses the median for repeated chords and ignores untapped ones', () => {
    const r = tapsToBeats(['a', 'a', 'a', 'b'], [0, 2, 4, 8], 120, 4);
    expect(r).toEqual({ a: 4 });
  });
});
