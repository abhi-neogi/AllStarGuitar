import { candidatesFromBookmarklet, extractUgTabs, type ImportCandidate, type ImportQueueState, isGenericArtist, rankScore, songKey, splitMovieTitle } from '@asg/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { ImportQueuePanel } from './ImportQueuePanel';


/**
 * Runs on the UG "My Tabs" page (while you're logged in there). Collects tab links from UG's embedded data
 * store and from the links on the page, then opens AllStarGuitar's import screen with them.
 * Nothing about your UG login is read or sent.
 */
function bookmarkletCode(appUrl: string): string {
  const src = `(()=>{const o=new Map();const add=(u,t,a,ty,r,v,n)=>{if(!u)return;try{u=new URL(u,location.href).href}catch(e){return}if(!/ultimate-guitar\\.com\\/(tab|pro)\\//.test(u))return;if(!o.has(u))o.set(u,{u,t,a,ty,r,v,n})};const w=x=>{if(!x||typeof x!=='object')return;if(Array.isArray(x)){x.forEach(w);return}if(typeof x.tab_url==='string')add(x.tab_url,x.song_name,x.artist_name,x.type||x.type_name,x.rating,x.votes,x.version);for(const k in x)w(x[k])};document.querySelectorAll('.js-store').forEach(e=>{try{w(JSON.parse(e.dataset.content))}catch(_){}});document.querySelectorAll('a[href*="/tab/"],a[href*="/pro/"]').forEach(a=>add(a.href,(a.textContent||'').trim()));const l=[...o.values()];if(!l.length){alert('AllStarGuitar: no tabs found on this page. Open your My Tabs page on ultimate-guitar.com, scroll to the bottom so every song loads, then click again.');return}window.open(${JSON.stringify(appUrl)}+'#/import?d='+encodeURIComponent(JSON.stringify(l)),'_blank')})()`;
  return `javascript:${encodeURIComponent(src)}`;
}

const KIND_LABEL: Record<ImportCandidate['kind'], string> = {
  chords: 'Chords',
  ukulele: 'Ukulele chords',
  tab: 'Tab',
  bass: 'Bass',
  pro: 'Pro / Official',
  other: 'Other',
};

/** All saved versions of one song. */
interface Group {
  key: string;
  title: string;
  album: string | null;
  /** UG's artist name, or null when it's a placeholder like "Misc Soundtrack". */
  artist: string | null;
  sourceArtist: string;
  /** Best first (by rating weighted by votes, when the page told us). */
  versions: ImportCandidate[];
}

const score = (c: ImportCandidate) => (c.rating !== undefined ? rankScore(c.rating, c.votes ?? 0) : -1);
const versionLabel = (c: ImportCandidate) =>
  `${c.version ? `Version ${c.version}` : `Tab ${c.tabId}`}${c.rating !== undefined ? ` · ★${c.rating.toFixed(2)}` : ''}${c.votes ? ` (${c.votes})` : ''}${c.kind !== 'chords' ? ` · ${KIND_LABEL[c.kind]}` : ''}`;

