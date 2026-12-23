import { formatBars, tapsToBeats, type TimedChord } from '@asg/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SongModel } from '../model/songModel';

interface Props {
  model: SongModel;
  /** Index into sheet.sections to start from, or -1 for the beginning. */
  startSection: number;
  onCurrent: (chord: TimedChord | null) => void;
  onFinish: (beats: Record<string, number>) => void;
  onCancel: () => void;
}

/**
 * Tap-along mode: play the recording and tap at every chord change.
 * Tap i marks the start of chord i; each chord's length = time until the next tap.
 */
export function TapAlong({ model, startSection, onCurrent, onFinish, onCancel }: Props) {
  const items = useMemo(() => {
    const tl = model.timeline;
    const start = startSection < 0 ? 0 : Math.max(0, tl.findIndex((t) => t.section >= startSection));
    return tl.slice(start);
  }, [model.timeline, startSection]);
  const [taps, setTaps] = useState<number[]>([]);
  const [flash, setFlash] = useState(false);
  const bpb = model.beatsPerBar;

  const current = taps.length > 0 ? items[taps.length - 1] ?? null : null;
  const next = items[taps.length] ?? null;
  const done = taps.length > items.length;
  const measured = useMemo(
    () => tapsToBeats(items.map((i) => i.id), taps, model.bpm, bpb),
    [items, taps, model.bpm, bpb],
  );
  const measuredCount = Math.max(0, Math.min(taps.length - 1, items.length));
  const lastMeasured = measuredCount > 0 ? items[measuredCount - 1] : null;
  const lastRaw = measuredCount > 0 ? ((taps[measuredCount] - taps[measuredCount - 1]) * model.bpm) / 60 : 0;

  useEffect(() => onCurrent(current ?? (taps.length === 0 ? items[0] ?? null : null)), [current, taps.length, items, onCurrent]);

  const tap = useCallback(() => {
    if (taps.length > items.length) return;
    setTaps((t) => [...t, performance.now() / 1000]);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 120);
  }, [taps.length, items.length]);
  const undo = useCallback(() => setTaps((t) => t.slice(0, -1)), []);
  const finish = useCallback(() => {
    if (measuredCount > 0) onFinish(measured);
  }, [measured, measuredCount, onFinish]);

  // Keyboard: Space = tap, Backspace = undo, Enter = finish, Esc = cancel.
  const keys = useRef({ tap, undo, finish, onCancel });
  keys.current = { tap, undo, finish, onCancel };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = keys.current;
      if (e.code === 'Space') k.tap();
      else if (e.code === 'Backspace') k.undo();
      else if (e.code === 'Enter') k.finish();
      else if (e.code === 'Escape') k.onCancel();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="tapalong" role="dialog" aria-label="Tap along">
      <div className="tap-info">
        {taps.length === 0 ? (
          <>
            <strong>Start the song, then tap on the first chord:</strong>{' '}
            <span className="tap-chord">{next ? model.display(next.chord) : '—'}</span>
          </>
        ) : done ? (
          <strong>End of the song reached. Press Finish to save.</strong>
        ) : (
          <>
            <span className="muted small">Now</span> <span className="tap-chord">{current ? model.display(current.chord) : ''}</span>
            <span className="muted small"> next</span> <span className="tap-next">{next ? model.display(next.chord) : 'end'}</span>
          </>
        )}
        <div className="muted small">
          {lastMeasured ? (
            <>
              Last: {model.display(lastMeasured.chord)} = {formatBars(measured[lastMeasured.id] ?? 0, bpb)} bar(s)
              {' '}({(lastRaw / bpb).toFixed(2)} measured) ·{' '}
            </>
          ) : null}
          {measuredCount}/{items.length} chords · at {model.bpm} bpm (if lengths come out double or half, fix the tempo and tap again)
        </div>
      </div>
      <div className="tap-actions">
        <button className={`tap-btn${flash ? ' flash' : ''}`} onClick={tap} disabled={done}>
          TAP <span className="small">(Space)</span>
        </button>
        <button className="btn small" onClick={undo} disabled={taps.length === 0}>Undo</button>
        <button className="btn primary small" onClick={finish} disabled={measuredCount === 0}>
          Finish ({measuredCount})
        </button>
        <button className="btn small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
