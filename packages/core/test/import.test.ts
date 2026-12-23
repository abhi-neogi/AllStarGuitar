import { describe, expect, it } from 'vitest';
import { candidatesFromBookmarklet, extractUgTabs } from '../src';

describe('import', () => {
  it('extracts and classifies pasted links', () => {
    const text = `Here are my songs:
https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-39144
https://tabs.ultimate-guitar.com/tab/eagles/hotel-california-chords-46190, and
https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-39144 (dupe)
https://tabs.ultimate-guitar.com/tab/metallica/one-guitar-pro-224
https://tabs.ultimate-guitar.com/tab/israel-kamakawiwoole/somewhere-over-the-rainbow-ukulele-chords-1045123
https://tabs.ultimate-guitar.com/tab/led-zeppelin/stairway-to-heaven-tabs-9488
https://www.example.com/tab/x-1`;
    const c = extractUgTabs(text);
    expect(c.map((x) => x.tabId)).toEqual(['39144', '46190', '224', '1045123', '9488']);
    expect(c[0]).toMatchObject({ title: 'Wonderwall', artist: 'Oasis', kind: 'chords', importable: true });
    expect(c[2]).toMatchObject({ kind: 'pro', importable: false });
    expect(c[3]).toMatchObject({ kind: 'ukulele', title: 'Somewhere Over The Rainbow' });
    expect(c[4]).toMatchObject({ kind: 'tab', importable: true });
  });

  it('reads names from an embedded UG data store', () => {
    const store = JSON.stringify({ store: { page: { data: { list: [{ tab_url: 'https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-39144', song_name: 'Wonderwall', artist_name: 'Oasis', type: 'Chords' }] } } } });
    const html = `<div class="js-store" data-content="${store.replace(/"/g, '&quot;')}"></div>`;
    expect(extractUgTabs(html)).toEqual([expect.objectContaining({ tabId: '39144', title: 'Wonderwall', kind: 'chords' })]);
  });

  it('accepts bookmarklet data', () => {
    const c = candidatesFromBookmarklet([
      { u: 'https://tabs.ultimate-guitar.com/tab/oasis/wonderwall-chords-39144', t: 'Wonderwall', a: 'Oasis' },
      { u: 'https://www.ultimate-guitar.com/pro/?artist=Oasis&song=wonderwall&tab_id=1910851' },
      { u: 'https://www.ultimate-guitar.com/artist/oasis_734' },
    ]);
    expect(c.map((x) => [x.tabId, x.importable])).toEqual([['39144', true], ['1910851', false]]);
  });
});
