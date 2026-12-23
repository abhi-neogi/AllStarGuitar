import { describe, expect, it } from 'vitest';
import { cleanAlbum, isGenericArtist, sheetCredits, songKey, splitMovieTitle } from '../src';

describe('credits', () => {
  it('spots placeholder artists', () => {
    for (const a of ['Misc Soundtrack', 'Miscellaneous', 'Mixed Bollywood', 'Bollywood', 'Misc Cartoons', 'Traditional'])
      expect(isGenericArtist(a)).toBe(true);
    for (const a of ['Oasis', 'Arijit Singh', 'The Beatles']) expect(isGenericArtist(a)).toBe(false);
  });
  it('splits movie titles', () => {
    expect(splitMovieTitle('Aashiqui 2 - Tum Hi Ho')).toEqual({ title: 'Tum Hi Ho', album: 'Aashiqui 2' });
    expect(splitMovieTitle('Kal Ho Naa Ho Title Song')).toEqual({ title: 'Kal Ho Naa Ho (Title Song)', album: 'Kal Ho Naa Ho' });
    expect(splitMovieTitle('Channa Mereya').album).toBeNull();
  });
  it('groups versions of the same song', () => {
    expect(songKey('Aashiqui 2 - Tum Hi Ho', 'Misc Soundtrack')).toBe(songKey('Aashiqui 2 - Tum Hi Ho (ver 2)', 'Mixed Bollywood'));
    expect(songKey('Wonderwall', 'Oasis')).toBe(songKey('Wonderwall (acoustic)', 'oasis'));
    expect(songKey('Wonderwall', 'Oasis')).not.toBe(songKey('Wonderwall', 'Ryan Adams'));
  });
  it('reads credits from the sheet header', () => {
    expect(sheetCredits('Song: Tum Hi Ho\nSinger - Arijit Singh\nMovie: Aashiqui 2\n[Verse]')).toEqual({ artist: 'Arijit Singh', album: 'Aashiqui 2' });
  });
  it('cleans album names', () => {
    expect(cleanAlbum('Aashiqui 2 (Original Motion Picture Soundtrack)')).toBe('Aashiqui 2');
  });
});

import { assignGroups, singerCandidates, stripFeatured } from '../src';
describe('grouping by singer', () => {
  it('splits catalogue credits but not band names', () => {
    expect(singerCandidates('Pritam & Rahat Fateh Ali Khan', 'catalog')).toEqual(['Rahat Fateh Ali Khan']);
    expect(singerCandidates('Jatin-Lalit & Kumar Sanu', 'catalog')).toEqual(['Kumar Sanu']);
    expect(singerCandidates('Simon & Garfunkel', 'source')).toEqual(['Simon & Garfunkel']);
    expect(stripFeatured('Calvin Harris feat. Rihanna')).toBe('Calvin Harris');
  });
  it('puts duets under the singer with more songs, once', () => {
    const g = assignGroups([
      { id: '1', candidates: ['Alka Yagnik', 'Arijit Singh'] },
      { id: '2', candidates: ['Arijit Singh'] },
      { id: '3', candidates: ['Arijit Singh'] },
      { id: '4', candidates: ['Alka Yagnik'], override: 'Kumar Sanu' },
    ]);
    expect([...g.values()]).toEqual(['Arijit Singh', 'Arijit Singh', 'Arijit Singh', 'Kumar Sanu']);
  });
});
describe('album clean-up', () => {
  it('drops edition/soundtrack labels', () => {
    expect(cleanAlbum('Aladdin (Special Edition Soundtrack)')).toBe('Aladdin');
    expect(cleanAlbum('Rockstar (Deluxe Version)')).toBe('Rockstar');
    expect(cleanAlbum('Abbey Road (Remastered)')).toBe('Abbey Road');
    expect(cleanAlbum('Kal Ho Naa Ho')).toBe('Kal Ho Naa Ho');
  });
});
