import { isChord } from './chord';
import type { Song, SongEdits } from './types';

/** The song as the user sees it: fetched data with their corrections applied. */
export function applySongEdits(song: Song, edits: SongEdits | undefined): Song {
  if (!edits || Object.keys(edits).length === 0) return song;
  const hidden = new Set(edits.hiddenPatternIds ?? []);
  const patterns = [...(edits.extraPatterns ?? []), ...song.strumPatterns.filter((p) => !hidden.has(p.id))];
  return {
    ...song,
    title: edits.title ?? song.title,
    artist: edits.artist ?? song.artist,
    // An artist typed by hand is a plain name: don't split it like a catalogue credit.
    artistSource: edits.artist !== undefined ? 'source' : song.artistSource,
    album: edits.album ?? song.album,
    content: edits.content ?? song.content,
    sourceVoicings: edits.sourceVoicings ?? (edits.content !== undefined ? {} : song.sourceVoicings),
    key: edits.key ?? song.key,
    keySource: edits.key !== undefined ? 'user' : song.keySource,
    capo: edits.capo ?? song.capo,
    tuning: edits.tuning ?? song.tuning,
    tempo:
      edits.bpm !== undefined
        ? { bpm: edits.bpm, sources: [{ source: { id: 'user', label: 'Set by you' }, bpm: edits.bpm }, ...song.tempo.sources] }
        : song.tempo,
    strumPatterns: patterns,
  };
}

/** Which parts of the song have user corrections. */
export function editedParts(edits: SongEdits | undefined): Set<string> {
  const s = new Set<string>();
  if (!edits) return s;
  if (edits.title !== undefined || edits.artist !== undefined || edits.album !== undefined || edits.groupArtist !== undefined) s.add('details');
  if (edits.content !== undefined) s.add('chords');
  if (edits.extraPatterns?.length || edits.hiddenPatternIds?.length) s.add('strumming');
  if (edits.key !== undefined) s.add('key');
  if (edits.bpm !== undefined) s.add('tempo');
  if (edits.capo !== undefined || edits.tuning !== undefined) s.add('tuning');
  return s;
}

/** Sheet markup -> plain "chords over lyrics" text for editing. Columns are preserved. */
export function contentToPlainText(content: string): string {
  return content
    .replace(/\r\n?/g, '\n')
    .replace(/\[\/?tab\]/g, '')
    .replace(/\[ch\](.*?)\[\/ch\]/g, '$1');
}

const FILLER = /^(?:\||\/|-+|x\d+|\d+x|×\d+|\(?x\d+\)?|n\.?c\.?|%|\.+|:?\|\|?:?)$/i;

/** Is this plain-text line a line of chords (every word a chord or a bar/repeat mark, at least one chord)? */
export function isChordLine(line: string): boolean {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  let chords = 0;
  for (const w of words) {
    const bare = w.replace(/^[(|]+|[)|,]+$/g, '');
    if (isChord(bare)) chords++;
    else if (!FILLER.test(w)) return false;
  }
  return chords > 0;
}

/** Plain "chords over lyrics" text -> sheet markup. Chord lines are detected automatically. */
export function plainTextToContent(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      if (/^\s*\[[^\]]+\]\s*$/.test(line) || !isChordLine(line)) return line;
      return line.replace(/[^\s|()]+/g, (w) => (isChord(w.replace(/,$/, '')) ? `[ch]${w}[/ch]` : w));
    })
    .join('\n');
}