function groupCandidates(list: ImportCandidate[]): Group[] {
  const groups = new Map<string, Group>();
  for (const c of list) {
    const key = songKey(c.title, c.artist);
    let g = groups.get(key);
    if (!g) {
      const generic = isGenericArtist(c.artist);
      const split = generic ? splitMovieTitle(c.title) : { title: c.title, album: null };
      g = { key, title: split.title, album: split.album, artist: generic ? null : c.artist, sourceArtist: c.artist, versions: [] };
      groups.set(key, g);
    }
    g.versions.push(c);
  }
  for (const g of groups.values()) g.versions.sort((a, b) => score(b) - score(a) || (a.kind === 'chords' ? -1 : 1));
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function ImportView({ data }: { data?: string }) {
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Chosen version per song: a tab id, or absent for "best rated". */
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [queue, setQueue] = useState<ImportQueueState | null>(null);
  const [libraryKeys, setLibraryKeys] = useState<Set<string> | null>(null);
  const [librarySongIds, setLibrarySongIds] = useState<Set<string>>(new Set());
  const [showExisting, setShowExisting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const appUrl = `${location.origin}${location.pathname}`;
  const code = useMemo(() => bookmarkletCode(appUrl), [appUrl]);

  // React refuses javascript: hrefs in JSX, so set it directly.
  useEffect(() => linkRef.current?.setAttribute('href', code), [code]);

  useEffect(() => {
    api.library.list().then(
      (l) => {
        setLibraryKeys(new Set(l.map((s) => s.songKey)));
        setLibrarySongIds(new Set(l.map((s) => s.songId)));
      },
      () => setLibraryKeys(new Set()),
    );
  }, []);

  // Follow the server's queue while this page is open.
  useEffect(() => {
    let alive = true;
    const poll = () =>
      api.imports.status().then((q) => {
        if (!alive) return;
        setQueue(q);
        const done = q.jobs.filter((j) => j.state === 'done').map((j) => j.key);
        if (done.length) setLibraryKeys((k) => new Set([...(k ?? []), ...done]));
      }, () => undefined);
    void poll();
    const t = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);
  const queuedKeys = useMemo(() => new Set((queue?.jobs ?? []).filter((j) => j.state !== 'done').map((j) => j.key)), [queue]);

  const groups = useMemo(() => groupCandidates(candidates.filter((c) => c.importable)), [candidates]);
  const skipped = candidates.filter((c) => !c.importable);
  /** Already in the library: same song, or any of its versions. */
  const inLibrary = (g: Group) =>
    !!libraryKeys?.has(g.key) || g.versions.some((v) => librarySongIds.has(`ultimate-guitar:${v.tabId}`));
  const fresh = libraryKeys ? groups.filter((g) => !inLibrary(g)) : [];
  const existing = libraryKeys ? groups.filter(inLibrary) : [];

  // Tick every song that isn't in the library yet (once both the list and the library are known).
  useEffect(() => {
    if (!libraryKeys) return;
    setSelected((prev) => {
      const next = new Set(prev);
      groups.forEach((g) => !inLibrary(g) && !queuedKeys.has(g.key) && next.add(g.key));
      return next;
    });
  }, [groups, libraryKeys, librarySongIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = (list: ImportCandidate[], from: string) => {
    if (list.length === 0) {
      setMessage(`No Ultimate Guitar tabs found in ${from}.`);
      return;
    }
    setCandidates((prev) => {
      const byId = new Map(prev.map((c) => [c.tabId, c]));
      list.forEach((c) => byId.set(c.tabId, c));
      return [...byId.values()];
    });
    const songs = groupCandidates(list.filter((c) => c.importable)).length;
    setMessage(`Found ${list.length} tab${list.length === 1 ? '' : 's'} in ${from}: ${songs} different song${songs === 1 ? '' : 's'}. Songs already in your library are skipped.`);
  };

  // Data handed over by the bookmarklet in the URL.
  useEffect(() => {
    if (!data) return;
    try {
      load(candidatesFromBookmarklet(JSON.parse(data)), 'your UG page');
    } catch {
      setMessage('Could not read the data from the bookmarklet.');
    }
    history.replaceState(null, '', '#/import'); // keep the long list out of the address bar
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    load(extractUgTabs(await file.text()), file.name);
  };

  const toggle = (key: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const addToQueue = async () => {
    const jobs = groups
      .filter((g) => selected.has(g.key))
      .map((g) => ({
        key: g.key,
        title: g.title,
        artist: g.artist ?? g.sourceArtist,
        choice: choice[g.key] || undefined,
        // Ticking a song that's already in the library is an explicit re-import.
        force: inLibrary(g),
        versions: g.versions.map((v) => ({ tabId: v.tabId, url: v.url, rating: v.rating, votes: v.votes, version: v.version })),
      }));
    setAdding(true);
    try {
      const res = await api.imports.add(jobs);
      setQueue(res);
      setSelected(new Set());
      const added = jobs.length - res.skipped;
      setMessage(
        `Added ${added} song${added === 1 ? '' : 's'} to the import queue.` +
          (res.skipped ? ` Skipped ${res.skipped} already in your library.` : ''),
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  };

  const chosenCount = groups.filter((g) => selected.has(g.key)).length;
  const versionsTotal = groups.reduce((n, g) => n + g.versions.length, 0);

  const renderRow = (g: Group) => {
              const job = queue?.jobs.find((j) => j.key === g.key);
              const already = inLibrary(g) && job?.state !== 'done';
              return (
                <li key={g.key}>
                  <label className="check">
                    <input type="checkbox" disabled={adding} checked={selected.has(g.key)} onChange={() => toggle(g.key)} />
                    <span>
                      <strong>{g.title}</strong>{' '}
                      <span className="muted">
                        {g.artist ?? (g.album ? `${g.album}` : '')}
                        {!g.artist && <span className="small" title={`UG lists the artist as "${g.sourceArtist}"`}> · artist will be looked up</span>}
                      </span>
                    </span>
                  </label>
                  <span className="import-meta">
                    {g.versions.length > 1 ? (
                      <select
                        className="version-select"
                        value={choice[g.key] ?? ''}
                        disabled={adding}
                        onChange={(e) => setChoice((c) => ({ ...c, [g.key]: e.target.value }))}
                        aria-label={`Version of ${g.title} to import`}
                      >
                        <option value="">Best of {g.versions.length} versions</option>
                        {g.versions.map((v) => (
                          <option key={v.tabId} value={v.tabId}>{versionLabel(v)}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="chip">{KIND_LABEL[g.versions[0].kind]}</span>
                    )}
                    {already && !job && selected.has(g.key) && <span className="warn small">will re-import</span>}
                    {job?.state === 'queued' && <span className="muted small">in queue</span>}
                    {job?.state === 'working' && <span className="small">importing…</span>}
                    {job?.state === 'done' && <span className="ok small">✓ {job.message}</span>}
                    {job?.state === 'failed' && <span className="error small">✗ {job.message}</span>}
                  </span>
                </li>
              );
            };

  return (
    <div className="import-page">
      <h1>Import from Ultimate Guitar</h1>
      <p className="muted">
        Bring the songs saved in your UG account ("My Tabs") into your library: one entry per song, best-rated version,
        with real artist names. Your UG password is never needed.
      </p>

      <section className="panel">
        <h2>1. One-click bookmarklet (recommended)</h2>
        <ol className="steps">
          <li>
            Drag this button to your bookmarks bar:{' '}
            <a ref={linkRef} className="btn primary bookmarklet" onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar">
              ⭐ Send to AllStarGuitar
            </a>
            <button className="link" onClick={() => navigator.clipboard?.writeText(code).then(() => setMessage('Bookmarklet code copied. Create a bookmark and paste it as the URL.'))}>
              or copy the code
            </button>
            <div className="hint">Already added it before this update? Drag it again so it also sends ratings.</div>
          </li>
          <li>
            Open <a href="https://www.ultimate-guitar.com/user/mytabs" target="_blank" rel="noreferrer">your My Tabs page</a> on Ultimate Guitar (logged in) and scroll to the bottom so every song has loaded.
          </li>
          <li>Click the bookmark. This page opens with your songs listed.</li>
        </ol>
      </section>

      <section className="panel">
        <h2>2. Or upload the saved page</h2>
        <p className="hint">On your My Tabs page press Cmd+S (Ctrl+S on Windows) to save it, then choose the file here.</p>
        <input type="file" accept=".html,.htm,text/html" onChange={(e) => onFile(e.target.files?.[0])} />
      </section>

      <section className="panel">
        <h2>3. Or paste links</h2>
        <textarea
          className="sheet-editor"
          rows={4}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder="https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-39144"
        />
        <button className="btn small" onClick={() => load(extractUgTabs(pasted), 'the pasted text')} disabled={!pasted.trim()}>
          Find tabs
        </button>
      </section>

      {message && <p className="import-msg">{message}</p>}

      {queue && <ImportQueuePanel state={queue} setState={setQueue} />}

      {groups.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>
              {fresh.length} new song{fresh.length === 1 ? '' : 's'}
              <span className="muted small">
                {' '}of {groups.length}
                {versionsTotal > groups.length ? ` (${versionsTotal} saved versions, duplicates merged)` : ''}
              </span>
            </h2>
            <span className="head-actions">
              <button className="link" onClick={() => setSelected(new Set(fresh.filter((g) => !queuedKeys.has(g.key)).map((g) => g.key)))}>Select all new</button>
              <button className="link" onClick={() => setSelected(new Set())}>None</button>
            </span>
          </div>
          {fresh.length === 0 && libraryKeys && <p className="muted">Every song here is already in your library.</p>}
          <ul className="import-list">{fresh.map(renderRow)}</ul>
          {existing.length > 0 && (
            <div className="existing-box">
              <p className="small">
                <strong>{existing.length}</strong> already in your library: skipped.{' '}
                <button className="link" onClick={() => setShowExisting((v) => !v)}>{showExisting ? 'Hide' : 'Show'}</button>
              </p>
              {showExisting && (
                <>
                  <p className="hint">Tick any you want to import again (replaces the saved copy, including your edits).</p>
                  <ul className="import-list">{existing.map(renderRow)}</ul>
                </>
              )}
            </div>
          )}
          {skipped.length > 0 && (
            <p className="small muted">
              {skipped.length} can't be imported (Pro/Official or bass tabs).{' '}
              <button className="link" onClick={() => setShowSkipped((v) => !v)}>{showSkipped ? 'Hide' : 'Show'}</button>
              {showSkipped && <span className="skipped-list">{skipped.map((c) => `${c.title} (${KIND_LABEL[c.kind]})`).join(' · ')}</span>}
            </p>
          )}
          <div className="play-row">
            <button className="btn primary" onClick={addToQueue} disabled={chosenCount === 0 || adding}>
              Import {chosenCount} song{chosenCount === 1 ? '' : 's'}
            </button>
            <span className="small muted">
              {queue ? `${queue.batchSize} at a time, every ${queue.intervalMinutes} min, to stay under Ultimate Guitar's limit.` : ''}
            </span>
          </div>
          <p className="hint">Looking up real artist names is rate-limited by Apple (about 20 a minute), so big Bollywood imports take a few minutes.</p>
        </section>
      )}
    </div>
  );
}
