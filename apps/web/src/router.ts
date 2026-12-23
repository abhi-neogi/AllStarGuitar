import { useEffect, useState } from 'react';

/**
 * Tiny hash router (#/song?url=...). Hash routes work unchanged inside a Capacitor WebView.
 */
export type Route =
  | { name: 'home' }
  | { name: 'song'; url: string; title?: string; artist?: string }
  | { name: 'saved'; id: string }
  | { name: 'library' }
  | { name: 'import'; data?: string }
  | { name: 'settings' };

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const p = new URLSearchParams(query);
  if (path === '/song' && p.get('url'))
    return { name: 'song', url: p.get('url')!, title: p.get('title') ?? undefined, artist: p.get('artist') ?? undefined };
  const saved = /^\/saved\/(.+)$/.exec(path);
  if (saved) return { name: 'saved', id: decodeURIComponent(saved[1]) };
  if (path === '/library') return { name: 'library' };
  if (path === '/settings') return { name: 'settings' };
  if (path === '/import') return { name: 'import', data: p.get('d') ?? undefined };
  return { name: 'home' };
}

export function routeHref(r: Route): string {
  switch (r.name) {
    case 'song': {
      const p = new URLSearchParams({ url: r.url });
      if (r.title) p.set('title', r.title);
      if (r.artist) p.set('artist', r.artist);
      return `#/song?${p}`;
    }
    case 'saved':
      return `#/saved/${encodeURIComponent(r.id)}`;
    case 'library':
      return '#/library';
    case 'import':
      return '#/import';
    case 'settings':
      return '#/settings';
    default:
      return '#/';
  }
}

export function navigate(r: Route, replace = false): void {
  const href = routeHref(r);
  if (replace) history.replaceState(null, '', href);
  else history.pushState(null, '', href);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', on);
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('popstate', on);
    };
  }, []);
  return route;
}
