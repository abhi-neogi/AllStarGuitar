import {
  chordSequence,
  contentToPlainText,
  detectKey,
  editedParts,
  formatKey,
  getTuning,
  matchTuning,
  parseKey,
  parseSheet,
  patternSignature,
  plainTextToContent,
  type ReviewVersion,
  SHARP_NAMES,
  singerCandidates,
  type Song,
  type SongEdits,
  type SongPart,
  type SongPrefs,
  type SongReview,
  type StrumPattern,
  transposeKey,
  tuningLabel,
  tuningsFor,
} from '@asg/core';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { SongModel } from '../model/songModel';
import { StrumPatternView } from './StrumPatternView';

export type EditsUpdater = (fn: (e: SongEdits) => SongEdits, prefsPatch?: Partial<SongPrefs>) => void;

interface Props {
  original: Song;
  song: Song;
  edits: SongEdits;
  prefs: SongPrefs;
  model: SongModel;
  part: SongPart;
  setPart: (p: SongPart) => void;
  setEdits: EditsUpdater;
  onClose: () => void;
}

const PARTS: { id: SongPart; label: string }[] = [
  { id: 'details', label: 'Details' },
  { id: 'chords', label: 'Chords' },
  { id: 'strumming', label: 'Strumming' },
  { id: 'key', label: 'Key' },
  { id: 'tempo', label: 'Tempo' },
  { id: 'tuning', label: 'Tuning & capo' },
];

/** Removes keys set to undefined so "edited" checks stay accurate. */
function clean(e: SongEdits): SongEdits {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0))) as SongEdits;
}

const RESET: Record<SongPart, (keyof SongEdits)[]> = {
  details: ['title', 'artist', 'album', 'groupArtist'],
  chords: ['content', 'sourceVoicings', 'contentFrom'],
  strumming: ['extraPatterns', 'hiddenPatternIds'],
  key: ['key'],
  tempo: ['bpm'],
  tuning: ['capo', 'tuning'],
};

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function Sources({ sources }: { sources: string[] }) {
  return (
    <span className="muted small" title={sources.join('\n')}>
      {plural(sources.length, 'source')}: {sources.slice(0, 3).join(', ')}
      {sources.length > 3 ? '…' : ''}
    </span>
  );
}

