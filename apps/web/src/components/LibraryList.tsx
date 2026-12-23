import type { SavedSongSummary } from '@asg/core';
import { useEffect, useState } from 'react';
import { library } from '../library';
import { navigate } from '../router';

export function LibraryList({ limit }: { limit?: number }) {
  const [items, setItems] = useState<SavedSongSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    library.list().then(setItems, (e: Error) => setError(e.message));
  }, []);

  const remove = async (id: string) => {
    if (!confirm('Remove this song from your library?')) return;
    await library.remove(id);
    setItems((xs) => xs?.filter((x) => x.id !== id) ?? null);
  };

  if (error) return <p className="error">{error}</p>;
  if (!items) return <p className="muted">Loading…</p>;
  if (items.length === 0) return <p className="muted">No saved songs yet. Search for a song and say "Yes" when you're happy with it.</p>;
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <ul className="library-list">
      {shown.map((s) => (
        <li key={s.id}>
          <button className="library-item" onClick={() => navigate({ name: 'saved', id: s.id })}>
            <span className="li-title">{s.title}</span>
            <span className="li-artist">
              {s.artist}
              {s.album ? ` · ${s.album}` : ''}
            </span>
            {s.key && <span className="li-key">{s.key}</span>}
          </button>
          {!limit && (
            <button className="link danger" onClick={() => remove(s.id)} aria-label={`Remove ${s.title}`}>
              Remove
            </button>
          )}
        </li>
      ))}
      {limit && items.length > limit && (
        <li>
          <a href="#/library">See all {items.length} saved songs →</a>
        </li>
      )}
    </ul>
  );
}
