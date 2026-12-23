import type { InstrumentId, SongPrefs } from '@asg/core';
import { defaultTuningFor, type SongModel } from '../model/songModel';
import { ChordDiagram } from './ChordDiagram';
import { PianoChord } from './PianoChord';

interface Props {
  model: SongModel;
  prefs: SongPrefs;
  update: (patch: Partial<SongPrefs>) => void;
  activeChord: string | null;
  focusChord: string | null;
}

const INSTRUMENTS: { id: InstrumentId; label: string }[] = [
  { id: 'guitar', label: 'Guitar' },
  { id: 'ukulele', label: 'Ukulele' },
  { id: 'piano', label: 'Piano' },
];

export function ChordsPanel({ model, prefs, update, activeChord, focusChord }: Props) {
  const setInstrument = (instrument: InstrumentId) => {
    if (instrument === prefs.instrument) return;
    update({ instrument, tuningId: defaultTuningFor(instrument, model.songTuning) });
  };
  const strings = model.userTuning?.notes.length ?? 6;

  return (
    <section className="panel chords-panel" aria-labelledby="chords-h">
      <div className="panel-head">
        <h2 id="chords-h">Chords</h2>
      </div>
      <div className="tabs" role="tablist">
        {INSTRUMENTS.map((i) => (
          <button
            key={i.id}
            role="tab"
            aria-selected={prefs.instrument === i.id}
            className={prefs.instrument === i.id ? 'tab active' : 'tab'}
            onClick={() => setInstrument(i.id)}
          >
            {i.label}
          </button>
        ))}
      </div>

      {model.userTuning && (
        <div className="panel-settings">
          <label>
            Tuning
            <select value={model.userTuning.id} onChange={(e) => update({ tuningId: e.target.value })}>
              {model.tuningOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.id === model.songTuning.id ? ' (song)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={prefs.leftHanded} onChange={(e) => update({ leftHanded: e.target.checked })} />
            Left-handed
          </label>
        </div>
      )}
      {prefs.instrument === 'piano' && <p className="hint">Piano chords are shown at the song's real pitch (no capo).</p>}

      <div className={`chord-grid${prefs.instrument === 'piano' ? ' piano-grid' : ''}`}>
        {model.chords.map((c) => {
          const highlight = c === activeChord ? ' playing' : c === focusChord ? ' focused' : '';
          if (prefs.instrument === 'piano') {
            return (
              <div key={c} className={`chord-cell${highlight}`} data-chord={c}>
                <PianoChord name={c} />
              </div>
            );
          }
          const list = model.voicingsFor(c);
          const key = model.voicingKey(c);
          const idx = Math.min(prefs.voicingChoice[key] ?? 0, Math.max(0, list.length - 1));
          const cycle = (d: number) =>
            update({ voicingChoice: { ...prefs.voicingChoice, [key]: (idx + d + list.length) % list.length } });
          return (
            <div key={c} className={`chord-cell${highlight}`} data-chord={c}>
              <ChordDiagram name={c} voicing={list[idx]} strings={strings} leftHanded={prefs.leftHanded} />
              {list.length > 1 && (
                <div className="voicing-nav">
                  <button onClick={() => cycle(-1)} aria-label={`Previous ${c} shape`}>‹</button>
                  <span>
                    {idx + 1}/{list.length}
                  </span>
                  <button onClick={() => cycle(1)} aria-label={`Next ${c} shape`}>›</button>
                </div>
              )}
              {list[idx] && list[idx].source !== 'generated' && <span className="voicing-src">from sheet</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
