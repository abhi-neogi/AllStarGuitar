import { isChord } from './chord';
import { parseFretString } from './voicings';

/**
 * Chord-sheet model. Source markup (Ultimate Guitar style):
 *   [Verse 1]
 *   [tab][ch]Em7[/ch]      [ch]G[/ch]
 *   Today is gonna be the day[/tab]
 */

export type SheetToken = { type: 'text'; text: string } | { type: 'chord'; chord: string };

export type SheetLine =
  | { type: 'section'; name: string }
  /** A line of chords, optionally paired with the lyric line underneath it. */
  | { type: 'chords'; tokens: SheetToken[]; lyric: string | null; repeat: number }
  | { type: 'lyric'; text: string }
  /** Tab notation / chord definitions: shown verbatim in monospace. */
  | { type: 'tab'; text: string }
  | { type: 'blank' };

export interface Sheet {
  lines: SheetLine[];
  sections: { name: string; line: number }[];
  /** Chord shapes the author spelled out in the sheet, e.g. "Em7  0-2-2-0-3-3" (lowest string first). */
  definitions: Record<string, (number | null)[]>;
}

const SECTION_RE = /^\s*\[([^\]\[]{1,40})\]\s*$/;
const TAB_NOTATION_RE = /^\s*[a-gA-G]?[#b]?\s*[|:]?[-0-9hpbr\/\\~x|()]*-{3,}/;
const DEFINITION_RE = /^\s*([A-G][^\s]{0,12})\s{1,}([x\d](?:[-\s]?[x\d]{1,2}){3,7})\s*$/i;
const REPEAT_RE = /(?:^|\s)[x×]\s?(\d{1,2})\b|\b(\d{1,2})\s?[x×](?:\s|$)/i;

function tokenize(line: string): SheetToken[] {
  const tokens: SheetToken[] = [];
  const re = /\[ch\](.*?)\[\/ch\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) tokens.push({ type: 'text', text: line.slice(last, m.index) });
    tokens.push({ type: 'chord', chord: m[1].trim() });
    last = m.index + m[0].length;
  }
  if (last < line.length) tokens.push({ type: 'text', text: line.slice(last) });
  return tokens;
}

/** Text between chords that is just spacing, bar lines or "x4" style repeat marks. */
function isChordLineFiller(text: string): boolean {
  return /^[\s|/\-.:()x×\d*%]*$/i.test(text) || /^\s*(?:x\s?\d+|\d+\s?x|riff|n\.?c\.?)\s*$/i.test(text);
}

export function parseSheet(content: string): Sheet {
  const raw = content.replace(/\r\n?/g, '\n').split('\n');
  type Item = { text: string; tokens: SheetToken[]; hasChord: boolean; inTab: boolean };
  const items: Item[] = [];
  let inTab = false;
  for (const line of raw) {
    const startsTab = line.includes('[tab]');
    if (startsTab) inTab = true;
    const lineInTab = inTab;
    if (line.includes('[/tab]')) inTab = false;
    const clean = line.replace(/\[\/?tab\]/g, '');
    const tokens = tokenize(clean);
    items.push({ text: clean, tokens, hasChord: tokens.some((t) => t.type === 'chord'), inTab: lineInTab });
  }

  const lines: SheetLine[] = [];
  const sections: Sheet['sections'] = [];
  const definitions: Sheet['definitions'] = {};

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const plain = it.text.replace(/\[\/?ch\]/g, '');

    if (!it.hasChord) {
      if (plain.trim() === '') {
        if (lines.length && lines[lines.length - 1].type !== 'blank') lines.push({ type: 'blank' });
        continue;
      }
      const sec = SECTION_RE.exec(plain);
      if (sec) {
        sections.push({ name: sec[1].trim(), line: lines.length });
        lines.push({ type: 'section', name: sec[1].trim() });
        continue;
      }
      const def = DEFINITION_RE.exec(plain);
      if (def && isChord(def[1])) {
        const frets = parseFretString(def[2]);
        if (frets) definitions[def[1]] = frets;
        lines.push({ type: 'tab', text: plain });
        continue;
      }
      if (TAB_NOTATION_RE.test(plain)) {
        lines.push({ type: 'tab', text: plain });
        continue;
      }
      lines.push({ type: 'lyric', text: plain });
      continue;
    }

    const textParts = it.tokens.filter((t) => t.type === 'text').map((t) => (t as { text: string }).text);
    const chordOnly = textParts.every(isChordLineFiller);
    let lyric: string | null = null;
    if (chordOnly) {
      const next = items[i + 1];
      const nextPlain = next?.text ?? '';
      if (
        next &&
        !next.hasChord &&
        nextPlain.trim() !== '' &&
        !SECTION_RE.test(nextPlain) &&
        !TAB_NOTATION_RE.test(nextPlain)
      ) {
        lyric = nextPlain;
        i++;
      }
    }
    const repeatMatch = chordOnly ? REPEAT_RE.exec(textParts.join(' ')) : null;
    const repeat = repeatMatch ? Math.max(1, Math.min(16, Number(repeatMatch[1] ?? repeatMatch[2]))) : 1;
    lines.push({ type: 'chords', tokens: it.tokens, lyric, repeat });
  }
  while (lines.length && lines[lines.length - 1].type === 'blank') lines.pop();
  return { lines, sections, definitions };
}

