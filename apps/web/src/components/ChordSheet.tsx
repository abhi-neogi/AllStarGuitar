import { barChoices, chordId, chunkLine, formatBars, type LyricChunk, renderChordTokens, type TimedChord } from '@asg/core';
import { memo, useEffect, useMemo, useRef } from 'react';
import type { SongModel } from '../model/songModel';

interface Props {
  model: SongModel;
  fontScale: number;
  activeLine: number | null;
  /** TimedChord id currently playing. */
  activeId: string | null;
  showTiming: boolean;
  onChordClick: (chord: string) => void;
  /** null = back to the estimate. */
  onSetBeats: (id: string, beats: number | null) => void;
}

/** Splits each chunk into words so long lyric lines wrap on phones; the chord stays on its first word. */
function wordChunks(chunks: LyricChunk[]): LyricChunk[] {
  return chunks.flatMap((c) => {
    const words = c.text.match(/\S*\s*/g)?.filter(Boolean) ?? [];
    if (words.length <= 1) return [c];
    return words.map((w, i) => ({ chord: i === 0 ? c.chord : null, text: w }));
  });
}

function ChordSheetInner({ model, fontScale, activeLine, activeId, showTiming, onChordClick, onSetBeats }: Props) {
  const activeRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeLine]);

  const timing = useMemo(() => {
    const m = new Map<string, TimedChord>();
    for (const t of model.timeline) if (!m.has(t.id)) m.set(t.id, t);
    return m;
  }, [model.timeline]);
  const choices = useMemo(() => barChoices(model.beatsPerBar), [model.beatsPerBar]);

  const chord = (shown: string, id: string, key: string | number) => {
    const t = timing.get(id);
    return (
      <span key={key} className="ch-wrap">
        <button
          className={`ch${id === activeId ? ' playing' : ''}`}
          onClick={() => onChordClick(shown)}
          title={`Show ${shown} diagram`}
        >
          {shown}
        </button>
        {showTiming && t && (
          <select
            className={`bars-badge${t.estimated ? '' : ' edited'}`}
            value={t.beats}
            onChange={(e) => onSetBeats(id, e.target.value === 'auto' ? null : Number(e.target.value))}
            aria-label={`${shown} length in bars`}
            title={t.estimated ? 'Estimated bars - tap to change' : 'Bars (edited)'}
          >
            {!choices.includes(t.beats) && <option value={t.beats}>{formatBars(t.beats, model.beatsPerBar)}</option>}
            {choices.map((b) => (
              <option key={b} value={b}>
                {formatBars(b, model.beatsPerBar)} bar{b === model.beatsPerBar ? '' : 's'}
              </option>
            ))}
            {!t.estimated && <option value="auto">Auto (estimate)</option>}
          </select>
        )}
      </span>
    );
  };

  return (
    <article className={`sheet${showTiming ? ' timing' : ''}`} style={{ fontSize: `${fontScale}rem` }} aria-label="Chord sheet">
      {model.sheet.lines.map((line, i) => {
        const isActive = i === activeLine;
        const ref = isActive ? activeRef : undefined;
        const cls = isActive ? ' active' : '';
        switch (line.type) {
          case 'section':
            return (
              <h3 key={i} className="sheet-section">
                {line.name}
              </h3>
            );
          case 'blank':
            return <div key={i} className="sheet-blank" />;
          case 'tab':
            return (
              <pre key={i} className="sheet-tab">
                {line.text}
              </pre>
            );
          case 'lyric':
            return (
              <div key={i} className="sheet-lyric">
                {line.text}
              </div>
            );
          case 'chords': {
            let n = 0; // chord index within the line (matches TimedChord ids)
            if (line.lyric !== null) {
              return (
                <div key={i} ref={ref} className={`sheet-pair${cls}`}>
                  {wordChunks(chunkLine(line.tokens, line.lyric)).map((c, k) => (
                    <span className="chunk" key={k}>
                      <span className="chunk-chord">{c.chord ? chord(model.display(c.chord), chordId(i, n++), 'c') : ' '}</span>
                      <span className="chunk-text">{c.text || ' '}</span>
                    </span>
                  ))}
                </div>
              );
            }
            return (
              <div key={i} ref={ref} className={`sheet-chords${cls}`}>
                {renderChordTokens(line.tokens, model.display).map((t, k) =>
                  t.type === 'chord' ? chord(t.chord, chordId(i, n++), k) : <span key={k}>{t.text}</span>,
                )}
              </div>
            );
          }
        }
      })}
    </article>
  );
}

export const ChordSheet = memo(ChordSheetInner);
