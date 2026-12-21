import { describe, expect, it } from 'vitest';
import type { SearchFields } from './menu-discovery';
import type { GuessSong } from './songguess-daily';
import { guessFields, searchGuesses } from './songguess-search';

const song = (id: string, name: string, extra: Partial<GuessSong> = {}): GuessSong => ({ id, name, group: 'nijigasaki', lines: [], ...extra });
const songs: [GuessSong, string[]][] = [
  [song('twinkle-town', 'Twinkle Town', { released: '2021-05-26' }), ['QU4RTZ', 'Nijigasaki', 'niji', 'Kanata', 'Emma', 'Rina', 'Kasumi']],
  [song('make-up', 'Make-up session ABC', { released: '2021-03-24' }), ['QU4RTZ', 'Nijigasaki', 'niji']],
  [song('happy-nyan', 'Happy Nyan! Days', { released: '2021-04-28' }), ['A·ZU·NA', 'Nijigasaki', 'niji']],
  [song('strawberry', 'Strawberry Trapper', { group: 'aqours', released: '2017-01-11' }), ['Guilty Kiss', 'Aqours']],
  [song('kanata-song', 'Kanata Lullaby', { group: 'muse', released: '2015-01-01' }), ["μ's"]],
];
const fields = new Map<string, SearchFields>(songs.map(([s, who]) => [s.id, guessFields(s, who)]));
const all = songs.map(([s]) => s);
const search = (q: string) => searchGuesses(all, q, fields).map((s) => s.id);

describe('searchGuesses', () => {
  it('ranks titles as before', () => {
    expect(search('twinkle')[0]).toBe('twinkle-town');
  });

  it('finds songs by a group or unit, from part of its name', () => {
    expect(search('qu4').sort()).toEqual(['make-up', 'twinkle-town']);
    expect(search('quartz')).toEqual([]);
    expect(search('azuna')).toEqual(['happy-nyan']);
    expect(search('guilty')).toEqual(['strawberry']);
    expect(search('niji').sort()).toEqual(['happy-nyan', 'make-up', 'twinkle-town']);
  });

  it('narrows with more words: a unit and a title word, or a year', () => {
    expect(search('qu4rtz town')).toEqual(['twinkle-town']);
    expect(search('aqours 2017')).toEqual(['strawberry']);
  });

  it('puts a title match ahead of a singer match', () => {
    expect(search('kanata')).toEqual(['kanata-song', 'twinkle-town']);
  });
});
