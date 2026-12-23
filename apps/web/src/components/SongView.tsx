import { applySongEdits, editedParts, type SearchQuery, type SearchResultItem, type Song, type SongEdits, type SongPart, type SongPrefs, type TimedChord } from '@asg/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { library } from '../library';
import { type PlanChord, strumPlayer } from '../audio/strumPlayer';
import { SCROLL_SPEEDS, useAutoScroll } from '../hooks/useAutoScroll';
import { buildPlan, chordNotes, type PlanRequest } from '../model/playback';
import { buildSongModel, defaultPrefs } from '../model/songModel';
import { deviceStorage } from '../platform/storage';
import { acquireWakeLock, releaseWakeLock } from '../platform/wakeLock';
import { navigate } from '../router';
import { ChordSheet } from './ChordSheet';
import { ChordsPanel } from './ChordsPanel';
import { KeyCapoPanel } from './KeyCapoPanel';
import { type PlayFlags, PlayBarsPanel } from './PlayBarsPanel';
import { SongHeader } from './SongHeader';
import { StrumPanel } from './StrumPanel';
import { TapAlong } from './TapAlong';
import { type EditsUpdater, ReviewDialog } from './ReviewDialog';

export type SongSource = { kind: 'url'; url: string; query: SearchQuery | null } | { kind: 'saved'; id: string };

interface Loaded {
  song: Song;
  prefs: SongPrefs;
  savedId: string | null;
  edits: SongEdits;
  query: SearchQuery | null;
}

interface PlayState {
  mode: 'bars' | 'preview';
  bar: number;
  slot: number;
  chord: PlanChord | null;
  totalBars: number;
}

export function SongView({ source }: { source: SongSource }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMsg, setLoadingMsg] = useState('Finding the best chords…');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    (async () => {
      try {
        if (source.kind === 'saved') {
          const s = await library.get(source.id);
          if (!cancelled) setData({ song: s.song, prefs: { ...defaultPrefs(s.song), ...s.prefs }, savedId: s.id, query: s.query, edits: s.edits ?? {} });
          return;
        }
        setLoadingMsg('Fetching chords, strumming and tempo…');
        const [song, saved0] = await Promise.all([api.song(source.url), library.list().catch(() => [])]);
        const existing = saved0.find((l) => l.songId === song.id);
        if (existing) {
          const saved = await library.get(existing.id).catch(() => null);
          if (saved && !cancelled) {
            setData({ song, prefs: { ...defaultPrefs(song), ...saved.prefs }, savedId: saved.id, query: saved.query, edits: saved.edits ?? {} });
            return;
          }
        }
        if (!cancelled) setData({ song, prefs: defaultPrefs(song), savedId: null, query: source.query, edits: {} });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source.kind === 'saved' ? source.id : source.url]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    return (
      <div className="page-msg error">
        <p>{error}</p>
        <button className="btn" onClick={() => navigate({ name: 'home' })}>Back to search</button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page-msg">
        <div className="spinner" aria-hidden />
        <p>{loadingMsg}</p>
      </div>
    );
  }
  return <LoadedSong key={data.song.id} initial={data} fromSearch={source.kind === 'url'} />;
}

