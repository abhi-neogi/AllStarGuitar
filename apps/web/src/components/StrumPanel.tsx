import { cycleStroke, emptyPattern, patternBars, type SongPrefs, type StrumPattern } from '@asg/core';
import { useRef, useState } from 'react';
import type { Song } from '@asg/core';
import type { SongModel } from '../model/songModel';
import { StrumPatternView } from './StrumPatternView';

interface Props {
  song: Song;
  model: SongModel;
  prefs: SongPrefs;
  update: (patch: Partial<SongPrefs>) => void;
  playing: boolean;
  activeBar: number | null;
  activeSlot: number | null;
  onPreview: () => void;
  onStop: () => void;
  onReview: () => void;
}

export function StrumPanel({ song, model, prefs, update, playing, activeBar, activeSlot, onPreview, onStop, onReview }: Props) {
  const [draft, setDraft] = useState<StrumPattern | null>(null);
  const taps = useRef<number[]>([]);
  const p = draft ?? model.pattern;
  const { source, custom, generic } = model.patterns;

  const startEdit = () => setDraft({ ...model.pattern, strokes: model.pattern.strokes.map((s) => ({ ...s })) });
  const saveDraft = () => {
    if (!draft) return;
    const isCustom = draft.id.startsWith('custom-');
    const saved: StrumPattern = isCustom
      ? draft
      : { ...draft, id: `custom-${Date.now()}`, name: `My ${draft.name}`.slice(0, 40), source: { id: 'custom', label: 'My pattern' } };
    const others = prefs.customPatterns.filter((c) => c.id !== saved.id);
    update({ customPatterns: [...others, saved], strumPatternId: saved.id });
    setDraft(null);
  };
  const deleteCustom = () => {
    update({
      customPatterns: prefs.customPatterns.filter((c) => c.id !== model.pattern.id),
      strumPatternId: song.strumPatterns[0]?.id ?? generic[0].id,
    });
  };
  const setSubdivision = (subdivision: 8 | 12 | 16, bars: number) => {
    if (!draft) return;
    setDraft({ ...draft, subdivision, strokes: Array.from({ length: bars }, () => emptyPattern(subdivision, draft.beatsPerBar)).flat() });
  };
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now].slice(-6);
    if (taps.current.length >= 3) {
      const gaps = taps.current.slice(1).map((t, i) => t - taps.current[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      update({ bpm: Math.round(60000 / avg) });
    }
  };
  const bpm = model.bpm;
  const sourceBpm = p.bpm ?? song.tempo.bpm;

  return (
    <section className="panel strum-panel" aria-labelledby="strum-h">
      <div className="panel-head">
        <h2 id="strum-h">Strumming pattern</h2>
        {draft ? (
          <span className="head-actions">
            <button className="link" onClick={() => setDraft(null)}>Cancel</button>
            <button className="link strong" onClick={saveDraft}>Save</button>
          </span>
        ) : (
          <span className="head-actions">
            {model.pattern.source.id === 'custom' && <button className="link" onClick={deleteCustom}>Delete</button>}
            <button className="link" onClick={onReview} title="Compare with other versions or remove wrong patterns">Wrong?</button>
            <button className="link" onClick={startEdit}>Edit</button>
          </span>
        )}
      </div>

      {!draft && (
        <select
          className="pattern-select"
          value={model.pattern.id}
          onChange={(e) => update({ strumPatternId: e.target.value })}
          aria-label="Choose strumming pattern"
        >
          {source.length > 0 && (
            <optgroup label="From chord sheets">
              {source.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.source.label}
                  {s.bpm ? ` · ${s.bpm} bpm` : ''}
                </option>
              ))}
            </optgroup>
          )}
          {custom.length > 0 && (
            <optgroup label="My patterns">
              {custom.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </optgroup>
          )}
          <optgroup label="Common patterns">
            {generic.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </optgroup>
        </select>
      )}
      {source.length === 0 && !draft && (
        <p className="hint">No strumming pattern was published for this song; showing common patterns.</p>
      )}

      <div className="pattern-title">
        <button
          className="play-round"
          onClick={playing ? onStop : onPreview}
          aria-label={playing ? 'Stop' : 'Play pattern'}
          disabled={!!draft}
        >
          {playing ? '■' : '▶'}
        </button>
        <span className="pattern-name">{draft ? 'Editing pattern' : p.name}</span>
        <span className="muted">{bpm} bpm</span>
      </div>

      {draft && (
        <div className="draft-tools">
          <label>
            Grid
            <select value={draft.subdivision} onChange={(e) => setSubdivision(Number(e.target.value) as 8 | 12 | 16, patternBars(draft))}>
              <option value={8}>Eighths (1 & 2 &)</option>
              <option value={16}>Sixteenths (1 e & a)</option>
              <option value={12}>Triplets (1 & a)</option>
            </select>
          </label>
          <label>
            Bars
            <select value={patternBars(draft)} onChange={(e) => setSubdivision(draft.subdivision, Number(e.target.value))}>
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
          <span className="hint">Click an arrow: down → up → muted → muted up → rest</span>
        </div>
      )}

      <StrumPatternView
        pattern={p}
        editing={!!draft}
        activeBar={draft ? null : activeBar}
        activeSlot={draft ? null : activeSlot}
        onSlotClick={(i) =>
          draft && setDraft({ ...draft, strokes: draft.strokes.map((s, k) => (k === i ? cycleStroke(s) : s)) })
        }
      />

      <div className="tempo">
        <div className="tempo-row">
          <span className="label">Tempo</span>
          <button onClick={() => update({ bpm: Math.max(30, bpm - 5) })} aria-label="Slower">−</button>
          <input
            type="range"
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => update({ bpm: Number(e.target.value) })}
            aria-label="Tempo in bpm"
          />
          <button onClick={() => update({ bpm: Math.min(240, bpm + 5) })} aria-label="Faster">+</button>
          <input
            className="bpm-input"
            type="number"
            min={30}
            max={240}
            value={bpm}
            onChange={(e) => update({ bpm: Math.max(30, Math.min(240, Number(e.target.value) || 90)) })}
          />
        </div>
        <div className="tempo-row small">
          <button className="chip-btn" onClick={tap}>Tap tempo</button>
          {sourceBpm && sourceBpm !== bpm && (
            <button className="chip-btn" onClick={() => update({ bpm: sourceBpm })}>Reset to {sourceBpm}</button>
          )}
          <button className="chip-btn" onClick={() => update({ bpm: Math.round(bpm / 2) })}>½×</button>
          <button className="chip-btn" onClick={() => update({ bpm: Math.min(240, bpm * 2) })}>2×</button>
        </div>
        {song.tempo.sources.length > 0 && (
          <ul className="tempo-sources">
            {song.tempo.sources.map((s, i) => (
              <li key={i}>
                {s.source.url ? <a href={s.source.url} target="_blank" rel="noreferrer">{s.source.label}</a> : s.source.label}:{' '}
                <strong>{s.bpm} bpm</strong>
                {s.note ? <span className="muted"> ({s.note})</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
