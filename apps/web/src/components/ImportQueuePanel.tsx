import type { ImportQueueState } from '@asg/core';
import { useEffect, useState } from 'react';
import { api } from '../api/client';

const BATCH_SIZES = [1, 3, 5, 10, 15, 20, 25, 30, 40, 50];
const WAITS = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const minutes = (n: number) => (n < 60 ? `${n} min` : n % 60 === 0 ? `${n / 60} h` : `${Math.floor(n / 60)} h ${n % 60} min`);

/** A dropdown of common values plus "Custom…" for any number up to `max`. */
function NumberChoice(props: {
  label: string;
  value: number;
  options: number[];
  max: number;
  format: (n: number) => string;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  const { label, value, options, max, format, disabled, onChange } = props;
  const [custom, setCustom] = useState(!options.includes(value));
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (n >= 1 && n <= max && n !== value) onChange(n);
    else setText(String(value));
  };
  return (
    <label>
      {label}{' '}
      {custom ? (
        <span className="custom-number">
          <input
            type="number"
            min={1}
            max={max}
            value={text}
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
            aria-label={label}
          />
          <button type="button" className="link" onClick={() => setCustom(false)}>list</button>
        </span>
      ) : (
        <select
          value={options.includes(value) ? value : 'custom'}
          disabled={disabled}
          onChange={(e) => (e.target.value === 'custom' ? setCustom(true) : onChange(Number(e.target.value)))}
        >
          {!options.includes(value) && <option value="custom">{format(value)}</option>}
          {options.map((n) => (
            <option key={n} value={n}>{format(n)}</option>
          ))}
          <option value="custom">Custom…</option>
        </select>
      )}
    </label>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function untilText(iso: string | null): string {
  if (!iso) return '';
  const mins = Math.round((Date.parse(iso) - Date.now()) / 60000);
  if (mins <= 0) return 'any moment';
  return `${clock(iso)} (in ${mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`})`;
}

/** Live view of the server's background import queue, with pause / speed controls. */
export function ImportQueuePanel({ state, setState }: { state: ImportQueueState; setState: (s: ImportQueueState) => void }) {
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30000); // refresh the "in N min" text
    return () => window.clearInterval(t);
  }, []);

  const act = async (fn: () => Promise<ImportQueueState>) => {
    setBusy(true);
    try {
      setState(await fn());
    } finally {
      setBusy(false);
    }
  };

  const count = (s: string) => state.jobs.filter((j) => j.state === s).length;
  const queued = count('queued');
  const working = state.jobs.find((j) => j.state === 'working');
  const done = count('done');
  const failed = count('failed');
  const total = state.jobs.length;
  const batchesLeft = Math.ceil(queued / state.batchSize);
  const etaMinutes = Math.max(0, batchesLeft - 1) * state.intervalMinutes;

  if (total === 0) return null;
  return (
    <section className="panel queue-panel">
      <div className="panel-head">
        <h2>Import queue</h2>
        <span className="head-actions">
          {state.paused ? (
            <button className="btn small primary" disabled={busy || queued === 0} onClick={() => act(() => api.imports.update({ paused: false }))}>
              Resume
            </button>
          ) : state.running ? (
            <>
              {state.pauseAfterBatch ? (
                <button className="btn small" disabled={busy} onClick={() => act(() => api.imports.update({ pauseAfterBatch: false }))}>
                  Keep going
                </button>
              ) : (
                <button className="btn small" disabled={busy} onClick={() => act(() => api.imports.update({ pauseAfterBatch: true }))}>
                  Pause after this batch
                </button>
              )}
              <button className="btn small" disabled={busy} onClick={() => act(() => api.imports.update({ paused: true }))} title="Stops after the song being imported">
                Pause now
              </button>
            </>
          ) : (
            <button className="btn small" disabled={busy || queued === 0} onClick={() => act(() => api.imports.update({ paused: true }))}>Pause</button>
          )}
        </span>
      </div>

      <div className="queue-progress" aria-label={`${done} of ${total} imported`}>
        <span className="bar done" style={{ width: `${(done / total) * 100}%` }} />
        <span className="bar failed" style={{ width: `${(failed / total) * 100}%` }} />
      </div>
      <p className="queue-summary">
        <strong>{done}</strong> of {total} imported · {queued} waiting{failed ? ` · ${failed} failed` : ''}
      </p>

      {state.note && <p className="suggestion">{state.note}</p>}
      <p className="small">
        {working ? (
          <>
            Importing <strong>{working.title}</strong> now…
            {state.pauseAfterBatch && <span className="warn"> Will pause when this batch finishes.</span>}
          </>
        ) : state.paused ? (
          'Paused. Nothing will be fetched until you resume.'
        ) : queued > 0 ? (
          <>
            Next batch of {Math.min(state.batchSize, queued)} at <strong>{untilText(state.nextRunAt)}</strong>
            {batchesLeft > 1 && <span className="muted"> · all done in about {Math.round(etaMinutes / 6) / 10} h</span>}
            {' '}
            <button className="link strong" disabled={busy} onClick={() => act(api.imports.runNow)}>Start now</button>
          </>
        ) : (
          'All done.'
        )}
      </p>
      <p className="hint">Keep AllStarGuitar's server running and the queue carries on by itself, even with this page closed. If the server stops, it picks up where it left off next time.</p>

      <div className="row small">
        <NumberChoice
          label="Songs per batch"
          value={state.batchSize}
          options={BATCH_SIZES}
          max={100}
          format={(n) => String(n)}
          disabled={busy}
          onChange={(n) => act(() => api.imports.update({ batchSize: n }))}
        />
        <NumberChoice
          label="Wait between batches"
          value={state.intervalMinutes}
          options={WAITS}
          max={240}
          format={minutes}
          disabled={busy}
          onChange={(n) => act(() => api.imports.update({ intervalMinutes: n }))}
        />
        {failed > 0 && <button className="btn tiny" disabled={busy} onClick={() => act(api.imports.retryFailed)}>Retry failed</button>}
        {done > 0 && <button className="btn tiny" disabled={busy} onClick={() => act(() => api.imports.clear(false))}>Clear finished</button>}
        <button className="link danger" disabled={busy} onClick={() => confirm('Remove everything from the import queue? Songs already imported stay in your library.') && act(() => api.imports.clear(true))}>
          Cancel all
        </button>
      </div>

      <details className="queue-list">
        <summary>Show songs</summary>
        <ul>
          {state.jobs.map((j) => (
            <li key={j.id}>
              <span>{j.title}</span>
              <span className={`small ${j.state === 'done' ? 'ok' : j.state === 'failed' ? 'error' : 'muted'}`}>
                {j.state === 'done' ? `✓ ${j.message ?? ''}` : j.state === 'failed' ? `✗ ${j.message ?? ''}` : j.state === 'working' ? 'importing…' : 'waiting'}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
