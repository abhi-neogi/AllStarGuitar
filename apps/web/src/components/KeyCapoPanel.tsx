import { formatKey, normalizeShift, type Song, type SongPrefs } from '@asg/core';
import { useState } from 'react';
import type { SongModel } from '../model/songModel';

interface Props {
  song: Song;
  model: SongModel;
  prefs: SongPrefs;
  update: (patch: Partial<SongPrefs>) => void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function KeyCapoPanel({ song, model, prefs, update }: Props) {
  const [showHelper, setShowHelper] = useState(false);
  const isPiano = prefs.instrument === 'piano';
  const suggestion = model.capoSuggestion;
  const inOriginal =
    model.soundingKey && model.originalKey && model.soundingKey.root === model.originalKey.root;
  // Moving the capo keeps the key you sound in: the shapes shift the other way by the same amount.
  // Only the Transpose buttons change the key.
  const changeCapo = (capo: number) =>
    update({ capo, transpose: normalizeShift(prefs.transpose - (capo - prefs.capo)) });
  const bestEase = model.capoTable ? Math.max(...model.capoTable.map((o) => o.ease)) : 0;

  return (
    <section className="panel key-panel" aria-labelledby="key-h">
      <div className="panel-head">
        <h2 id="key-h">Transpose &amp; capo</h2>
        {(prefs.transpose !== 0 || prefs.capo !== song.capo) && (
          <button className="link" onClick={() => update({ transpose: 0, capo: song.capo })}>Reset</button>
        )}
      </div>

      <div className="stepper-row">
        <div className="stepper">
          <span className="label">Transpose</span>
          <button onClick={() => update({ transpose: Math.max(-11, prefs.transpose - 1) })} aria-label="Transpose down">−</button>
          <span className="value">{signed(prefs.transpose)}</span>
          <button onClick={() => update({ transpose: Math.min(11, prefs.transpose + 1) })} aria-label="Transpose up">+</button>
        </div>
        {!isPiano && (
          <div className="stepper">
            <span className="label">Capo</span>
            <select value={prefs.capo} onChange={(e) => changeCapo(Number(e.target.value))} aria-label="Capo fret">
              {Array.from({ length: 13 }, (_, i) => (
                <option key={i} value={i}>{i === 0 ? 'None' : `Fret ${i}`}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      <dl className="key-facts">
        <dt>Original key</dt>
        <dd>
          {formatKey(model.originalKey)}
          {song.keySource === 'detected' && <span className="muted"> (detected)</span>}
        </dd>
        {!isPiano && (
          <>
            <dt>Shapes you play</dt>
            <dd>{formatKey(model.displayKey)}</dd>
          </>
        )}
        <dt>You'll sound in</dt>
        <dd className={inOriginal ? 'ok' : 'warn'}>
          {formatKey(model.soundingKey)} {inOriginal ? '✓ original key' : ''}
        </dd>
      </dl>

      {suggestion && !suggestion.matchesCurrent && (
        <div className="suggestion">
          <p>{suggestion.message}</p>
          <button className="btn small" onClick={() => update({ capo: suggestion.capo })}>
            Use {suggestion.capo === 0 ? 'no capo' : `capo ${suggestion.capo}`}
          </button>
        </div>
      )}
      {suggestion && suggestion.matchesCurrent && prefs.capo > 0 && (
        <p className="hint ok">Capo {prefs.capo} keeps you in the original key.</p>
      )}

      {model.capoTable && (
        <>
          <button className="link" onClick={() => setShowHelper((v) => !v)} aria-expanded={showHelper}>
            {showHelper ? 'Hide' : 'Show'} capo helper (easiest shapes in the original key)
          </button>
          {showHelper && (
            <table className="capo-table">
              <thead>
                <tr>
                  <th>Capo</th>
                  <th>Shapes</th>
                  <th>Ease</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {model.capoTable.map((o) => {
                  const current = o.capo === prefs.capo && o.transpose === prefs.transpose;
                  return (
                    <tr key={o.capo} className={current ? 'current' : ''}>
                      <td>{o.capo === 0 ? 'None' : o.capo}</td>
                      <td title={o.chords.join(' ')}>
                        <strong>{o.shapesKey}</strong> <span className="muted small">{o.chords.slice(0, 4).join(' ')}</span>
                      </td>
                      <td>
                        <span className="ease-bar" aria-label={`${Math.round(o.ease * 100)}% easy`}>
                          <span style={{ width: `${Math.round(o.ease * 100)}%` }} className={o.ease === bestEase ? 'best' : ''} />
                        </span>
                      </td>
                      <td>
                        {current ? (
                          <span className="muted small">current</span>
                        ) : (
                          <button className="btn tiny" onClick={() => update({ capo: o.capo, transpose: o.transpose })}>Use</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