/** Distinct chords in order of first appearance. */
export function uniqueChords(sheet: Sheet): string[] {
  const seen = new Set<string>();
  for (const l of sheet.lines) {
    if (l.type !== 'chords') continue;
    for (const t of l.tokens) if (t.type === 'chord' && isChord(t.chord)) seen.add(t.chord);
  }
  return [...seen];
}

export interface SequenceItem {
  chord: string;
  line: number;
  /** Index into sheet.sections, or -1 before the first section. */
  section: number;
}

/** Chords in playing order (honouring "x4" repeats on chord-only lines). */
export function chordSequence(sheet: Sheet): SequenceItem[] {
  const out: SequenceItem[] = [];
  let section = -1;
  sheet.lines.forEach((l, idx) => {
    if (l.type === 'section') section = sheet.sections.findIndex((s) => s.line === idx);
    if (l.type !== 'chords') return;
    const chords = l.tokens.filter((t): t is { type: 'chord'; chord: string } => t.type === 'chord' && isChord(t.chord));
    const times = l.lyric === null ? l.repeat : 1;
    for (let r = 0; r < times; r++) for (const c of chords) out.push({ chord: c.chord, line: idx, section });
  });
  return out;
}

export interface LyricChunk {
  chord: string | null;
  text: string;
}

/**
 * Splits a chord line + lyric into chunks (chord above the syllable it belongs to), so lines can wrap
 * nicely on narrow screens instead of scrolling sideways.
 */
export function chunkLine(tokens: SheetToken[], lyric: string): LyricChunk[] {
  const positions: { chord: string; col: number }[] = [];
  let col = 0;
  for (const t of tokens) {
    if (t.type === 'chord') {
      positions.push({ chord: t.chord, col });
      col += t.chord.length;
    } else col += t.text.length;
  }
  const chunks: LyricChunk[] = [];
  const first = positions[0]?.col ?? lyric.length;
  if (first > 0) chunks.push({ chord: null, text: lyric.slice(0, first) });
  positions.forEach((p, i) => {
    const end = positions[i + 1]?.col ?? Math.max(lyric.length, p.col);
    chunks.push({ chord: p.chord, text: lyric.slice(p.col, end) });
  });
  return chunks;
}

/**
 * Rebuilds a chord-only line after transposing, keeping chords at their columns.
 * Longer chord names eat into the following spaces (always leaving one).
 */
export function renderChordTokens(tokens: SheetToken[], map: (chord: string) => string): SheetToken[] {
  const out: SheetToken[] = [];
  let debt = 0;
  for (const t of tokens) {
    if (t.type === 'chord') {
      const c = map(t.chord);
      debt += c.length - t.chord.length;
      out.push({ type: 'chord', chord: c });
    } else {
      let text = t.text;
      if (debt > 0) {
        const spaces = /^ */.exec(text)![0].length;
        const eat = Math.min(debt, Math.max(0, spaces - 1));
        text = text.slice(eat);
        debt -= eat;
      } else if (debt < 0) {
        text = ' '.repeat(-debt) + text;
        debt = 0;
      }
      out.push({ type: 'text', text });
    }
  }
  return out;
}
