import { assignGroups, normalize, parseKey, type SavedSongSummary } from '@asg/core';
import { useEffect, useMemo, useState } from 'react';
import { library } from '../library';
import { deviceStorage } from '../platform/storage';
import { navigate } from '../router';

type GroupBy = 'none' | 'artist' | 'album' | 'key' | 'letter';
type SortBy = 'updated' | 'added' | 'title' | 'artist' | 'key';

const GROUP_LABEL: Record<GroupBy, string> = {
  none: 'No grouping',
  artist: 'Artist (singer)',
  album: 'Movie / album',
  key: 'Key',
  letter: 'First letter',
};
const SORT_LABEL: Record<SortBy, string> = {
  updated: 'Recently updated',
  added: 'Recently added',
  title: 'Title A–Z',
  artist: 'Artist A–Z',
  key: 'Key',
};

const NO_ALBUM = 'No movie / album';
const UNKNOWN_KEY = 'Unknown key';

/** Orders keys musically: C, Cm, C#, C#m ... B, Bm. */
const keyRank = (k: string | null) => {
  const p = parseKey(k);
  return p ? p.root * 2 + (p.minor ? 1 : 0) : 99;
};
const sortText = (s: string) => normalize(s) || s.toLowerCase();
const firstLetter = (title: string) => {
  const c = sortText(title)[0]?.toUpperCase() ?? '#';
  return /[A-Z]/.test(c) ? c : '#';
};

interface Item extends SavedSongSummary {
  group: string;
}

export function LibraryView() {
  const [items, setItems] = useState<SavedSongSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>(() => deviceStorage.get('libGroupBy', 'artist'));
  const [sortBy, setSortBy] = useState<SortBy>(() => deviceStorage.get('libSortBy', 'title'));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  useEffect(() => {
    library.list().then(setItems, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => deviceStorage.set('libGroupBy', groupBy), [groupBy]);
  useEffect(() => deviceStorage.set('libSortBy', sortBy), [sortBy]);
  useEffect(() => setCollapsed(new Set()), [groupBy]);

  // One singer per song, chosen across the whole library (so duets collect under the busier singer).
  const withGroups: Item[] = useMemo(() => {
    if (!items) return [];
    const singers = assignGroups(items.map((s) => ({ id: s.id, candidates: s.singers?.length ? s.singers : [s.artist], override: s.groupOverride })));
    return items.map((s) => ({ ...s, group: singers.get(s.id) ?? s.artist }));
  }, [items]);

  const filtered = useMemo(() => {
    const q = normalize(query);
    if (!q) return withGroups;
    return withGroups.filter((s) => normalize([s.title, s.artist, s.album ?? '', s.group, s.key ?? ''].join(' ')).includes(q));
  }, [withGroups, query]);

  const sorted = useMemo(() => {
    const cmp: Record<SortBy, (a: Item, b: Item) => number> = {
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      added: (a, b) => b.savedAt.localeCompare(a.savedAt),
      title: (a, b) => sortText(a.title).localeCompare(sortText(b.title)),
      artist: (a, b) => sortText(a.group).localeCompare(sortText(b.group)) || sortText(a.title).localeCompare(sortText(b.title)),
      key: (a, b) => keyRank(a.key) - keyRank(b.key) || sortText(a.title).localeCompare(sortText(b.title)),
    };
    return [...filtered].sort(cmp[sortBy]);
  }, [filtered, sortBy]);

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ name: '', items: sorted }];
    const nameOf = (s: Item): string =>
      groupBy === 'artist' ? s.group : groupBy === 'album' ? s.album || NO_ALBUM : groupBy === 'key' ? s.key || UNKNOWN_KEY : firstLetter(s.title);
    const map = new Map<string, Item[]>();
    for (const s of sorted) {
      const n = nameOf(s);
      map.set(n, [...(map.get(n) ?? []), s]);
    }
    const last = (n: string) => n === NO_ALBUM || n === UNKNOWN_KEY || n === '#';
    return [...map.entries()]
      .map(([name, list]) => ({ name, items: list }))
      .sort((a, b) =>
        last(a.name) !== last(b.name)
          ? Number(last(a.name)) - Number(last(b.name))
          : groupBy === 'key'
            ? keyRank(a.name) - keyRank(b.name)
            : sortText(a.name).localeCompare(sortText(b.name)),
      );
  }, [sorted, groupBy]);

  const remove = async (s: SavedSongSummary) => {
    if (!confirm(`Remove "${s.title}" from your library?`)) return;
    await library.remove(s.id);
    setItems((xs) => xs?.filter((x) => x.id !== s.id) ?? null);
  };

  const toggle = (name: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });

  if (error) return <p className="error">{error}</p>;
  if (!items) return <p className="muted">Loading…</p>;

  return (
    <div className="library-page">
      <div className="library-top">
        <h1>
          Library <span className="muted small">{items.length} songs</span>
        </h1>
      </div>
      <div className="library-controls">
        <input
          className="library-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, artist, movie…"
          aria-label="Search your library"
        />
        <label>
          Group
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
            {(Object.keys(GROUP_LABEL) as GroupBy[]).map((g) => (
              <option key={g} value={g}>{GROUP_LABEL[g]}</option>
            ))}
          </select>
        </label>
        <label>
          Sort
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)}>
            {(Object.keys(SORT_LABEL) as SortBy[]).map((s) => (
              <option key={s} value={s}>{SORT_LABEL[s]}</option>
            ))}
          </select>
        </label>
      </div>

      {groupBy !== 'none' && groups.length > 1 && (
        <p className="small muted library-meta">
          {groups.length} groups
          {query && ` · ${filtered.length} matching`} ·{' '}
          <button className="link" onClick={() => setCollapsed(new Set(groups.map((g) => g.name)))}>Collapse all</button>
          <button className="link" onClick={() => setCollapsed(new Set())}>Expand all</button>
        </p>
      )}
      {filtered.length === 0 && <p className="muted">{query ? `No songs match "${query}".` : 'No saved songs yet.'}</p>}

      {groups.map((g) => (
        <section key={g.name || 'all'} className="lib-group">
          {g.name && (
            <button className="lib-group-head" onClick={() => toggle(g.name)} aria-expanded={!collapsed.has(g.name)}>
              <span className="chev">{collapsed.has(g.name) ? '▸' : '▾'}</span>
              <span className="lib-group-name">{g.name}</span>
              <span className="lib-group-count">{g.items.length}</span>
            </button>
          )}
          {!collapsed.has(g.name) && (
            <ul className="library-list">
              {g.items.map((s) => (
                <li key={s.id}>
                  <button className="library-item" onClick={() => navigate({ name: 'saved', id: s.id })}>
                    <span className="li-text">
                      <span className="li-title">{s.title}</span>
                      <span className="li-artist">
                        {groupBy === 'artist' && s.artist === g.name ? '' : s.artist}
                        {s.album && groupBy !== 'album' ? `${groupBy === 'artist' && s.artist === g.name ? '' : ' · '}${s.album}` : ''}
                      </span>
                    </span>
                    {s.key && <span className="li-key">{s.key}</span>}
                  </button>
                  <button className="li-remove" onClick={() => remove(s)} aria-label={`Remove ${s.title}`} title="Remove from library">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
