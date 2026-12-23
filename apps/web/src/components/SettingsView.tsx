import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { apiBase, setServerUrl } from '../config';
import { libraryMode, type LibraryMode, setLibraryMode } from '../library';
import { deviceLibrary } from '../library/deviceLibrary';
import { describeCounts, exportLibraryFile, importLibraryFile, pullFromServer, pushToServer, syncWithServer } from '../library/transfer';
import { isNative } from '../platform/native';

type Conn = { state: 'unknown' | 'checking' | 'ok' | 'fail'; message?: string; addresses?: string[] };

export function SettingsView() {
  const native = isNative();
  const [url, setUrl] = useState(apiBase());
  const [conn, setConn] = useState<Conn>({ state: 'unknown' });
  const [mode, setMode] = useState<LibraryMode>(libraryMode());
  const [counts, setCounts] = useState<{ device: number | null; server: number | null }>({ device: null, server: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refreshCounts = async () => {
    const [device, server] = await Promise.all([
      deviceLibrary.list().then((l) => l.length, () => null),
      api.library.list().then((l) => l.length, () => null),
    ]);
    setCounts({ device, server });
  };

  const check = async () => {
    setConn({ state: 'checking' });
    try {
      const h = await api.health();
      setConn({ state: 'ok', addresses: h.addresses });
    } catch (e) {
      setConn({ state: 'fail', message: e instanceof Error ? e.message : String(e) });
    }
    void refreshCounts();
  };

  useEffect(() => {
    void check();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveUrl = () => {
    let u = url.trim();
    if (!u) {
      setConn({ state: 'fail', message: "Enter your computer's address first (shown in Settings on the computer)." });
      return;
    }
    if (u && !/^https?:\/\//.test(u)) u = `http://${u}`;
    if (u && !/:\d+$/.test(u)) u = `${u}:8790`;
    setUrl(u);
    setServerUrl(u);
    void check();
  };

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label);
    setResult(null);
    try {
      setResult({ ok: true, text: await fn() });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
      void refreshCounts();
    }
  };

  const changeMode = (m: LibraryMode) => {
    setLibraryMode(m);
    setMode(m);
  };

  const connected = conn.state === 'ok';

  return (
    <div className="settings-page">
      <h1>Settings</h1>

      <section className="panel">
        <h2>Connect to your computer</h2>
        <p className="hint">
          Searching for songs and importing from Ultimate Guitar happen on the computer running AllStarGuitar.
          {native ? ' Connect over Wi-Fi to use them, and to sync your library.' : ''}
        </p>
        {native || url ? (
          <div className="row">
            <input
              className="grow"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="e.g. 192.168.1.20:8790"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              aria-label="Computer address"
            />
            <button className="btn small primary" onClick={saveUrl}>Connect</button>
          </div>
        ) : (
          <p className="small">This browser uses the AllStarGuitar server it was opened from.</p>
        )}
        <p className={`small ${connected ? 'ok' : conn.state === 'fail' ? 'error' : 'muted'}`}>
          {conn.state === 'checking' ? 'Checking…' : connected ? '✓ Connected' : conn.state === 'fail' ? `✗ ${conn.message}` : ''}
        </p>
        {connected && mode === 'device' && counts.device === 0 && (counts.server ?? 0) > 0 && (
          <div className="suggestion">
            <p>
              Connected. Your computer has <strong>{counts.server} songs</strong> and this {native ? 'phone' : 'browser'} has none yet:
              tap <strong>Sync now</strong> below to copy them here.
            </p>
          </div>
        )}
        {!native && connected && conn.addresses && conn.addresses.length > 0 && (
          <div className="suggestion">
            <p>
              On your phone, enter <strong>{conn.addresses[0]}</strong> in the app's Settings.
              {conn.addresses.length > 1 && <span className="muted small"> (or {conn.addresses.slice(1).join(', ')})</span>}
            </p>
          </div>
        )}
        {!native && connected && conn.addresses?.length === 0 && (
          <p className="hint">
            To use the phone app over Wi-Fi, start the server with <code>npm run dev:lan</code> instead of <code>npm run dev</code>.
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Where your songs are kept</h2>
        <label className="radio">
          <input type="radio" name="mode" checked={mode === 'device'} onChange={() => changeMode('device')} />
          <span>
            <strong>On this {native ? 'phone' : 'browser'}</strong> {counts.device !== null && <span className="muted">({counts.device} songs)</span>}
            <span className="hint block">Works offline. Sync with the computer when you're on the same Wi-Fi.</span>
          </span>
        </label>
        <label className="radio">
          <input type="radio" name="mode" checked={mode === 'server'} onChange={() => changeMode('server')} />
          <span>
            <strong>On the computer</strong> {counts.server !== null && <span className="muted">({counts.server} songs)</span>}
            <span className="hint block">Always up to date with imports, but needs the connection.</span>
          </span>
        </label>
      </section>

      {mode === 'device' && (
        <section className="panel">
          <h2>Sync with the computer</h2>
          <p className="hint">
            Sync now moves only songs that changed since the last sync, so it's quick. Where a song changed on both, the
            newer change wins. "Copy all" / "Send all" move the whole library (use them if something looks out of step).
          </p>
          <div className="row">
            <button className="btn primary small" disabled={!connected || !!busy} onClick={() => run('sync', async () => {
              const r = await syncWithServer();
              return `Synced. To this ${native ? 'phone' : 'browser'}: ${describeCounts(r.pulled)}. To the computer: ${describeCounts(r.pushed)}.`;
            })}>
              {busy === 'sync' ? 'Syncing…' : '⇅ Sync now'}
            </button>
            <button className="btn small" disabled={!connected || !!busy} onClick={() => run('pull', async () => `Copied everything from the computer: ${describeCounts(await pullFromServer(true))}.`)}>
              Copy all from computer
            </button>
            <button className="btn small" disabled={!connected || !!busy} onClick={() => run('push', async () => `Sent everything to the computer: ${describeCounts(await pushToServer(true))}.`)}>
              Send all to computer
            </button>
          </div>
          {!connected && <p className="hint">Connect to your computer above to sync.</p>}
        </section>
      )}

      <section className="panel">
        <h2>Library file</h2>
        <p className="hint">
          Save your whole library as one file, or add songs from one. Handy for moving songs to the phone without Wi-Fi
          (send the file by email, Drive, or USB), or as a backup.
        </p>
        <div className="row">
          <button className="btn small" disabled={!!busy || (mode === 'server' && !connected)} onClick={() => run('export', async () => `Exported ${await exportLibraryFile()} songs.`)}>
            ⬇ Export library file
          </button>
          <button className="btn small" disabled={!!busy || (mode === 'server' && !connected)} onClick={() => fileRef.current?.click()}>
            ⬆ Import library file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void run('import', async () => `Imported: ${describeCounts(await importLibraryFile(f))}.`);
            }}
          />
        </div>
        <p className="hint">Files go into the library selected above ({mode === 'device' ? `this ${native ? 'phone' : 'browser'}` : 'the computer'}).</p>
      </section>

      {result && <p className={`settings-result ${result.ok ? 'ok' : 'error'}`} role="status">{result.text}</p>}
    </div>
  );
}
