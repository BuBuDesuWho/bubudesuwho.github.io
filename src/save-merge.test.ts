import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALBUM_KEY, changeAlbum, mergeAlbums, parseAlbum } from './album-save';
import { computeDailyStats } from './bubudle-stats';
import { exportProfileDoc, importProfileDoc } from './profile';
import { mergeSaves, type Save } from './save-merge';

const text = (o: unknown): string => JSON.stringify(o);
const album = (o: object): string => text(parseAlbum(text(o)));
const get = <T>(save: Save, key: string): T => JSON.parse(save[key]) as T;

const RUN = (date: string, correct: number) => ({ correct, attempted: 10, total: 10, partial: false, diff: 1, date });
const PLAY = (day: string, song: string, right = true) => [day, song.toUpperCase(), [[[right ? 1 : 2], [1]]], song];
const TRY = (day: string, song: string) => [day, song, [[0, [1], [1], 120]]];

/** Every key the site saves progress under, with something different in each. */
const phone: Save = {
  hist: text([PLAY('9/27/2026', 'old'), PLAY('2026-12-01', 'a', false), PLAY('2026-12-01', 'a'), PLAY('2026-12-01', 'a'), PLAY('2026-12-09', 'b')]),
  'extra:hist': text([PLAY('2026-12-03', 'x')]),
  'first-tries': text([TRY('2026-12-01', 'a'), TRY('2026-12-09', 'b')]),
  'play-cleared': text(['b', 'a']), 'feat-marks': text(['versus:liella']),
  [ALBUM_KEY]: album({ won: ['p1', 'p2', 'p3'], fresh: ['p3'], wear: { girls: { 'muse/1': 'p1' } } }),
  'learn-known': text(['夢', '空']),
  'learn-best': text({ a: 9, b: 4 }),
  'learn-dome': text(['a']), 'learn-dome-sung': text(['a']),
  'learn-cards': text({ 夢: { box: 4, due: '2027-01-20', song: 'a', line: 1 }, 空: { box: 0, due: '2026-12-31', song: 'a', line: 2 } }),
  'learn-view': text({ romaji: false, song: 'a', recent: ['a', 'b'] }),
  'whosings-results': text({ a: { last: RUN('2026-12-02T10:00:00Z', 3), best: RUN('2026-12-01T10:00:00Z', 9) }, b: { last: RUN('2026-12-02T10:00:00Z', 1) } }),
  'bubudle-daily-group:muse-2026-12-01': text({ guesses: ['1'], correct: true, songId: 'a', archive: true }),
  'bubudle-daily-mode:anime-2026-12-02': text({ guesses: ['1', '2', '3', '4'], correct: false, songId: 'b' }),
  'bubudle-daily-mode:anime-2026-12-03': text({ guesses: ['1', '2'], correct: true, songId: 'b' }),
  'bubudle-open': text({ 'group:muse|2026-12-30': { songId: 'a', guesses: ['1'] }, 'group:liella|2026-12-30': { songId: 'l', guesses: ['4'] } }),
  'bubudle-streak': '4',
  'songguess-intro-2026-12-21': text({ songId: 'x', guesses: ['x'], gaveUp: false }),
  'songguess-place-2026-12-21': text({ songId: 'x', guesses: ['y'], gaveUp: false }),
  'songguess-place-2026-12-22': text({ songId: 'x', guesses: ['y', 'x'], gaveUp: false }),
  'songguess-best-intro-all': '12',
  'fav-songs': text(['b', 'a']), 'extra:fav-songs': text(['x']),
  'a-selections': text({ '1/2': [1], '3/4': [2], '5/6': [] , '7/8': [5] }), 'a-checked': text({ '1/2': [1] }),
  theme: 'dark', volume: '0.3', 'favorite-member': text({ group: 'muse', id: 1 }), 'bubudle-daily-scope': 'group:muse',
};
const laptop: Save = {
  hist: text([PLAY('2026-12-01', 'a'), PLAY('2026-12-05', 'c')]),
  'extra:hist': text([PLAY('2026-12-01', 'y')]),
  'first-tries': text([TRY('2026-12-01', 'a'), TRY('2026-12-05', 'c')]),
  'play-cleared': text(['c', 'a']), 'feat-marks': text(['late:muse']),
  [ALBUM_KEY]: album({ won: ['p4', 'p3'], fresh: ['p4'], wear: { girls: { 'muse/1': 'p4' }, outfits: { muse: 'snow' } } }),
  'learn-known': text(['海', '夢']),
  'learn-best': text({ a: 7, c: 10 }),
  'learn-dome': text(['b']), 'learn-dome-sung': text(['a', 'c']),
  // Seen on 25 January, later than the phone's 6 January, though known less well.
  'learn-cards': text({ 夢: { box: 1, due: '2027-01-26', song: 'b', line: 1 }, 海: { box: 2, due: '2027-01-02', song: 'c', line: 0 } }),
  'learn-view': text({ romaji: true, song: 'c', recent: ['c', 'a'] }),
  'whosings-results': text({ a: { last: RUN('2026-12-04T10:00:00Z', 5), best: RUN('2026-12-04T10:00:00Z', 5) }, c: { last: RUN('2026-12-04T10:00:00Z', 2) } }),
  'bubudle-daily-group:muse-2026-12-01': text({ guesses: ['1', '2', '3', '4'], correct: false, songId: 'a' }),
  'bubudle-daily-mode:anime-2026-12-02': text({ guesses: ['4'], correct: true, songId: 'b' }),
  'bubudle-daily-mode:anime-2026-12-03': text({ guesses: ['1'], correct: true, songId: 'b' }),
  'bubudle-daily-group:aqours-2026-12-03': text({ guesses: ['1'], correct: true, songId: 'q' }),
  'bubudle-open': text({ 'group:muse|2026-12-30': { songId: 'a', guesses: ['2', '3'] } }),
  'bubudle-streak': '11',
  'songguess-intro-2026-12-21': text({ songId: 'x', guesses: ['y', 'z', 'w', 'v'], gaveUp: false }),
  'songguess-place-2026-12-21': text({ songId: 'x', guesses: [], gaveUp: true }),
  'songguess-place-2026-12-22': text({ songId: 'x', guesses: ['y'], gaveUp: false }),
  'songguess-best-intro-all': '3', 'songguess-best-place-muse': '5',
  'fav-songs': text(['c', 'a']), 'extra:fav-songs': text(['y']),
  'a-selections': text({ '1/2': [], '3/4': [3], '5/6': [4], '7/8': [6] }), 'a-checked': text({ '3/4': [3] }),
  'c-selections': text({ '1/2': [1] }),
  theme: 'light', palette: 'official', volume: '0.8', 'favorite-member': text({ group: 'aqours', id: 2 }), 'bubudle-daily-scope': 'mode:anime',
};
const SETTINGS = ['theme', 'palette', 'volume', 'favorite-member', 'bubudle-daily-scope', 'learn-view'];

