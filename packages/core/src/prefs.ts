import { GENERIC_PATTERNS } from './strum';
import { matchTuning } from './tuning';
import type { Song, SongPrefs } from './types';

/** Settings a song opens with the first time: its own tuning and capo, no transpose. */
export function defaultPrefs(song: Song): SongPrefs {
  const t = matchTuning(song.tuning.value);
  return {
    instrument: t.instrument,
    tuningId: t.id,
    transpose: 0,
    capo: song.capo,
    strumPatternId: song.strumPatterns[0]?.id ?? GENERIC_PATTERNS[0].id,
    customPatterns: [],
    bpm: song.tempo.bpm,
    scrollSpeed: 3,
    fontScale: 1,
    voicingChoice: {},
    leftHanded: false,
    chordBeats: {},
  };
}
