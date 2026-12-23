import { describe, expect, it } from 'vitest';
import {
  capoOptions,
  chordSequence,
  chunkLine,
  decodeUgStroke,
  detectKey,
  formatKey,
  generateVoicings,
  getTuning,
  matchTuning,
  nominalNotes,
  parseChord,
  parseKey,
  parseSheet,
  pianoVoicing,
  renderChordTokens,
  suggestCapo,
  transposeChord,
  uniqueChords,
  voicingKey,
} from '../src';

const STD = [40, 45, 50, 55, 59, 64];

describe('chords', () => {
  it('parses common symbols', () => {
    expect(parseChord('F#m7/C#')).toMatchObject({ root: 6, quality: 'm7', bass: 1 });
    expect(parseChord('Cadd9')?.intervals).toEqual([0, 4, 7, 2]);
    expect(parseChord('Bbmaj7')?.root).toBe(10);
    expect(parseChord('Dsus')?.quality).toBe('sus4');
    expect(parseChord('A7sus4')?.quality).toBe('7sus4');
    expect(parseChord('x4')).toBeNull();
    expect(parseChord('N.C.')).toBeNull();
  });

  it('transposes and keeps the written suffix', () => {
    expect(transposeChord('Em7', 2)).toBe('F#m7');
    expect(transposeChord('G/F#', -2, 'flat')).toBe('F/E');
    expect(transposeChord('A7sus4', 1, 'flat')).toBe('Bb7sus4');
    expect(transposeChord('C', 12)).toBe('C');
  });
});

describe('keys', () => {
  it('parses and formats', () => {
    expect(parseKey('F#m')).toEqual({ root: 6, minor: true });
    expect(formatKey(parseKey('Bb major'))).toBe('Bb');
  });

  it('detects keys from progressions', () => {
    expect(formatKey(detectKey(['G', 'D', 'Em', 'C', 'G', 'D', 'C', 'G']))).toBe('G');
    expect(formatKey(detectKey(['Am', 'E7', 'G', 'D', 'F', 'C', 'Dm', 'E7', 'Am']))).toBe('Am');
  });
});

describe('capo suggestions', () => {
  it('transpose -2 in standard tuning -> capo 2', () => {
    const s = suggestCapo({ capo: 0, tuningOffset: 0 }, { transpose: -2, tuningOffset: 0, capo: 0 });
    expect(s.capo).toBe(2);
    expect(s.octaveUp).toBe(false);
  });

  it('song with capo 2, user transposes -2 -> capo 4', () => {
    expect(suggestCapo({ capo: 2, tuningOffset: 0 }, { transpose: -2, tuningOffset: 0, capo: 0 }).capo).toBe(4);
  });

  it('song in Eb tuning played in standard -> capo 11 or tune down 1', () => {
    const s = suggestCapo({ capo: 0, tuningOffset: -1 }, { transpose: 0, tuningOffset: 0, capo: 0 });
    expect(s.capo).toBe(11);
    expect(s.tuneInstead).toBe(-1);
  });

  it('song in Eb tuning, user transposes -1 in standard -> no capo', () => {
    expect(suggestCapo({ capo: 0, tuningOffset: -1 }, { transpose: -1, tuningOffset: 0, capo: 0 }).capo).toBe(0);
  });

  it('capo helper rates open shapes as easiest', () => {
    // Original key Bm (shapes Am with capo 2). Capo 2 should give the Am shapes back.
    const opts = capoOptions({
      writtenChords: ['Am', 'E7', 'G', 'D', 'F', 'C', 'Dm'],
      writtenKey: parseKey('Am'),
      songCapo: 2,
      songTuningOffset: 0,
      userTuningOffset: 0,
      instrument: 'guitar',
    });
    const capo2 = opts.find((o) => o.capo === 2)!;
    expect(capo2.transpose).toBe(0);
    expect(capo2.shapesKey).toBe('Am');
    const capo0 = opts.find((o) => o.capo === 0)!;
    expect(capo0.chords[0]).toBe('Bm');
    expect(capo2.ease).toBeGreaterThan(capo0.ease);
  });
});

describe('tunings', () => {
  it('matches source tuning strings', () => {
    expect(matchTuning('E A D G B E').id).toBe('guitar-standard');
    expect(matchTuning('Eb Ab Db Gb Bb Eb').id).toBe('guitar-half-down');
    expect(matchTuning('D A D G B E').id).toBe('guitar-drop-d');
    expect(matchTuning('C# F# B E G# C#').offset).toBe(-3);
  });
  it('Eb tuning names chords as standard shapes', () => {
    expect(nominalNotes(getTuning('guitar-half-down'))).toEqual(STD);
  });
});

