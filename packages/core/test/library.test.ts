import { describe, expect, it } from 'vitest';
import { makeLibraryFile, mergeLibrary, parseLibraryFile, type SavedSong, upsertSong } from '../src';

const song = (id: string, title: string, artist: string, content = 'C') =>
  ({ id, title, artist, sourceTitle: title, sourceArtist: artist, content, capo: 0, tuning: { name: 'Standard', value: 'E A D G B E' }, strumPatterns: [], tempo: { bpm: 90, sources: [] } }) as never;
const prefs = { chordBeats: { '1:0': 4 } } as never;
let n = 0;
const id = () => `e${++n}`;

describe('library rules', () => {
  it('keeps one entry per song and resets bar counts when the version changes', () => {
    const lib: SavedSong[] = [];
    upsertSong(lib, { song: song('ug:1', 'Wonderwall', 'Oasis'), prefs, query: null }, id);
    upsertSong(lib, { song: song('ug:1', 'Wonderwall', 'Oasis'), prefs, query: null }, id);
    expect(lib).toHaveLength(1);
    expect(lib[0].prefs.chordBeats).toEqual({ '1:0': 4 });
    upsertSong(lib, { song: song('ug:2', 'Wonderwall', 'Oasis'), prefs, query: null }, id);
    expect(lib).toHaveLength(1);
    expect(lib[0].song.id).toBe('ug:2');
    expect(lib[0].prefs.chordBeats).toEqual({});
  });

  it('merges libraries: newest wins, new songs added', () => {
    const a: SavedSong[] = [{ id: 'a1', song: song('ug:1', 'Wonderwall', 'Oasis', 'old'), prefs, query: null, savedAt: '2026-01-01', updatedAt: '2026-01-01' }];
    const b: SavedSong[] = [
      { id: 'b1', song: song('ug:9', 'Wonderwall', 'Oasis', 'new'), prefs, query: null, savedAt: '2026-01-01', updatedAt: '2026-02-01' },
      { id: 'b2', song: song('ug:5', 'Yellow', 'Coldplay'), prefs, query: null, savedAt: '2026-01-01', updatedAt: '2026-01-01' },
    ];
    expect(mergeLibrary(a, b)).toEqual({ added: 1, updated: 1, unchanged: 0 });
    expect(a.map((s) => [s.id, s.song.content])).toEqual([['a1', 'new'], ['b2', 'C']]);
    expect(mergeLibrary(a, b)).toEqual({ added: 0, updated: 0, unchanged: 2 });
  });

  it('round-trips the library file and rejects other files', () => {
    const f = makeLibraryFile([]);
    expect(parseLibraryFile(JSON.stringify(f)).songs).toEqual([]);
    expect(() => parseLibraryFile('{"hello":1}')).toThrow(/isn't an AllStarGuitar library/);
  });
});
