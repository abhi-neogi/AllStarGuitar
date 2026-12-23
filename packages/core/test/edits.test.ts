import { describe, expect, it } from 'vitest';
import { applySongEdits, contentToPlainText, isChordLine, parseSheet, plainTextToContent, uniqueChords } from '../src';
import type { Song } from '../src';

const content = `[Verse]
[tab][ch]Em7[/ch]      [ch]G[/ch]
Today is gonna be the day[/tab]
[ch]C[/ch]  [ch]D/F#[/ch]  x2`;

describe('sheet text editing', () => {
  it('round-trips markup through plain text', () => {
    const text = contentToPlainText(content);
    expect(text).toBe('[Verse]\nEm7      G\nToday is gonna be the day\nC  D/F#  x2');
    const back = parseSheet(plainTextToContent(text));
    const orig = parseSheet(content);
    expect(uniqueChords(back)).toEqual(uniqueChords(orig));
    expect(back.lines).toEqual(orig.lines);
  });

  it('tells chord lines from lyrics', () => {
    expect(isChordLine('Am   G   F  |  E7  x4')).toBe(true);
    expect(isChordLine('Today is gonna be the day')).toBe(false);
    expect(isChordLine('A day in the life')).toBe(false);
  });
});

describe('applySongEdits', () => {
  const song = {
    content, key: 'F#m', keySource: 'source', capo: 2, tuning: { name: 'Standard', value: 'E A D G B E' },
    tempo: { bpm: 88, sources: [] }, sourceVoicings: { Em7: [] },
    strumPatterns: [{ id: 'a' }, { id: 'b' }],
  } as unknown as Song;

  it('overrides parts and hides/adds patterns', () => {
    const s = applySongEdits(song, { key: 'Em', capo: 0, bpm: 90, hiddenPatternIds: ['a'], extraPatterns: [{ id: 'x' } as never] });
    expect(s.key).toBe('Em');
    expect(s.keySource).toBe('user');
    expect(s.capo).toBe(0);
    expect(s.tempo.bpm).toBe(90);
    expect(s.strumPatterns.map((p) => p.id)).toEqual(['x', 'b']);
  });

  it('drops source shapes when the sheet is replaced by hand', () => {
    expect(applySongEdits(song, { content: 'C' }).sourceVoicings).toEqual({});
  });
});
