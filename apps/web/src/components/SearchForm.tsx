import { useState } from 'react';
import { api } from '../api/client';
import { navigate } from '../router';
import { deviceStorage } from '../platform/storage';

interface Props {
  compact?: boolean;
  initialTitle?: string;
  initialArtist?: string;
}

/** Song title + artist/movie. Picks the highest-rated chord version and opens it. */
export function SearchForm({ compact, initialTitle = '', initialArtist = '' }: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [artist, setArtist] = useState(initialArtist);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = title.trim();
    const a = artist.trim();
    if (!t) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.search({ title: t, artist: a || undefined });
      const best = res.results[0];
      if (!best) {
        setError(`No chords found for "${t}"${a ? ` by ${a}` : ''}. Check the spelling or try without the artist.`);
        return;
      }
      deviceStorage.set('lastSearch', { title: t, artist: a });
      navigate({ name: 'song', url: best.url, title: t, artist: a || undefined });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={`search-form${compact ? ' compact' : ''}`} onSubmit={submit} role="search">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Song title"
        aria-label="Song title"
        required
      />
      <input
        value={artist}
        onChange={(e) => setArtist(e.target.value)}
        placeholder="Artist or movie"
        aria-label="Artist or movie name"
      />
      <button className="btn primary" type="submit" disabled={busy || !title.trim()}>
        {busy ? 'Searching…' : 'Find chords'}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}