describe('two saves together', () => {
  const both = mergeSaves(phone, laptop);
  const flipped = mergeSaves(laptop, phone);

  it('come out the same whichever is first, settings and clothes aside', () => {
    const plain = (s: Save) => Object.fromEntries(Object.entries(s).filter(([k]) => !SETTINGS.includes(k))
      .map(([k, v]) => [k, k === ALBUM_KEY ? text({ ...parseAlbum(v), wear: null }) : v]));
    expect(plain(both)).toEqual(plain(flipped));
  });
  it('change nothing when merged again, with either or with themselves', () => {
    for (const s of [both, flipped]) for (const again of [phone, laptop, s]) {
      const twice = mergeSaves(s, again);
      for (const key of Object.keys(s)) expect(twice[key], key).toBe(s[key]);
      expect(Object.keys(twice)).toHaveLength(Object.keys(s).length);
    }
    expect(mergeSaves(phone, {})).toEqual(phone);
    expect(mergeSaves({}, phone)).toEqual(phone);
  });
  it('leave the two they came from alone', () => {
    const before = text([phone, laptop]);
    mergeSaves(phone, laptop);
    expect(text([phone, laptop])).toBe(before);
  });

  it('history: every play once, in play order, with a repeated play kept', () => {
    const days = get<[string, string, unknown, string][]>(both, 'hist').map((r) => `${r[0]} ${r[3]}`);
    expect(days).toEqual(['9/27/2026 old', '2026-12-01 a', '2026-12-01 a', '2026-12-01 a', '2026-12-05 c', '2026-12-09 b']);
    expect(get<string[][]>(both, 'extra:hist').map((r) => r[3])).toEqual(['y', 'x']);
  });
  it('first tries: every play once, in play order', () => {
    expect(get<string[][]>(both, 'first-tries').map((r) => r[1])).toEqual(['a', 'c', 'b']);
  });
  it('pictures, known words, cleared songs and favourites: all of both', () => {
    expect(parseAlbum(both[ALBUM_KEY]).won).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(get(both, 'feat-marks')).toEqual(['late:muse', 'versus:liella']);
    expect(parseAlbum(both[ALBUM_KEY]).fresh).toEqual(['p4']);
    expect(new Set(get<string[]>(both, 'learn-known'))).toEqual(new Set(['夢', '空', '海']));
    expect(get(both, 'play-cleared')).toEqual(['a', 'b', 'c']);
    expect(get(both, 'learn-dome')).toEqual(['a', 'b']);
    expect(get(both, 'learn-dome-sung')).toEqual(['a', 'c']);
    expect(get(both, 'fav-songs')).toEqual(['a', 'b', 'c']);
    expect(get(both, 'extra:fav-songs')).toEqual(['x', 'y']);
  });
  it('cards: the one reviewed last', () => {
    expect(get(both, 'learn-cards')).toMatchObject({ 夢: { box: 1, song: 'b' }, 空: { box: 0 }, 海: { box: 2 } });
  });
  it('best rounds, best runs and the running streak: the higher', () => {
    expect(get(both, 'learn-best')).toEqual({ a: 9, b: 4, c: 10 });
    expect([both['songguess-best-intro-all'], both['songguess-best-place-muse'], both['bubudle-streak']]).toEqual(['12', '5', '11']);
  });
  it('Live: the latest run and the best one', () => {
    expect(get(both, 'whosings-results')).toMatchObject({ a: { last: { correct: 5 }, best: { correct: 9 } }, b: { last: { correct: 1 } }, c: { last: { correct: 2 } } });
  });
  it('Bubudle days: a win is never lost, and every day is there', () => {
    expect(get(both, 'bubudle-daily-group:muse-2026-12-01')).toMatchObject({ correct: true });
    expect(get(both, 'bubudle-daily-mode:anime-2026-12-02')).toMatchObject({ correct: true });
    expect(get(both, 'bubudle-daily-mode:anime-2026-12-03')).toMatchObject({ correct: true, guesses: ['1'] });
    expect(get(both, 'bubudle-daily-group:aqours-2026-12-03')).toMatchObject({ correct: true });
    expect(get(both, 'bubudle-open')).toEqual({ 'group:muse|2026-12-30': { songId: 'a', guesses: ['2', '3'] }, 'group:liella|2026-12-30': { songId: 'l', guesses: ['4'] } });
  });
  it('daily streaks: worked out from the days of both', () => {
    const day = (d: string) => ({ [`bubudle-daily-group:muse-2026-12-${d}`]: text({ guesses: ['1'], correct: true, songId: 'a' }) });
    const merged = mergeSaves({ ...day('10'), ...day('12') }, { ...day('11'), ...day('13') });
    const days = Object.entries(merged).map(([k, v]) => ({ date: k.slice(-10), result: JSON.parse(v) }));
    expect(computeDailyStats(days, '2026-12-13')).toMatchObject({ currentStreak: 4, maxStreak: 4 });
  });
  it('Utadle days: won, then finished, then furthest along', () => {
    expect(get(both, 'songguess-intro-2026-12-21')).toMatchObject({ guesses: ['x'] });
    expect(get(both, 'songguess-place-2026-12-21')).toMatchObject({ gaveUp: true });
    expect(get(both, 'songguess-place-2026-12-22')).toMatchObject({ guesses: ['y', 'x'] });
  });
  it('a song’s picks: each line either has, checked ones first, then the side with more filled in', () => {
    expect(get(both, 'a-selections')).toEqual({ '1/2': [1], '3/4': [3], '5/6': [4], '7/8': [6] });
    expect(get(both, 'a-checked')).toEqual({ '1/2': [1], '3/4': [3] });
    expect(get(both, 'c-selections')).toEqual({ '1/2': [1] });
  });
  it('settings: this browser’s own, and the other’s where it has none', () => {
    expect(both).toMatchObject({ theme: 'dark', volume: '0.3', palette: 'official', 'bubudle-daily-scope': 'group:muse' });
    expect(get(both, 'favorite-member')).toEqual({ group: 'muse', id: 1, others: [{ group: 'aqours', id: 2 }] });
    expect(parseAlbum(both[ALBUM_KEY]).wear).toEqual({ girls: { 'muse/1': 'p1' }, outfits: { muse: 'snow' }, songs: {} });
    expect(get(both, 'learn-view')).toEqual({ romaji: false, song: 'a', recent: ['a', 'b', 'c'] });
  });
  it('every progress key above has a rule of its own', () => {
    // A key without one keeps this browser's value, which for progress would be a loss.
    const same = Object.keys(phone).filter((k) => k in laptop && both[k] === phone[k] && flipped[k] === laptop[k]);
    expect(same.sort()).toEqual(SETTINGS.filter((k) => k in phone && k !== 'learn-view' && k !== 'favorite-member').sort());
  });
  it.each(['nonsense', 'null', '7', '[]', '{}', '{"won":7}'])('nothing is lost to a value that can’t be read: %s', (bad) => {
    const broken = Object.fromEntries(Object.keys(phone).filter((k) => !SETTINGS.includes(k) && !k.endsWith('hist')).map((k) => [k, bad]));
    const s = mergeSaves(phone, broken);
    expect(parseAlbum(s[ALBUM_KEY]).won).toEqual(['p1', 'p2', 'p3']);
    expect(get<string[]>(s, 'learn-known').sort()).toEqual(['夢', '空'].sort());
    expect(get(s, 'learn-best')).toMatchObject({ a: 9, b: 4 });
    for (const k of Object.keys(phone).filter((k) => /^(bubudle-daily-.*\d|songguess-(intro|place))/.test(k))) expect(s[k], k).toBe(phone[k]);
    expect(get(s, 'a-selections')).toMatchObject({ '1/2': [1], '3/4': [2] });
  });
});

