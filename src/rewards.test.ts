import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playResolver } from './hist';
import { prizes } from './learn/prizes';
import { clearedSongs, countFor, due, GAMES, perGroup, stepsAt } from './rewards';
import type { HistRecord } from './storage';
import { starting, type Looks, type Song } from './wardrobe';

const json = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T;
const looks = json<Record<string, Looks>>('src/outfits.json');
const parents: Record<string, string> = { 'saint-aqours-snow': 'aqours', 'aqours-miku': 'aqours' };
const home = (songs: Song[]): Song[] => songs.map((s) => ({ ...s, group: parents[s.group] ?? s.group }));
const learn = home(json<Song[]>('learn-data/songs.json'));
const ids = (group: string): number[] => Object.keys(looks[group].pictures).map(Number);
const made = (group: string, n: number, who = (_: number) => ids(group)): Song[] =>
  Array.from({ length: n }, (_, i) => ({ id: `made-up-${group}-${i}`, group, singers: who(i) }));

const LIBRARIES: [string, Song[]][] = [
  ['today’s songs', learn],
  ['26 more, half µ’s and half Aqours', [...learn, ...made('muse', 13), ...made('aqours', 13)]],
  ['more solos and duets', [...learn, ...made('muse', 9, (i) => [i + 1]), ...made('liella', 11, (i) => [i + 1, (i + 1) % 11 + 1]), ...made('nijigasaki', 12, (i) => [i + 1])]],
  ['hundreds more of each', [...learn, ...Object.keys(looks).flatMap((g) => made(g, 300))]],
  ['songs with nobody listed yet', [...learn, ...made('muse', 5, () => [])]],
];

describe('where pictures come from', () => {
  it.each(LIBRARIES)('every picture has exactly one source with %s', (_, songs) => {
    const sources = [
      ...Object.values(looks).flatMap((l) => [...starting(l), ...GAMES.flatMap((g) => l.games[g])]),
      ...[...prizes(looks, songs).values()].flat(2),
    ];
    const all = Object.values(looks).flatMap((l) => Object.values(l.pictures).flat());
    expect(all).toHaveLength(789);
    expect([...sources].sort()).toEqual([...all].sort());
  });
  it('the split is as many as planned', () => {
    const n = (pics: (l: Looks) => string[]) => Object.fromEntries(Object.entries(looks).map(([g, l]) => [g, pics(l).length]));
    expect(n((l) => l.games.play)).toEqual({ muse: 50, aqours: 36, nijigasaki: 38, liella: 53 });
    expect(n((l) => l.games.bubudle)).toEqual({ muse: 26, aqours: 18, nijigasaki: 24, liella: 27 });
    expect(n((l) => l.games.utadle)).toEqual({ muse: 18, aqours: 14, nijigasaki: 12, liella: 18 });
    expect([...prizes(looks, learn).values()].flat(2)).toHaveLength(375);
  });
  it('Bubudle and Utadle give whole outfits, one after the other', () => {
    for (const l of Object.values(looks)) for (const game of ['bubudle', 'utadle'] as const) {
      let rest = l.games[game];
      while (rest.length) {
        const outfit = Object.values(l.sets.find((o) => Object.values(o.wear).includes(rest[0]))!.wear);
        expect(rest.slice(0, outfit.length)).toEqual(outfit);
        rest = rest.slice(outfit.length);
      }
    }
  });
  it('a group has enough songs to clear for all of Play’s', () => {
    const index = json<{ group: string; hidden?: boolean }[]>('songs/index.anime.json').filter((s) => !s.hidden);
    for (const [g, l] of Object.entries(looks)) expect(index.filter((s) => s.group === g).length, g).toBeGreaterThanOrEqual(l.games.play.length);
  });
});

describe('steps', () => {
  it('Play wins one a song', () => { expect([0, 1, 2, 6].map((n) => stepsAt('play', n))).toEqual([0, 1, 2, 6]); });
  it('the dailies win on the 1st, 3rd, 6th and 9th', () => {
    for (const g of ['bubudle', 'utadle'] as const) expect([0, 1, 2, 3, 4, 5, 6, 8, 9].map((n) => stepsAt(g, n))).toEqual([0, 1, 1, 2, 2, 2, 3, 3, 4]);
  });
  it('countFor is where each step falls', () => {
    for (const g of GAMES) for (let step = 1; step < 40; step++) {
      expect(stepsAt(g, countFor(g, step))).toBe(step);
      expect(stepsAt(g, countFor(g, step) - 1)).toBe(step - 1);
    }
  });
});

describe('what a list owes', () => {
  const list = ['a', 'b', 'c', 'd'];
  const having = (...pics: string[]) => (p: string) => pics.includes(p);
  it('the next ones in order, once', () => {
    expect(due(list, [], having(), 2)).toEqual(['a', 'b']);
    expect(due(list, ['a', 'b'], having('a', 'b'), 2)).toEqual([]);
    expect(due(list, ['a', 'b'], having('a', 'b'), 3)).toEqual(['c']);
  });
  it('passes over one had from somewhere else, so a win is always a new picture', () => {
    expect(due(list, [], having('a', 'c'), 2)).toEqual(['b', 'd']);
  });
  it('stops at the end, and never asks for anything back', () => {
    expect(due(list, [], having(), 99)).toEqual(list);
    expect(due(list, list, having(...list), 1)).toEqual([]);
  });
});

describe('cleared songs', () => {
  const songs = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'h', name: 'H', hidden: true }, { id: 'b2', name: 'B2', sameAs: 'b' }];
  const rec = (songId: string | undefined, songName: string, right: boolean[], line?: number): HistRecord =>
    ({ date: '2026-12-30', songName, songId, slots: right.map((r) => [[r ? 1 : 2], [1]]), ...(line === undefined ? {} : { line }) });
  const cleared = (hist: HistRecord[], kept?: string[]) => [...clearedSongs(hist, playResolver(songs), kept)].sort();
  it('need every line right, and count once', () => {
    expect(cleared([rec('a', 'A', [true, true]), rec('a', 'A', [true, true]), rec('b', 'B', [true, false])])).toEqual(['a']);
    expect(cleared([rec(undefined, 'B', [true, true]), rec('b2', 'B2', [true, true])])).toEqual(['b']);
  });
  it('are not a line from Bubudle, marked or from before they were, nor a hidden or unknown song', () => {
    expect(cleared([rec('a', 'A', [true], 3), rec('a', 'A', [true]), rec('h', 'H', [true, true]), rec('zz', 'Gone', [true, true])])).toEqual([]);
  });
  it('stay once the history has dropped them', () => { expect(cleared([rec('b', 'B', [true, true])], ['a'])).toEqual(['a', 'b']); });
  it('are counted by group, guests with the group they join', () => {
    const groupOf = (id: string) => ({ a: 'aqours', b: 'muse', s: 'aqours' })[id];
    expect(perGroup(['a', 'b', 's', 'gone'], groupOf)).toEqual({ aqours: 2, muse: 1 });
  });
});
