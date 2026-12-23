import { formatKey, type SearchResultItem, type Song, type SongPart, tuningLabel } from '@asg/core';
import { useEffect, useRef } from 'react';
import type { SongModel } from '../model/songModel';

const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

interface Props {
  song: Song;
  model: SongModel;
  saved: boolean;
  versionsOpen: boolean;
  setVersionsOpen: (open: boolean) => void;
  onPickVersion: (v: SearchResultItem) => void;
  edited: Set<string>;
  onReview: (part: SongPart) => void;
}

/** Title, artist and the song facts: key, tuning, capo, tempo, strumming, difficulty, source. */
export function SongHeader({ song, model, saved, versionsOpen, setVersionsOpen, onPickVersion, edited, onReview }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!versionsOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setVersionsOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [versionsOpen, setVersionsOpen]);

  const firstPattern = song.strumPatterns[0];
  return (
    <header className="song-header">
      <div className="title-row">
        <div>
          <h1>{song.title}</h1>
          <p className="artist">
            {song.artist}
            {song.album && <span className="muted"> · {song.album}</span>}
            {song.sourceArtist && song.sourceArtist !== song.artist && (
              <span className="muted small" title={song.artistSource === 'catalog' ? 'Artist found in the iTunes catalogue' : 'Artist from the sheet'}>
                {' '}(UG: {song.sourceArtist})
              </span>
            )}
          </p>
        </div>
        <div className="title-actions">
          {saved && <span className="badge saved">Saved ✓</span>}
          <button className="btn small" onClick={() => onReview('chords')}>✎ Review &amp; edit</button>
        </div>
      </div>

      <ul className="facts">
        <li className="fact" onClick={() => onReview('key')} title="Review or edit key">
          <span className="fact-label">Key{edited.has('key') ? ' ✎' : ''}</span>
          <span className="fact-value">
            {formatKey(model.originalKey)}
            {song.keySource === 'detected' && <span className="muted small"> detected</span>}
          </span>
        </li>
        <li className="fact" onClick={() => onReview('tuning')} title="Review or edit tuning">
          <span className="fact-label">Tuning{edited.has('tuning') ? ' ✎' : ''}</span>
          <span className="fact-value" title={tuningLabel(model.songTuning)}>
            {model.songTuning.name} <span className="muted small">{tuningLabel(model.songTuning)}</span>
          </span>
        </li>
        <li className="fact" onClick={() => onReview('tuning')} title="Review or edit capo">
          <span className="fact-label">Capo{edited.has('tuning') ? ' ✎' : ''}</span>
          <span className="fact-value">{song.capo ? `Fret ${song.capo}` : 'None'}</span>
        </li>
        <li className="fact" onClick={() => onReview('tempo')} title="Review or edit tempo">
          <span className="fact-label">Tempo{edited.has('tempo') ? ' ✎' : ''}</span>
          <span className="fact-value">{song.tempo.bpm ? `${song.tempo.bpm} bpm` : 'Unknown'}</span>
        </li>
        <li className="fact" onClick={() => onReview('strumming')} title="Review or edit strumming">
          <span className="fact-label">Strumming{edited.has('strumming') ? ' ✎' : ''}</span>
          <span className="fact-value">
            {firstPattern ? `${firstPattern.name}` : 'Not published'}
            {song.strumPatterns.length > 1 && <span className="muted small"> +{song.strumPatterns.length - 1} more</span>}
          </span>
        </li>
        {song.difficulty && (
          <li>
            <span className="fact-label">Difficulty</span>
            <span className="fact-value cap">{song.difficulty}</span>
          </li>
        )}
      </ul>

      <div className="source-row" ref={menuRef}>
        <span className="muted small">
          From{' '}
          {song.url ? (
            <a href={song.url} target="_blank" rel="noreferrer">
              {song.source.label}
            </a>
          ) : (
            song.source.label
          )}
          {song.version ? ` · version ${song.version}` : ''}
          {song.rating ? ` · ★ ${song.rating.toFixed(2)}` : ''}
          {song.votes ? ` (${compact(song.votes)} ratings)` : ''}
        </span>
        {song.alternatives.length > 0 && (
          <button className="link" onClick={() => setVersionsOpen(!versionsOpen)} aria-expanded={versionsOpen}>
            Other versions ({song.alternatives.length}) ▾
          </button>
        )}
        {versionsOpen && (
          <ul className="versions-menu" role="menu">
            {song.alternatives.map((v) => (
              <li key={v.id}>
                <button role="menuitem" onClick={() => onPickVersion(v)}>
                  <span>
                    Version {v.version}
                    {v.artist !== song.artist ? ` · ${v.artist}` : ''}
                    {v.key ? ` · ${v.key}` : ''}
                  </span>
                  <span className="muted small">
                    ★ {v.rating.toFixed(2)} ({compact(v.votes)})
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </header>
  );
}
