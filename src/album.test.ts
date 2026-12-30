import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Looks } from './wardrobe';
import type { MenuSong } from './types';

const looks = JSON.parse(readFileSync('src/outfits.json', 'utf8')) as Record<string, Looks>;
const song = (id: string, group: string, more = {}): MenuSong => ({ id, name: id, group, ...more }) as unknown as MenuSong;
const songs = [...Array.from({ length: 40 }, (_, i) => song(`m${i}`, 'muse')), song('a1', 'aqours'), song('s1', 'saint-aqours-snow'), song('w1', 'wug'), song('h1', 'muse', { hidden: true })];

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
    get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
  });
});

/** A page of its own, as a reload or another tab would be. */
async function open() {
  vi.resetModules();
  const groups = await import('./groups');
  for (const [slug, name, parent] of [['muse', 'μ’s'], ['aqours', 'Aqours'], ['saint-aqours-snow', 'Saint Aqours Snow', 'aqours'], ['wug', 'Wake Up, Girls!']] as const) {
    groups.registerGroup({ slug, name, parent, members: [] } as never);
  }
  const album = await import('./album');
  album.loadAlbum();
  return { ...album, claim: (just?: string) => album.claimGames(album.gameCounts(songs, just)) };
}

const clear = (...ids: string[]) => store.set('hist', JSON.stringify([...JSON.parse(store.get('hist') ?? '[]'), ...ids.map((id) => ['2026-12-20', id, [[[1], [1]], [[2], [2]]], id])]));
const solve = (n: number, id = 'm0', scope = 'group:muse', from = 0) => {
  for (let i = from; i < from + n; i++) store.set(`bubudle-daily-${scope}-2026-11-${String(i + 1).padStart(2, '0')}`, JSON.stringify({ guesses: ['1'], correct: true, songId: id, archive: i % 2 === 0 }));
};
const saved = () => JSON.parse(store.get('learn-album') ?? '{"won":[],"games":{}}') as { won: string[]; games: Record<string, string[]> };

describe('pictures from the games', () => {
  it('Play gives the next one for each different song cleared', async () => {
    clear('m1', 'm1', 'm2', 'h1', 'w1');
    const { claim } = await open();
    expect(claim()).toEqual([{ game: 'play', group: 'muse', pics: looks.muse.games.play.slice(0, 2) }]);
    expect(claim()).toEqual([]);
    expect(claim('m3')).toEqual([{ game: 'play', group: 'muse', pics: looks.muse.games.play.slice(2, 3) }]);
    expect(JSON.parse(store.get('play-cleared')!)).toEqual(['m1', 'm2', 'm3', 'w1']);
  });
  it('a cleared song still counts once the history has dropped it', async () => {
    clear('m1', 'm2');
    (await open()).claim();
    store.set('hist', '[]');
    const { claim } = await open();
    expect(claim('m9')[0].pics).toEqual(looks.muse.games.play.slice(2, 3));
  });
  it('Bubudle gives on the 1st, 3rd and 6th, from any daily with the group’s song', async () => {
    const seen: number[] = [];
    for (let n = 1; n <= 6; n++) {
      solve(1, 'm0', n % 2 ? 'group:muse' : 'mode:anime', n);
      seen.push((await open()).claim().reduce((all, g) => all + g.pics.length, 0));
    }
    expect(seen).toEqual([1, 0, 1, 0, 0, 1]);
    expect(saved().games['bubudle/muse']).toEqual(looks.muse.games.bubudle.slice(0, 3));
  });
  it('a lost daily or an open Utadle round gives nothing, and guests count for the group they join', async () => {
    store.set('bubudle-daily-group:aqours-2026-12-01', JSON.stringify({ guesses: ['1', '2', '3', '4'], correct: false, songId: 'a1' }));
    store.set('songguess-intro-2026-12-21', JSON.stringify({ songId: 'a1', guesses: ['m1'], gaveUp: false }));
    expect((await open()).claim()).toEqual([]);
    store.set('songguess-place-2026-12-21', JSON.stringify({ songId: 's1', guesses: ['s1'], gaveUp: false }));
    expect((await open()).claim()).toEqual([{ game: 'utadle', group: 'aqours', pics: looks.aqours.games.utadle.slice(0, 1) }]);
  });
  it('gives nothing for a group without pictures', async () => {
    clear('w1');
    solve(6, 'w1', 'group:wug');
    expect((await open()).claim()).toEqual([]);
  });
  it('two tabs finishing at once don’t win the same picture twice, or lose one', async () => {
    const [one, two] = [await open(), await open()];
    clear('m1');
    one.claim();
    clear('m2');
    two.claim();
    expect(saved().games['play/muse']).toEqual(looks.muse.games.play.slice(0, 2));
    expect(new Set(saved().won).size).toBe(saved().won.length);
  });
});

describe('an album from before the games won pictures', () => {
  const list = looks.muse.games.play;
  const theirs = [list[0], list[2], looks.aqours.games.bubudle[0], looks.liella.games.utadle[5]];
  const before = () => store.set('learn-album', JSON.stringify({ won: theirs, fresh: [theirs[0]], wear: { girls: { 'muse/1': list[0] }, outfits: {} } }));

  it('keeps every picture, what’s worn, and what hasn’t been shown', async () => {
    before();
    const { claim, has, girlWears, takeFresh } = await open();
    clear('m1');
    claim();
    for (const pic of theirs) expect(has(pic)).toBe(true);
    expect(saved().won).toEqual(expect.arrayContaining(theirs));
    expect(girlWears('muse/1')).toBe(list[0]);
    expect(takeFresh()).toEqual([theirs[0]]);
  });
  it('wins pictures it doesn’t have, never ones it does', async () => {
    before();
    clear('m1', 'm2');
    expect((await open()).claim()).toEqual([{ game: 'play', group: 'muse', pics: [list[1], list[3]] }]);
  });
});

describe('how to win one', () => {
  it('says how many it takes and how many there are', async () => {
    solve(4);
    const { claim, gameCounts, howToWin, needed } = await open();
    claim();
    const list = looks.muse.games.bubudle;
    expect(howToWin(list[2], gameCounts(songs))?.text).toBe('Solve 6 μ’s dailies in Bubudle. You have 4.');
    expect(needed('bubudle', 'muse')).toBe(6);
    expect(howToWin(looks.muse.games.play[0], gameCounts(songs))?.text).toBe('Get every line right in a μ’s song in Play.');
    expect(howToWin(looks.aqours.games.utadle[0], gameCounts(songs))?.text).toBe('Name an Aqours song in Utadle’s dailies.');
    expect(howToWin(list[0], gameCounts(songs))).toBeUndefined();
  });
  it('comes true: playing that many wins it', async () => {
    const pic = looks.muse.games.bubudle[4];
    solve(12);
    const { claim, has } = await open();
    claim();
    expect(has(pic)).toBe(true);
    solve(1, 'm0', 'group:muse', 12);
    expect(looks.muse.games.bubudle.filter(has)).toHaveLength(5);
  });
  it('says nothing for one that learning wins', async () => {
    const inGames = new Set(Object.values(looks.aqours.games).flat());
    const { has, howToWin, gameCounts } = await open();
    const other = Object.values(looks.aqours.pictures).flat().find((p) => !inGames.has(p) && !has(p))!;
    expect(howToWin(other, gameCounts(songs))).toBeUndefined();
  });
});
