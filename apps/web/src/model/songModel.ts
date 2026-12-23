import {
  type Accidental,
  buildTimeline,
  type TimedChord,
  type CapoOption,
  capoOptions,
  type CapoSuggestion,
  chordSequence,
  DEFAULT_TUNING,
  detectKey,
  GENERIC_PATTERNS,
  generateVoicings,
  getTuning,
  keyAccidental,
  makeVoicing,
  matchTuning,
  mergeVoicings,
  type MusicalKey,
  nominalNotes,
  parseKey,
  parseSheet,
  type Sheet,
  type Song,
  type SongPrefs,
  type StrumPattern,
  suggestCapo,
  transposeChord,
  transposeKey,
  type Tuning,
  tuningsFor,
  uniqueChords,
  type Voicing,
} from '@asg/core';

const STANDARD_GUITAR = getTuning('guitar-standard').notes.join(',');

export { defaultPrefs } from '@asg/core';

export interface SongModel {
  sheet: Sheet;
  songTuning: Tuning;
  /** null on piano. */
  userTuning: Tuning | null;
  tuningOptions: Tuning[];
  /** Key of the chords as written in the source. */
  writtenKey: MusicalKey | null;
  /** Key of the original recording. */
  originalKey: MusicalKey | null;
  /** Semitones applied to the written chords for display. */
  displayShift: number;
  /** Key of the chord names/shapes on screen. */
  displayKey: MusicalKey | null;
  /** Key you will actually sound in with the current settings. */
  soundingKey: MusicalKey | null;
  accidental: Accidental;
  display: (writtenChord: string) => string;
  /** Distinct chords as displayed, in order of appearance. */
  chords: string[];
  capoSuggestion: CapoSuggestion | null;
  capoTable: CapoOption[] | null;
  voicingsFor: (displayedChord: string) => Voicing[];
  voicingKey: (displayedChord: string) => string;
  patterns: { source: StrumPattern[]; custom: StrumPattern[]; generic: StrumPattern[] };
  pattern: StrumPattern;
  bpm: number;
  beatsPerBar: number;
  /** Every chord in playing order with its length (estimated or user-set). */
  timeline: TimedChord[];
}

export function resolveTuning(id: string, songTuning: Tuning): Tuning {
  return id === songTuning.id ? songTuning : getTuning(id);
}

export function tuningOptionsFor(instrument: SongPrefs['instrument'], songTuning: Tuning): Tuning[] {
  if (instrument === 'piano') return [];
  const list = tuningsFor(instrument);
  return songTuning.instrument === instrument && !list.some((t) => t.id === songTuning.id) ? [songTuning, ...list] : list;
}

export function defaultTuningFor(instrument: SongPrefs['instrument'], songTuning: Tuning): string {
  if (instrument === 'piano') return songTuning.id;
  return songTuning.instrument === instrument ? songTuning.id : DEFAULT_TUNING[instrument];
}

export function buildSongModel(song: Song, prefs: SongPrefs): SongModel {
  const sheet = parseSheet(song.content);
  const songTuning = matchTuning(song.tuning.value);
  const isPiano = prefs.instrument === 'piano';
  const userTuning = isPiano ? null : resolveTuning(prefs.tuningId, songTuning);
  const writtenChords = uniqueChords(sheet);

  const originalKey = parseKey(song.key) ?? (() => {
    const k = detectKey(chordSequence(sheet).map((s) => s.chord));
    return k ? transposeKey(k, song.capo + songTuning.offset) : null;
  })();
  const writtenKey = originalKey ? transposeKey(originalKey, -(song.capo + songTuning.offset)) : null;

  // Piano has no capo: show the chords at concert pitch, then apply the user's transpose.
  const displayShift = isPiano ? song.capo + songTuning.offset + prefs.transpose : prefs.transpose;
  const displayKey = writtenKey ? transposeKey(writtenKey, displayShift) : null;
  const accidental: Accidental = displayKey ? keyAccidental(displayKey) : 'sharp';
  const soundingShift = isPiano ? displayShift : prefs.transpose + prefs.capo + (userTuning?.offset ?? 0);
  const soundingKey = writtenKey ? transposeKey(writtenKey, isPiano ? displayShift : soundingShift) : null;

  const displayCache = new Map<string, string>();
  const display = (c: string) => {
    let d = displayCache.get(c);
    if (d === undefined) {
      d = transposeChord(c, displayShift, accidental);
      displayCache.set(c, d);
    }
    return d;
  };
  const chords = [...new Set(writtenChords.map(display))];
  const writtenFor = new Map<string, string>();
  writtenChords.forEach((w) => {
    const d = display(w);
    if (!writtenFor.has(d)) writtenFor.set(d, w);
  });

  const capoSuggestion =
    userTuning === null
      ? null
      : suggestCapo(
          { capo: song.capo, tuningOffset: songTuning.offset },
          { transpose: prefs.transpose, tuningOffset: userTuning.offset, capo: prefs.capo },
        );
  const capoTable =
    userTuning === null
      ? null
      : capoOptions({
          writtenChords,
          writtenKey,
          songCapo: song.capo,
          songTuningOffset: songTuning.offset,
          userTuningOffset: userTuning.offset,
          instrument: userTuning.instrument,
        });

  const voicingCache = new Map<string, Voicing[]>();
  const voicingsFor = (d: string): Voicing[] => {
    if (!userTuning) return [];
    const hit = voicingCache.get(d);
    if (hit) return hit;
    const nominal = nominalNotes(userTuning);
    const generated = generateVoicings(d, nominal);
    let preferred: Voicing[] = [];
    // Shapes the author wrote (or the source suggested) apply only to the untransposed chord in standard-shape tuning.
    const written = writtenFor.get(d);
    if (written && displayShift === 0 && userTuning.instrument === 'guitar' && nominal.join(',') === STANDARD_GUITAR) {
      const def = sheet.definitions[written];
      const fromSheet = def ? makeVoicing(def, 'sheet') : null;
      preferred = [...(fromSheet ? [fromSheet] : []), ...(song.sourceVoicings[written] ?? []).slice(0, 1)];
    }
    const list = mergeVoicings(preferred, generated);
    voicingCache.set(d, list);
    return list;
  };
  const voicingKey = (d: string) => `${prefs.instrument}|${userTuning?.id ?? 'piano'}|${d}`;

  const generic = GENERIC_PATTERNS;
  const all = [...song.strumPatterns, ...prefs.customPatterns, ...generic];
  const pattern = all.find((p) => p.id === prefs.strumPatternId) ?? all[0];
  const bpm = prefs.bpm ?? pattern.bpm ?? song.tempo.bpm ?? 90;
  const beatsPerBar = pattern.beatsPerBar;
  const timeline = buildTimeline(sheet, beatsPerBar, prefs.chordBeats ?? {});

  return {
    sheet,
    songTuning,
    userTuning,
    tuningOptions: tuningOptionsFor(prefs.instrument, songTuning),
    writtenKey,
    originalKey,
    displayShift,
    displayKey,
    soundingKey,
    accidental,
    display,
    chords,
    capoSuggestion,
    capoTable,
    voicingsFor,
    voicingKey,
    patterns: { source: song.strumPatterns, custom: prefs.customPatterns, generic },
    pattern,
    bpm,
    beatsPerBar,
    timeline,
  };
}
