import { useEffect, useState } from 'react';
import type { SoundMode } from '../audio/strumPlayer';
import type { PlanRequest } from '../model/playback';
import type { SongModel } from '../model/songModel';
import { deviceStorage } from '../platform/storage';

export interface PlayFlags {
  countIn: boolean;
  metronome: boolean;
  loop: boolean;
  sound: SoundMode;
}

interface Props {
  model: SongModel;
  playing: boolean;
  status: string | null;
  showTiming: boolean;
  setShowTiming: (v: boolean) => void;
  editedCount: number;
  onResetTiming: () => void;
  onTapAlong: (startSection: number) => void;
  onPlay: (req: PlanRequest, flags: PlayFlags) => void;
  onStop: () => void;
}

interface Saved extends PlayFlags {
  bars: number;
  lengthKind: 'bars' | 'section' | 'song';
}

const DEFAULTS: Saved = { bars: 8, lengthKind: 'section', countIn: true, metronome: false, loop: false, sound: 'strum-bass' };

export function PlayBarsPanel(props: Props) {
  const { model, playing, status, showTiming, setShowTiming, editedCount, onResetTiming, onTapAlong, onPlay, onStop } = props;
  const [s, setS] = useState<Saved>(() => ({ ...DEFAULTS, ...deviceStorage.get<Partial<Saved>>('playbars', {}) }));
  const [startSection, setStartSection] = useState(-1);
  useEffect(() => deviceStorage.set('playbars', s), [s]);
  const set = (patch: Partial<Saved>) => setS((x) => ({ ...x, ...patch }));

  const length: PlanRequest['length'] =
    s.lengthKind === 'bars' ? { kind: 'bars', bars: s.bars } : { kind: s.lengthKind };
  const label = s.lengthKind === 'bars' ? `${s.bars} bar${s.bars === 1 ? '' : 's'}` : s.lengthKind === 'section' ? 'section' : 'song';

  return (
    <section className="panel playbars-panel" aria-labelledby="play-h">
      <div className="panel-head">
        <h2 id="play-h">Play along</h2>
      </div>
      <div className="form-grid">
        <label>
          Start at
          <select value={startSection} onChange={(e) => setStartSection(Number(e.target.value))}>
            <option value={-1}>Beginning</option>
            {model.sheet.sections.map((sec, i) => (
              <option key={i} value={i}>{sec.name}</option>
            ))}
          </select>
        </label>
        <label>
          Length
          <select value={s.lengthKind} onChange={(e) => set({ lengthKind: e.target.value as Saved['lengthKind'] })}>
            <option value="section">That section</option>
            <option value="song">To the end</option>
            <option value="bars">Number of bars</option>
          </select>
        </label>
        {s.lengthKind === 'bars' ? (
          <label>
            Bars
            <input
              type="number"
              min={1}
              max={128}
              value={s.bars}
              onChange={(e) => set({ bars: Math.max(1, Math.min(128, Number(e.target.value) || 1)) })}
            />
          </label>
        ) : (
          <span />
        )}
        <label className="span-3">
          Sound
          <select value={s.sound} onChange={(e) => set({ sound: e.target.value as SoundMode })}>
            <option value="strum-bass">Strum + root note</option>
            <option value="strum">Strum only</option>
            <option value="root">Root notes only</option>
          </select>
        </label>
      </div>
      <div className="checks">
        <label className="check">
          <input type="checkbox" checked={s.countIn} onChange={(e) => set({ countIn: e.target.checked })} /> Count-in
        </label>
        <label className="check">
          <input type="checkbox" checked={s.metronome} onChange={(e) => set({ metronome: e.target.checked })} /> Metronome
        </label>
        <label className="check">
          <input type="checkbox" checked={s.loop} onChange={(e) => set({ loop: e.target.checked })} /> Loop
        </label>
      </div>
      <div className="play-row">
        {playing ? (
          <button className="btn primary" onClick={onStop}>■ Stop</button>
        ) : (
          <button
            className="btn primary"
            onClick={() => onPlay({ startSection, length }, { countIn: s.countIn, metronome: s.metronome, loop: s.loop, sound: s.sound })}
            disabled={model.timeline.length === 0}
          >
            ▶ Play {label}
          </button>
        )}
        {status && <span className="play-status">{status}</span>}
      </div>

      <div className="timing-box">
        <label className="check">
          <input type="checkbox" checked={showTiming} onChange={(e) => setShowTiming(e.target.checked)} />
          Show bar counts in the sheet
        </label>
        <p className="hint">
          Chord sheets don't say how long each chord lasts, so bar counts are estimated from the layout.
          {showTiming ? ' Tap a count in the sheet to fix it; your changes are saved with the song.' : ''}
        </p>
        <button className="btn small" onClick={() => onTapAlong(startSection)} disabled={model.timeline.length === 0}>
          👆 Tap along to set bar counts
        </button>
        <p className="hint">
          Play the recording and tap at every chord change, starting from "{startSection < 0 ? 'Beginning' : model.sheet.sections[startSection]?.name}".
        </p>
        {editedCount > 0 && (
          <button className="link" onClick={onResetTiming}>
            Reset {editedCount} edited chord length{editedCount === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </section>
  );
}
