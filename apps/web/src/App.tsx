import { useEffect, useRef } from 'react';
import { SearchForm } from './components/SearchForm';
import { LibraryList } from './components/LibraryList';
import { LibraryView } from './components/LibraryView';
import { SongView } from './components/SongView';
import { ImportView } from './components/ImportView';
import { SettingsView } from './components/SettingsView';
import { useRoute } from './router';

/** Publishes the header's real height as --header-h, so sticky elements sit right below it on any screen. */
function useHeaderHeight() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}

export function App() {
  const route = useRoute();
  const headerRef = useHeaderHeight();
  return (
    <>
      <header className="app-header" ref={headerRef}>
        <a className="logo" href="#/">
          <span aria-hidden>🎸</span> AllStar<strong>Guitar</strong>
        </a>
        {route.name !== 'home' && (
          <SearchForm compact key={route.name === 'song' ? route.url : route.name} initialTitle={route.name === 'song' ? route.title : ''} initialArtist={route.name === 'song' ? route.artist : ''} />
        )}
        <nav>
          <a href="#/import" className={route.name === 'import' ? 'active' : ''}>Import</a>
          <a href="#/library" className={route.name === 'library' ? 'active' : ''}>Library</a>
          <a href="#/settings" className={route.name === 'settings' ? 'active' : ''} aria-label="Settings" title="Settings">⚙</a>
        </nav>
      </header>
      <main className="app-main">
        {route.name === 'home' && (
          <div className="home">
            <section className="hero">
              <h1>Find the best chords for any song</h1>
              <p className="muted">
                Enter a song and an artist or movie. We pick the highest-rated chord sheet and add diagrams, capo help,
                strumming and tempo.
              </p>
              <SearchForm />
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>Your saved songs</h2>
              </div>
              <LibraryList limit={8} />
            </section>
          </div>
        )}
        {route.name === 'song' && (
          <SongView source={{ kind: 'url', url: route.url, query: route.title ? { title: route.title, artist: route.artist } : null }} />
        )}
        {route.name === 'saved' && <SongView source={{ kind: 'saved', id: route.id }} />}
        {route.name === 'import' && <ImportView data={route.data} />}
        {route.name === 'settings' && <SettingsView />}
        {route.name === 'library' && (
          <LibraryView />
        )}
      </main>
    </>
  );
}