/** Review & edit one part of a song: fix it by hand, or "look again" at what other versions say. */
export function ReviewDialog({ original, song, edits, prefs, model, part, setPart, setEdits, onClose }: Props) {
  const [review, setReview] = useState<SongReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edited = editedParts(edits);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const lookAgain = async () => {
    if (!original.url) return;
    setLoading(true);
    setError(null);
    try {
      setReview(await api.review(original.url));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const reset = (p: SongPart) =>
    setEdits(
      (e) => clean(Object.fromEntries(Object.entries(e).filter(([k]) => !RESET[p].includes(k as keyof SongEdits))) as SongEdits),
      p === 'chords'
        ? { chordBeats: {} }
        : p === 'tuning'
          ? { capo: original.capo, tuningId: matchTuning(original.tuning.value).id }
          : p === 'tempo'
            ? { bpm: original.tempo.bpm }
            : undefined,
    );

  const lookAgainBlock = (
    <div className="look-again">
      {!review && (
        <button className="btn small" onClick={lookAgain} disabled={loading || !original.url}>
          {loading ? 'Reading other versions…' : '🔍 Look again in other versions'}
        </button>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="review-h">
        <div className="dialog-head">
          <h2 id="review-h">Review &amp; edit</h2>
          <button className="close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="tabs" role="tablist">
          {PARTS.map((p) => (
            <button key={p.id} role="tab" aria-selected={part === p.id} className={part === p.id ? 'tab active' : 'tab'} onClick={() => setPart(p.id)}>
              {p.label}
              {edited.has(p.id) && <span className="edited-dot" title="Edited by you" />}
            </button>
          ))}
        </div>

        <div className="dialog-body">
          {edited.has(part) && (
            <div className="edited-note">
              You've changed this part.{' '}
              <button className="link strong" onClick={() => reset(part)}>Reset to the original source</button>
            </div>
          )}
          {part === 'details' && <DetailsPart song={song} original={original} edits={edits} setEdits={setEdits} />}
          {part === 'chords' && <ChordsPart song={song} edits={edits} review={review} setEdits={setEdits} />}
          {part === 'strumming' && <StrumPart song={song} original={original} edits={edits} prefs={prefs} model={model} review={review} setEdits={setEdits} />}
          {part === 'key' && <KeyPart song={song} model={model} review={review} setEdits={setEdits} />}
          {part === 'tempo' && <TempoPart song={song} review={review} setEdits={setEdits} />}
          {part === 'tuning' && <TuningPart song={song} review={review} setEdits={setEdits} />}
          {part !== 'details' && lookAgainBlock}
        </div>
      </div>
    </div>
  );
}

type PartProps = { song: Song; review: SongReview | null; setEdits: EditsUpdater };

function DetailsPart({ song, original, edits, setEdits }: { song: Song; original: Song; edits: SongEdits; setEdits: EditsUpdater }) {
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [album, setAlbum] = useState(song.album ?? '');
  const [group, setGroup] = useState(edits.groupArtist ?? '');
  const auto = singerCandidates(artist, artist === original.artist ? original.artistSource : 'source');
  const save = () =>
    setEdits((e) =>
      clean({
        ...e,
        title: title.trim() && title.trim() !== original.title ? title.trim() : undefined,
        artist: artist.trim() && artist.trim() !== original.artist ? artist.trim() : undefined,
        album: album.trim() !== (original.album ?? '') ? album.trim() : undefined,
        groupArtist: group.trim() || undefined,
      }),
    );
  return (
    <div className="part">
      <label className="field">
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        Artist <span className="muted small">(as credited)</span>
        <input value={artist} onChange={(e) => setArtist(e.target.value)} />
      </label>
      <label className="field">
        Movie / album
        <input value={album} onChange={(e) => setAlbum(e.target.value)} />
      </label>
      <label className="field">
        Group under (singer) in the library
        <input value={group} onChange={(e) => setGroup(e.target.value)} placeholder={`Automatic: ${auto.join(' or ')}`} list="singer-options" />
        <datalist id="singer-options">
          {auto.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </label>
      <p className="hint">
        Leave "Group under" empty to choose automatically: for duets, the singer you have more songs by.
        {original.sourceArtist && original.sourceArtist !== original.artist ? ` Ultimate Guitar lists this as "${original.sourceArtist}".` : ''}
      </p>
      <div className="row">
        <button className="btn small primary" onClick={save}>Save details</button>
      </div>
    </div>
  );
}

function versionKey(v: ReviewVersion): string | null {
  if (v.key) return formatKey(parseKey(v.key));
  const k = detectKey(chordSequence(parseSheet(v.content)).map((c) => c.chord));
  return k ? formatKey(transposeKey(k, v.capo + matchTuning(v.tuning.value).offset)) : null;
}

function ChordsPart({ song, edits, review, setEdits }: PartProps & { edits: SongEdits }) {
  const [text, setText] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const from = edits.contentFrom?.label ?? `${song.source.label}${song.version ? ` v${song.version}` : ''}`;

  const useVersion = (v: ReviewVersion) => {
    const tuning = matchTuning(v.tuning.value);
    setEdits(
      (e) =>
        clean({
          ...e,
          content: v.content,
          sourceVoicings: v.sourceVoicings,
          contentFrom: { label: `Version ${v.item.version} (★${v.item.rating.toFixed(2)}, ${v.item.votes} votes)`, url: v.item.url },
          // Capo, tuning and key belong with the chords they describe.
          capo: v.capo,
          tuning: v.tuning,
          key: versionKey(v) ?? undefined,
        }),
      { chordBeats: {}, capo: v.capo, tuningId: tuning.id },
    );
  };

  if (text !== null) {
    return (
      <div className="part">
        <p className="hint">
          Put chords on their own line above the lyric they belong to, lined up with the syllable. Section names go in
          [brackets]. Chord lines are detected automatically.
        </p>
        <textarea className="sheet-editor" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={22} />
        <div className="row">
          <button
            className="btn primary small"
            onClick={() => {
              setEdits((e) => clean({ ...e, content: plainTextToContent(text), sourceVoicings: undefined, contentFrom: { label: 'Edited by you', url: null } }), {
                chordBeats: {},
              });
              setText(null);
            }}
          >
            Save chords
          </button>
          <button className="btn small" onClick={() => setText(null)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="part">
      <p>
        Using chords from <strong>{from}</strong>.
      </p>
      <button className="btn small" onClick={() => setText(contentToPlainText(song.content))}>✎ Edit chords &amp; lyrics</button>
      {review && (
        <>
          <h3>Other versions</h3>
          <p className="hint">Choosing a version also takes its capo, tuning and key, since they go together.</p>
          <ul className="cand-list">
            {review.versions.map((v) => (
              <li key={v.item.id} className={v.content === song.content ? 'current' : ''}>
                <div className="cand-main">
                  <strong>Version {v.item.version}</strong>{' '}
                  <span className="muted small">
                    ★{v.item.rating.toFixed(2)} · {v.item.votes} votes · key {versionKey(v) ?? '?'} · {v.capo ? `capo ${v.capo}` : 'no capo'}
                    {v.tuning.name !== 'Standard' ? ` · ${v.tuning.name}` : ''}
                  </span>
                  <div className="cand-chords">{v.chords.slice(0, 10).join('  ')}</div>
                </div>
                <div className="cand-actions">
                  <button className="btn tiny" onClick={() => setPreview(preview === v.item.id ? null : v.item.id)}>
                    {preview === v.item.id ? 'Hide' : 'Preview'}
                  </button>
                  {v.content === song.content ? (
                    <span className="muted small">in use</span>
                  ) : (
                    <button className="btn tiny primary" onClick={() => useVersion(v)}>Use</button>
                  )}
                </div>
                {preview === v.item.id && <pre className="cand-preview">{contentToPlainText(v.content).split('\n').slice(0, 40).join('\n')}</pre>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function StrumPart({
  song,
  original,
  edits,
  prefs,
  model,
  review,
  setEdits,
}: PartProps & { original: Song; edits: SongEdits; prefs: SongPrefs; model: SongModel }) {
  const hidden = new Set(edits.hiddenPatternIds ?? []);
  const extra = edits.extraPatterns ?? [];
  const have = useMemo(() => new Set(song.strumPatterns.map(patternSignature)), [song.strumPatterns]);

  const remove = (p: StrumPattern) =>
    setEdits((e) =>
      extra.some((x) => x.id === p.id)
        ? clean({ ...e, extraPatterns: extra.filter((x) => x.id !== p.id) })
        : clean({ ...e, hiddenPatternIds: [...(e.hiddenPatternIds ?? []), p.id] }),
    );
  const restore = (id: string) => setEdits((e) => clean({ ...e, hiddenPatternIds: (e.hiddenPatternIds ?? []).filter((x) => x !== id) }));
  const add = (p: StrumPattern, sources: string[]) => {
    const id = `review-${patternSignature(p).replace(/[^a-zA-Z0-9]/g, '')}`;
    const copy: StrumPattern = { ...p, id, name: `${p.name} (${plural(sources.length, 'version')})` };
    setEdits((e) => clean({ ...e, extraPatterns: [copy, ...(e.extraPatterns ?? []).filter((x) => x.id !== id)] }), { strumPatternId: id });
  };

  return (
    <div className="part">
      <h3>Patterns for this song</h3>
      {song.strumPatterns.length === 0 && <p className="muted">None. Common patterns are offered in the Strumming panel.</p>}
      <ul className="cand-list">
        {song.strumPatterns.map((p) => (
          <li key={p.id} className={p.id === model.pattern.id ? 'current' : ''}>
            <div className="cand-main">
              <strong>{p.name}</strong> <span className="muted small">{p.source.label}{p.bpm ? ` · ${p.bpm} bpm` : ''}</span>
              <StrumPatternView pattern={p} />
            </div>
            <div className="cand-actions">
              {p.id === prefs.strumPatternId || p.id === model.pattern.id ? (
                <span className="muted small">in use</span>
              ) : (
                <button className="btn tiny" onClick={() => setEdits((e) => e, { strumPatternId: p.id })}>Use</button>
              )}
              <button className="btn tiny" onClick={() => remove(p)} title="Hide this pattern for this song">Wrong – remove</button>
            </div>
          </li>
        ))}
      </ul>
      {hidden.size > 0 && (
        <p className="small">
          Removed:{' '}
          {original.strumPatterns
            .filter((p) => hidden.has(p.id))
            .map((p) => (
              <button key={p.id} className="link" onClick={() => restore(p.id)}>{p.name} (restore)</button>
            ))}
        </p>
      )}
      <p className="hint">To change individual strokes, close this and use Edit in the Strumming panel.</p>
      {review && (
        <>
          <h3>Patterns in other versions</h3>
          {review.patterns.length === 0 && <p className="muted">No other version publishes a strumming pattern.</p>}
          <ul className="cand-list">
            {review.patterns.map((c) => (
              <li key={patternSignature(c.value)}>
                <div className="cand-main">
                  <strong>{c.value.name}</strong> {c.value.bpm ? <span className="muted small">{c.value.bpm} bpm · </span> : null}
                  <Sources sources={c.sources} />
                  <StrumPatternView pattern={c.value} />
                </div>
                <div className="cand-actions">
                  {have.has(patternSignature(c.value)) ? (
                    <span className="muted small">already listed</span>
                  ) : (
                    <button className="btn tiny primary" onClick={() => add(c.value, c.sources)}>Add &amp; use</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function KeyPart({ song, model, review, setEdits }: PartProps & { model: SongModel }) {
  const current = parseKey(song.key) ?? model.originalKey;
  const [root, setRoot] = useState(current?.root ?? 0);
  const [minor, setMinor] = useState(current?.minor ?? false);
  const setKey = (k: string) => setEdits((e) => clean({ ...e, key: k }));
  return (
    <div className="part">
      <p>
        Original key: <strong>{formatKey(model.originalKey)}</strong>{' '}
        <span className="muted small">({song.keySource === 'user' ? 'set by you' : song.keySource === 'detected' ? 'detected from chords' : 'from the source'})</span>
      </p>
      <p className="hint">The key labels the song and drives the capo advice. It doesn't move the chords; use Transpose for that.</p>
      <div className="row">
        <select value={root} onChange={(e) => setRoot(Number(e.target.value))} aria-label="Key root">
          {SHARP_NAMES.map((n, i) => (
            <option key={n} value={i}>{formatKey({ root: i, minor })}</option>
          ))}
        </select>
        <select value={minor ? 'minor' : 'major'} onChange={(e) => setMinor(e.target.value === 'minor')} aria-label="Major or minor">
          <option value="major">major</option>
          <option value="minor">minor</option>
        </select>
        <button className="btn small primary" onClick={() => setKey(formatKey({ root, minor }))}>Set key</button>
      </div>
      {review && (
        <>
          <h3>What other versions say</h3>
          <ul className="cand-list">
            {review.keys.map((c) => (
              <li key={c.value} className={c.value === formatKey(model.originalKey) ? 'current' : ''}>
                <div className="cand-main">
                  <strong>{c.value}</strong> <Sources sources={c.sources} />
                </div>
                <div className="cand-actions">
                  {c.value === formatKey(model.originalKey) ? <span className="muted small">in use</span> : <button className="btn tiny primary" onClick={() => setKey(c.value)}>Use</button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TempoPart({ song, review, setEdits }: PartProps) {
  const [bpm, setBpm] = useState(song.tempo.bpm ?? 90);
  const setTempo = (b: number) => setEdits((e) => clean({ ...e, bpm: b }), { bpm: b });
  return (
    <div className="part">
      <p>
        Song tempo: <strong>{song.tempo.bpm ? `${song.tempo.bpm} bpm` : 'unknown'}</strong>
      </p>
      <div className="row">
        <input type="number" min={30} max={260} value={bpm} onChange={(e) => setBpm(Number(e.target.value) || 90)} aria-label="Tempo in bpm" />
        <button className="btn small primary" onClick={() => setTempo(Math.max(30, Math.min(260, bpm)))}>Set tempo</button>
      </div>
      <p className="hint">You can also find it with Tap tempo in the Strumming panel.</p>
      {review && (
        <>
          <h3>What other sources say</h3>
          <ul className="cand-list">
            {review.tempos.map((c) => (
              <li key={c.value} className={c.value === song.tempo.bpm ? 'current' : ''}>
                <div className="cand-main">
                  <strong>{c.value} bpm</strong> <Sources sources={c.sources} />
                </div>
                <div className="cand-actions">
                  {c.value === song.tempo.bpm ? <span className="muted small">in use</span> : <button className="btn tiny primary" onClick={() => setTempo(c.value)}>Use</button>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function TuningPart({ song, review, setEdits }: PartProps) {
  const songTuning = matchTuning(song.tuning.value);
  const [tuningId, setTuningId] = useState(songTuning.id);
  const [capo, setCapo] = useState(song.capo);
  const options = tuningsFor('guitar');
  const apply = (c: number, tuning: { name: string; value: string }) =>
    setEdits((e) => clean({ ...e, capo: c, tuning }), { capo: c, tuningId: matchTuning(tuning.value).id });
  return (
    <div className="part">
      <p>
        The chord sheet is written for <strong>{songTuning.name}</strong> tuning with <strong>{song.capo ? `capo ${song.capo}` : 'no capo'}</strong>.
      </p>
      <p className="hint">
        Fix this if the sheet's capo or tuning is wrong (e.g. the chords only sound right with a capo the author forgot to mention).
        Your own playing capo is set in the Transpose &amp; capo panel.
      </p>
      <div className="row">
        <select value={tuningId} onChange={(e) => setTuningId(e.target.value)} aria-label="Sheet tuning">
          {(options.some((t) => t.id === songTuning.id) ? options : [songTuning, ...options]).map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <select value={capo} onChange={(e) => setCapo(Number(e.target.value))} aria-label="Sheet capo">
          {Array.from({ length: 13 }, (_, i) => (
            <option key={i} value={i}>{i === 0 ? 'No capo' : `Capo ${i}`}</option>
          ))}
        </select>
        <button
          className="btn small primary"
          onClick={() => {
            const t = tuningId === songTuning.id ? songTuning : getTuning(tuningId);
            apply(capo, { name: t.name, value: tuningLabel(t) });
          }}
        >
          Save
        </button>
      </div>
      {review && (
        <>
          <h3>What other versions say</h3>
          <ul className="cand-list">
            {review.setups.map((c) => {
              const same = c.value.capo === song.capo && matchTuning(c.value.tuning.value).id === songTuning.id;
              return (
                <li key={`${c.value.capo}|${c.value.tuning.value}`} className={same ? 'current' : ''}>
                  <div className="cand-main">
                    <strong>
                      {c.value.capo ? `Capo ${c.value.capo}` : 'No capo'} · {c.value.tuning.name}
                    </strong>{' '}
                    <Sources sources={c.sources} />
                  </div>
                  <div className="cand-actions">
                    {same ? <span className="muted small">in use</span> : <button className="btn tiny primary" onClick={() => apply(c.value.capo, c.value.tuning)}>Use</button>}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="hint">Versions disagree on capo when their chords are written in different shapes. To switch to another version's chords, use the Chords tab.</p>
        </>
      )}
    </div>
  );
}