describe('voicings', () => {
  const first = (c: string, t = STD) => voicingKey(generateVoicings(c, t)[0]);
  it('finds standard open chords first', () => {
    expect(first('C')).toBe('x-3-2-0-1-0');
    expect(first('G')).toBe('3-2-0-0-0-3');
    expect(first('Am')).toBe('x-0-2-2-1-0');
    expect(first('E')).toBe('0-2-2-1-0-0');
    expect(first('D')).toBe('x-x-0-2-3-2');
  });
  it('finds barre chords with a barre', () => {
    const f = generateVoicings('F', STD)[0];
    expect(voicingKey(f)).toBe('1-3-3-2-1-1');
    expect(f.barres[0]).toMatchObject({ fret: 1, fromString: 0, toString: 5 });
    const bm = generateVoicings('Bm', STD)[0];
    expect(voicingKey(bm)).toBe('x-2-4-4-3-2');
  });
  it('handles slash chords', () => {
    expect(first('D/F#')).toMatch(/^2-/);
  });
  it('works for ukulele (re-entrant)', () => {
    const uke = getTuning('ukulele-standard').notes;
    expect(first('C', uke)).toBe('0-0-0-3');
    expect(first('Am', uke)).toBe('2-0-0-0');
    expect(first('G', uke)).toBe('0-2-3-2');
  });
  it('works for drop D', () => {
    expect(first('D', getTuning('guitar-drop-d').notes)).toBe('0-0-0-2-3-2');
  });
  it('piano voicing stacks upwards', () => {
    const p = pianoVoicing('Cadd9')!;
    expect(p.right).toEqual([60, 64, 67, 74]);
  });
});

describe('sheet parsing', () => {
  const content = `[tab]Em7     0-2-2-0-3-3
G       3-x-0-0-3-3[/tab]

[Intro]
[ch]Em7[/ch]   [ch]G[/ch]   [ch]Dsus4[/ch]   [ch]A7sus4[/ch]   x4

[Verse 1]
[tab][ch]Em7[/ch]      [ch]G[/ch]
Today is gonna be the day[/tab]
e|-----0---|`;

  const sheet = parseSheet(content);

  it('extracts sections, definitions and chord/lyric pairs', () => {
    expect(sheet.sections.map((s) => s.name)).toEqual(['Intro', 'Verse 1']);
    expect(sheet.definitions.Em7).toEqual([0, 2, 2, 0, 3, 3]);
    expect(sheet.definitions.G).toEqual([3, null, 0, 0, 3, 3]);
    const pair = sheet.lines.find((l) => l.type === 'chords' && l.lyric);
    expect(pair).toMatchObject({ lyric: 'Today is gonna be the day' });
    expect(sheet.lines[sheet.lines.length - 1].type).toBe('tab');
  });

  it('builds unique chords and playing sequence with repeats', () => {
    expect(uniqueChords(sheet)).toEqual(['Em7', 'G', 'Dsus4', 'A7sus4']);
    const seq = chordSequence(sheet);
    expect(seq.length).toBe(4 * 4 + 2);
    expect(seq[seq.length - 1]).toMatchObject({ chord: 'G', section: 1 });
  });

  it('chunks chord/lyric lines for wrapping', () => {
    const pair = sheet.lines.find((l) => l.type === 'chords' && l.lyric) as Extract<
      (typeof sheet.lines)[number],
      { type: 'chords' }
    >;
    expect(chunkLine(pair.tokens, pair.lyric!)).toEqual([
      { chord: 'Em7', text: 'Today is ' },
      { chord: 'G', text: 'gonna be the day' },
    ]);
  });

  it('keeps columns when transposed chord names get longer', () => {
    const tokens = renderChordTokens(
      [
        { type: 'chord', chord: 'G' },
        { type: 'text', text: '    ' },
        { type: 'chord', chord: 'C' },
      ],
      (c) => (c === 'G' ? 'A#m' : c),
    );
    expect(tokens).toEqual([
      { type: 'chord', chord: 'A#m' },
      { type: 'text', text: '  ' },
      { type: 'chord', chord: 'C' },
    ]);
  });
});

describe('strumming', () => {
  it('decodes UG codes', () => {
    expect(decodeUgStroke(1)).toEqual({ kind: 'down', accent: undefined, muted: undefined });
    expect(decodeUgStroke(101).kind).toBe('up');
    expect(decodeUgStroke(202).kind).toBe('rest');
    expect(decodeUgStroke(3)).toMatchObject({ kind: 'down', muted: true });
  });
});
