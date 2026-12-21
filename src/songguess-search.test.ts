import { describe, expect, it } from 'vitest';
import type { GuessSong } from './songguess-daily';
import { groupWords, parseQuery, searchGuesses } from './songguess-search';

const groups = [
  { slug: 'muse', name: "μ's" },
  { slug: 'aqours', name: 'Aqours', menuSections: [{ id: 'guilty-kiss', label: 'Guilty Kiss' }, { id: '1st-years', label: '1st Years' }, { id: 'saint-aqours-snow', label: 'Saint Aqours Snow' }] },
  { slug: 'saint-aqours-snow', name: 'Saint Aqours Snow' },
  { slug: 'nijigasaki', name: 'Nijigasaki', menuSections: [{ id: 'qu4rtz', label: 'QU4RTZ' }, { id: 'a-zu-na', label: 'A·ZU·NA' }] },
];
const words = groupWords(groups);
const topGroup = (s: string) => (s === 'saint-aqours-snow' ? 'aqours' : s);
const song = (id: string, name: string, group: string, extra: Partial<GuessSong> = {}): GuessSong =>
  ({ id, name, group, lines: [], ...extra });
const songs = [
  song('twinkle-town', 'Twinkle Town', 'nijigasaki', { subunit: 'qu4rtz', released: '2021-05-26', name_jp: 'Twinkle Town' }),
  song('make-up', 'Make-up session ABC', 'nijigasaki', { subunit: 'qu4rtz', released: '2021-03-24' }),
  song('happy-nyan', 'Happy Nyan! Days', 'nijigasaki', { subunit: 'a-zu-na', released: '2021-04-28' }),
  song('strawberry', 'Strawberry Trapper', 'aqours', { subunit: 'guilty-kiss', released: '2017-01-11' }),
  song('snow-halation', 'Snow halation', 'muse', { released: '2010-12-22', name_jp: 'Snow halation' }),
  song('believe-again', 'Believe again', 'saint-aqours-snow', { released: '2019-03-06' }),
];
const search = (q: string) => searchGuesses(songs, q, { words, topGroup }).map((s) => s.id);

describe('parseQuery', () => {
  it('pulls out group names, years and a /regex/, leaving the title words', () => {
    const q = parseQuery('qu4rtz /^t/ 2021 town', words);
    expect(q.slugs).toEqual(['qu4rtz']);
    expect(q.years).toEqual(['2021']);
    expect(q.regex?.source).toBe('^t');
    expect(q.regex?.flags).toContain('i');
    expect(q.rest).toBe('town');
  });

  it('reads the longest name first, and the short forms people type', () => {
    expect(parseQuery('saint aqours snow', words).slugs).toEqual(['saint-aqours-snow']);
    expect(parseQuery('azuna', words).slugs).toEqual(['a-zu-na']);
    expect(parseQuery('niji', words).slugs).toEqual(['nijigasaki']);
    expect(parseQuery("μ's", words).slugs).toEqual(['muse']);
  });

  it('searches a broken pattern as words', () => {
    const q = parseQuery('/(/', words);
    expect(q.regex).toBeNull();
  });

  it('leaves class years out, since every group has them', () => {
    expect(parseQuery('1st years', words).slugs).toEqual([]);
  });
});

describe('searchGuesses', () => {
  it('ranks plain words by title, as before', () => {
    expect(search('twinkle')[0]).toBe('twinkle-town');
  });

  it('lists a subunit or group A–Z, folding subunits and child groups into the group', () => {
    expect(search('qu4rtz')).toEqual(['make-up', 'twinkle-town']);
    expect(search('nijigasaki')).toEqual(['happy-nyan', 'make-up', 'twinkle-town']);
    expect(search('aqours')).toEqual(['believe-again', 'strawberry']);
  });

  it('takes either of two group names, and narrows by year and title words', () => {
    expect(search('qu4rtz azuna')).toEqual(['happy-nyan', 'make-up', 'twinkle-town']);
    expect(search('nijigasaki 2021 town')).toEqual(['twinkle-town']);
    expect(search('2017')).toEqual(['strawberry']);
  });

  it('matches a regex against the titles', () => {
    expect(search('/^s/')).toEqual(['snow-halation', 'strawberry']);
    expect(search('/halation$/')).toEqual(['snow-halation']);
    expect(search('muse /town/')).toEqual([]);
  });
});