function LoadedSong({ initial, fromSearch }: { initial: Loaded; fromSearch: boolean }) {
  const { song: original, query } = initial;
  const [edits, setEditsState] = useState<SongEdits>(initial.edits);
  const [reviewPart, setReviewPart] = useState<SongPart | null>(null);
  // The song as shown: fetched data with the user's corrections on top.
  const song = useMemo(() => applySongEdits(original, edits), [original, edits]);
  const [prefs, setPrefs] = useState<SongPrefs>(initial.prefs);
  const [savedId, setSavedId] = useState<string | null>(initial.savedId);
  const [promptState, setPromptState] = useState<'ask' | 'no' | 'saving' | 'done' | 'hidden'>(
    fromSearch && !initial.savedId ? 'ask' : 'hidden',
  );
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [focusChord, setFocusChord] = useState<string | null>(null);
  const [play, setPlay] = useState<PlayState | null>(null);
  const [showTiming, setShowTimingState] = useState(() => deviceStorage.get('showTiming', false));
  const setShowTiming = useCallback((v: boolean) => {
    setShowTimingState(v);
    deviceStorage.set('showTiming', v);
  }, []);
  const [tapSection, setTapSection] = useState<number | null>(null);
  const [tapCurrent, setTapCurrent] = useState<TimedChord | null>(null);
  const setBeats = useCallback((id: string, beats: number | null) => {
    setPrefs((p) => {
      const next = { ...(p.chordBeats ?? {}) };
      if (beats === null) delete next[id];
      else next[id] = beats;
      return { ...p, chordBeats: next };
    });
  }, []);
  const [saveError, setSaveError] = useState<string | null>(null);

  const model = useMemo(() => buildSongModel(song, prefs), [song, prefs]);
  const update = useCallback((patch: Partial<SongPrefs>) => setPrefs((p) => ({ ...p, ...patch })), []);
  const setEdits: EditsUpdater = useCallback((fn, prefsPatch) => {
    setEditsState(fn);
    if (prefsPatch) setPrefs((p) => ({ ...p, ...prefsPatch }));
  }, []);

  // Saved songs remember your settings automatically.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    if (!savedId) return;
    const t = window.setTimeout(() => void library.update(savedId, { prefs, edits }).catch(() => undefined), 700);
    return () => window.clearTimeout(t);
  }, [prefs, edits, savedId]);

  useAutoScroll(scrolling, prefs.scrollSpeed, () => setScrolling(false));

  // Keep the live tempo in sync with the slider while playing.
  useEffect(() => strumPlayer.setBpm(model.bpm), [model.bpm]);
  useEffect(() => () => strumPlayer.stop(), []);

  // Space toggles auto-scroll (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(tag)) {
        e.preventDefault();
        setScrolling((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const stop = useCallback(() => {
    strumPlayer.stop();
    setPlay(null);
    void releaseWakeLock();
  }, []);

  const timbre = prefs.instrument;

  const startBars = (req: PlanRequest, flags: PlayFlags) => {
    const plan = buildPlan(model, prefs, req);
    if (!plan.length) return;
    void acquireWakeLock();
    setPlay({ mode: 'bars', bar: -1, slot: 0, chord: null, totalBars: plan.length });
    void strumPlayer.start({
      bars: plan,
      pattern: model.pattern,
      bpm: model.bpm,
      timbre,
      countIn: flags.countIn,
      metronome: flags.metronome,
      loop: flags.loop,
      sound: flags.sound,
      onTick: (bar, slot, chord) => setPlay((p) => (p ? { ...p, bar, slot, chord } : p)),
      onEnd: () => {
        setPlay(null);
        void releaseWakeLock();
      },
    });
  };

  const preview = () => {
    const chord = focusChord && model.chords.includes(focusChord) ? focusChord : model.chords[0];
    if (!chord) return;
    const notes = chordNotes(model, prefs, chord);
    const bars = Math.max(1, Math.ceil(model.pattern.strokes.length / ((model.pattern.subdivision / 4) * model.pattern.beatsPerBar)));
    setPlay({ mode: 'preview', bar: 0, slot: 0, chord: null, totalBars: bars * 2 });
    void strumPlayer.start({
      bars: Array.from({ length: bars * 2 }, () => ({ chords: [{ name: chord, notes, fromSlot: 0 }] })),
      pattern: model.pattern,
      bpm: model.bpm,
      timbre,
      countIn: false,
      metronome: false,
      loop: false,
      onTick: (bar, slot, c) => setPlay((p) => (p ? { ...p, bar, slot, chord: c } : p)),
      onEnd: () => setPlay(null),
    });
  };

  const save = async () => {
    setPromptState('saving');
    setSaveError(null);
    try {
      const s = await library.save(original, prefs, query, edits);
      setSavedId(s.id);
      setPromptState('done');
      window.setTimeout(() => setPromptState('hidden'), 2500);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setPromptState('ask');
    }
  };

  const pickVersion = (v: SearchResultItem) => {
    setVersionsOpen(false);
    navigate({ name: 'song', url: v.url, title: query?.title, artist: query?.artist });
  };

  const onChordClick = useCallback((c: string) => {
    setFocusChord(c);
    document.querySelector(`.chord-cell[data-chord="${CSS.escape(c)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  const startTapAlong = (section: number) => {
    stop();
    setScrolling(false);
    setTapSection(section);
  };
  const endTapAlong = (beats: Record<string, number> | null) => {
    if (beats) {
      setPrefs((p) => ({ ...p, chordBeats: { ...(p.chordBeats ?? {}), ...beats } }));
      setShowTiming(true);
    }
    setTapSection(null);
    setTapCurrent(null);
  };

  const activeLine =
    tapSection !== null ? tapCurrent?.line ?? null : play?.mode === 'bars' && play.bar >= 0 ? play.chord?.line ?? null : null;
  const activeName = play?.chord?.name ?? null;
  const status =
    play?.mode === 'bars'
      ? play.bar < 0
        ? 'Count-in…'
        : `Bar ${play.bar + 1}/${play.totalBars} · ${activeName ?? ''}`
      : null;

  return (
    <div className="song-page">
      <SongHeader
        song={song}
        model={model}
        saved={!!savedId}
        versionsOpen={versionsOpen}
        setVersionsOpen={setVersionsOpen}
        onPickVersion={pickVersion}
        edited={editedParts(edits)}
        onReview={setReviewPart}
      />

      <div className="song-layout">
        <div className="song-main">
          <KeyCapoPanel song={song} model={model} prefs={prefs} update={update} />
          <ChordSheet
            model={model}
            fontScale={prefs.fontScale}
            activeLine={activeLine}
            activeId={tapSection !== null ? tapCurrent?.id ?? null : play?.mode === 'bars' ? play.chord?.id ?? null : null}
            showTiming={showTiming}
            onSetBeats={setBeats}
            onChordClick={onChordClick}
          />
        </div>
        <aside className="song-side">
          <ChordsPanel model={model} prefs={prefs} update={update} activeChord={activeName} focusChord={focusChord} />
          <StrumPanel
            song={song}
            model={model}
            prefs={prefs}
            update={update}
            playing={play?.mode === 'preview'}
            activeBar={play ? play.bar : null}
            activeSlot={play ? play.slot : null}
            onPreview={preview}
            onStop={stop}
            onReview={() => setReviewPart('strumming')}
          />
          <PlayBarsPanel
            model={model}
            playing={play?.mode === 'bars'}
            status={status}
            showTiming={showTiming}
            setShowTiming={setShowTiming}
            editedCount={Object.keys(prefs.chordBeats ?? {}).length}
            onResetTiming={() => update({ chordBeats: {} })}
            onTapAlong={startTapAlong}
            onPlay={startBars}
            onStop={stop}
          />
        </aside>
      </div>

      {promptState !== 'hidden' && tapSection === null && (
        <div className="save-prompt" role="dialog" aria-live="polite" aria-label="Save this result">
          {promptState === 'ask' || promptState === 'saving' ? (
            <>
              <span>Happy with this result?</span>
              <button className="btn primary small" onClick={save} disabled={promptState === 'saving'}>
                {promptState === 'saving' ? 'Saving…' : 'Yes, save it'}
              </button>
              <button
                className="btn small"
                onClick={() => {
                  setPromptState('no');
                  setVersionsOpen(song.alternatives.length > 0);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                No
              </button>
              {saveError && <span className="error small">{saveError}</span>}
            </>
          ) : promptState === 'no' ? (
            <>
              <span>
                {song.alternatives.length
                  ? 'Try another version from the list above, or search again.'
                  : 'Try searching again with a different title or artist.'}
              </span>
              <button className="btn small" onClick={() => navigate({ name: 'home' })}>New search</button>
              <button className="btn small" onClick={() => setPromptState('ask')}>Actually, save it</button>
            </>
          ) : (
            <span>Saved to your library ✓</span>
          )}
          <button className="close" aria-label="Dismiss" onClick={() => setPromptState('hidden')}>×</button>
        </div>
      )}

      {reviewPart && (
        <ReviewDialog
          original={original}
          song={song}
          edits={edits}
          prefs={prefs}
          model={model}
          part={reviewPart}
          setPart={setReviewPart}
          setEdits={setEdits}
          onClose={() => setReviewPart(null)}
        />
      )}

      {tapSection !== null && (
        <TapAlong
          model={model}
          startSection={tapSection}
          onCurrent={setTapCurrent}
          onFinish={(beats) => endTapAlong(beats)}
          onCancel={() => endTapAlong(null)}
        />
      )}

      <div className="transport" role="toolbar" aria-label="Playback controls" hidden={tapSection !== null}>
        <button className={`btn ${scrolling ? 'primary' : ''}`} onClick={() => setScrolling((s) => !s)} title="Space">
          {scrolling ? '⏸ Pause scroll' : '▶ Auto-scroll'}
        </button>
        <div className="stepper compact" aria-label="Scroll speed">
          <button onClick={() => update({ scrollSpeed: Math.max(1, prefs.scrollSpeed - 1) })} aria-label="Slower scroll">−</button>
          <span className="value" title={`${SCROLL_SPEEDS[prefs.scrollSpeed]} px/s`}>Speed {prefs.scrollSpeed}</span>
          <button onClick={() => update({ scrollSpeed: Math.min(10, prefs.scrollSpeed + 1) })} aria-label="Faster scroll">+</button>
        </div>
        <div className="stepper compact" aria-label="Text size">
          <button onClick={() => update({ fontScale: Math.max(0.7, +(prefs.fontScale - 0.1).toFixed(2)) })} aria-label="Smaller text">A−</button>
          <button onClick={() => update({ fontScale: Math.min(1.8, +(prefs.fontScale + 0.1).toFixed(2)) })} aria-label="Larger text">A+</button>
        </div>
        {play && (
          <button className="btn" onClick={stop}>■ Stop audio</button>
        )}
      </div>
    </div>
  );
}
