import type { SourceRef, TempoSource } from '@asg/core';
import { fetchText, TTL } from '../http';
import { slugify } from '../text';
import type { TempoProvider } from './types';

const SOURCE: SourceRef = { id: 'songbpm', label: 'SongBPM', url: 'https://songbpm.com' };

/** Reads tempo from songbpm.com song pages (https://songbpm.com/@artist/title). */
export class SongBpmProvider implements TempoProvider {
  source = SOURCE;

  async lookup(title: string, artist: string): Promise<TempoSource | null> {
    if (!artist) return null;
    const url = `https://songbpm.com/@${slugify(artist)}/${slugify(title)}`;
    const html = await fetchText(url, TTL.page).catch(() => null);
    if (!html) return null;
    const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    const m = /Tempo \(BPM\)\s*(\d{2,3})/.exec(text);
    if (!m) return null;
    const bpm = Number(m[1]);
    if (bpm < 30 || bpm > 300) return null;
    return { source: { ...SOURCE, url }, bpm };
  }
}