describe('the album in this browser', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
      get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
    });
  });
  const load = () => parseAlbum(store.get(ALBUM_KEY));

  it('keeps what two open tabs each win', () => {
    let [one, two] = [load(), load()];
    one = changeAlbum(one, (a) => { a.won.push('p1'); a.fresh.push('p1'); });
    two = changeAlbum(two, (a) => { a.won.push('p2'); a.wear.girls['muse/1'] = 'p2'; });
    one = changeAlbum(one, (a) => { a.fresh = []; });
    expect(load()).toMatchObject({ won: ['p1', 'p2'], fresh: [], wear: { girls: { 'muse/1': 'p2' } } });
    expect([one.won, two.won]).toEqual([['p1', 'p2'], ['p1', 'p2']]);
  });
  it('is still there for the tab when the browser saves nothing', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() { throw new Error('full'); } });
    const a = changeAlbum(parseAlbum(null), (x) => { x.won.push('p1'); });
    expect(changeAlbum(a, () => {}).won).toEqual(['p1']);
  });
  it('travels in a backup and adds to what is there', () => {
    for (const [k, v] of Object.entries(phone)) store.set(k, v);
    const doc = exportProfileDoc('anime');
    expect(doc.data).toEqual(phone);
    store.clear();
    for (const [k, v] of Object.entries(laptop)) store.set(k, v);
    expect(importProfileDoc(doc)).toMatchObject({ picturesAdded: 2, histAdded: 4, histSkipped: 1 });
    expect(new Set(load().won)).toEqual(new Set(['p1', 'p2', 'p3', 'p4']));
    expect(importProfileDoc(doc)).toMatchObject({ picturesAdded: 0, histAdded: 0 });
  });
  it('writes nothing from a file that does not fit', () => {
    store.set(ALBUM_KEY, phone[ALBUM_KEY]);
    expect(() => importProfileDoc({ kind: 'bubudesuwho-profile', data: { theme: 'dark', hist: text([['d', 'A', [], 7]]) } })).toThrow('Bad hist entry shape.');
    expect([...store.keys()]).toEqual([ALBUM_KEY]);
  });
  it('knows nothing it was not told', () => { expect(mergeAlbums(parseAlbum(null), parseAlbum(null))).toEqual(parseAlbum(null)); });
});
