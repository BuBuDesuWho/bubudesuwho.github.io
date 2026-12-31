import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goalsOf, prizes, reached } from './learn/prizes';
import { AS_USUAL, dress, dressPicked, songOutfits, starting, unitOf, type Looks, type Song } from './wardrobe';
import type { Wear } from './album-save';

const looks = JSON.parse(readFileSync('src/outfits.json', 'utf8')) as Record<string, Looks>;
const art = JSON.parse(readFileSync('twitter/templates/outfit-art.json', 'utf8')) as Record<string, { face: number }>;
const menu = new Set((JSON.parse(readFileSync('songs/index.anime.json', 'utf8')) as { id: string }[]).map((s) => s.id));
const ids = (group: string): number[] => Object.keys(looks[group].pictures).map(Number);
const nothing: Wear = { girls: {}, outfits: {}, songs: {} };
const song = (id: string, group = 'nijigasaki', singers = ids(group)): Song => ({ id, group, singers });
const setOf = (group: string, id: number, pic?: string): string | undefined => looks[group].sets.find((o) => pic && o.wear[id] === pic)?.id;
const some = Array.from({ length: 40 }, (_, i) => `song-${i}`);

describe('the outfits file', () => {
  it('has art and a face position for every picture, each once', () => {
    const all = Object.values(looks).flatMap((l) => Object.values(l.pictures).flat());
    expect(new Set(all).size).toBe(all.length);
    for (const p of all) expect(art[p]?.face, p).toBeGreaterThan(0);
    for (const p of all) expect(art[p].face, p).toBeLessThan(1);
  });
  it('dresses each girl in a picture of her own, and names real songs', () => {
    for (const { sets, pictures } of Object.values(looks)) {
      expect(new Set(sets.map((o) => o.id)).size).toBe(sets.length);
      for (const o of sets) {
        for (const [id, p] of Object.entries(o.wear)) expect(pictures[id], `${o.id} ${id}`).toContain(p);
        for (const id of o.songs ?? []) expect(menu.has(id), id).toBe(true);
      }
    }
  });
  it('gives everybody something to start with', () => {
    for (const l of Object.values(looks)) for (const pics of Object.values(l.pictures)) expect(pics.some((p) => starting(l).has(p))).toBe(true);
  });
});

describe('dress', () => {
  it('puts everyone on a line in one outfit, whoever they are', () => {
    for (const group of Object.keys(looks)) {
      for (const id of some) {
        const all = ids(group);
        for (const line of all.flatMap((a, i) => [[a], ...all.slice(i + 1).flatMap((b) => [[a, b], ...all.filter((c) => c > b).map((c) => [a, b, c])])])) {
          const got = dress(looks[group], song(id, group), line, nothing);
          const sets = looks[group].sets.filter((o) => line.every((m, i) => o.wear[m] === got[i]));
          expect(sets.length, `${group} ${line.join()}`).toBeGreaterThan(0);
        }
      }
    }
  });
  it('keeps a song in the same outfit, and different songs in different ones', () => {
    const first = (id: string) => songOutfits(looks.nijigasaki, song(id))[0].id;
    expect(some.map(first)).toEqual(some.map(first));
    expect(new Set(some.map(first)).size).toBeGreaterThan(5);
    expect(songOutfits(looks.nijigasaki, song('colorful-dreams-colorful-smiles'))[0].name).toBe('Colorful Dreams! Colorful Smiles!');
  });
  it('puts her own picture first, then the unit’s outfit, then the group’s', () => {
    const units = [{ name: 'DiverDiva', memberIds: [4, 5] }];
    const both: Wear = { girls: {}, outfits: { nijigasaki: 'suits', 'nijigasaki/DiverDiva': 'maids' }, songs: {} };
    const duo = song('x', 'nijigasaki', [4, 5]);
    const n = looks.nijigasaki;
    expect(dress(n, duo, [4, 5], both, units).map((p, i) => setOf('nijigasaki', 4 + i, p))).toEqual(['maids', 'maids']);
    expect(dress(n, song('x'), [4, 5], both, units).map((p, i) => setOf('nijigasaki', 4 + i, p))).toEqual(['suits', 'suits']);
    const hers = n.pictures[5][0];
    expect(dress(n, duo, [4, 5], { ...both, girls: { 'nijigasaki/5': hers } }, units)[1]).toBe(hers);
  });
  it('puts the song’s own pick before everything, for that song only', () => {
    const n = looks.nijigasaki;
    const wear: Wear = { girls: { 'nijigasaki/4': n.pictures[4][0] }, outfits: { nijigasaki: 'suits' }, songs: { 'nijigasaki/x': 'maids' } };
    expect(dress(n, song('x'), [4, 5], wear).map((p, i) => setOf('nijigasaki', 4 + i, p))).toEqual(['maids', 'maids']);
    expect(dress(n, song('y'), [4, 5], wear)[0]).toBe(n.pictures[4][0]);
    expect(dress(n, song('x'), [4, 5], { ...wear, songs: { 'nijigasaki/x': AS_USUAL } })).toEqual(dress(n, song('x'), [4, 5], nothing));
    // Nobody but these two has a maid outfit: a line with someone else goes by the song.
    expect(dress(n, song('x'), [1, 4], wear)).toEqual(dress(n, song('x'), [1, 4], nothing));
  });
  it('passes over an outfit one of them has no picture of', () => {
    const wear: Wear = { girls: {}, outfits: { nijigasaki: 'maids' }, songs: {} };
    const got = dress(looks.nijigasaki, song('x'), [1, 4], wear);
    expect(got[1]).not.toBe(looks.nijigasaki.sets.find((o) => o.id === 'maids')!.wear[4]);
    expect(setOf('nijigasaki', 1, got[0])).toBe(setOf('nijigasaki', 4, got[1]));
  });
  it('has nothing for a guest without pictures', () => {
    expect(dress(looks.aqours, song('x', 'aqours', [1, 11]), [1, 11], nothing)[1]).toBeUndefined();
  });
  it('knows a unit by who sings, and not from a solo', () => {
    const units = [{ name: 'DiverDiva', memberIds: [4, 5] }];
    expect(unitOf(units, [5, 4])?.name).toBe('DiverDiva');
    expect(unitOf(units, [4])).toBeUndefined();
    expect(unitOf(units, [4, 5, 6])).toBeUndefined();
  });
});

describe('dressing only what was picked', () => {
  const n = looks.nijigasaki;
  const units = [{ name: 'DiverDiva', memberIds: [4, 5] }];
  it('leaves everyone as usual when nothing was', () => {
    expect(dressPicked(n, song('x'), [1, 4], nothing)).toEqual([undefined, undefined]);
  });
  it('puts her own picture first, whatever the rest wear', () => {
    const hers = n.pictures[5][0];
    expect(dressPicked(n, song('x'), [4, 5], { girls: { 'nijigasaki/5': hers }, outfits: {}, songs: {} })).toEqual([undefined, hers]);
  });
  it('wears a unit’s outfit in its own songs only, and the group’s in the rest', () => {
    const wear: Wear = { girls: {}, outfits: { nijigasaki: 'suits', 'nijigasaki/DiverDiva': 'maids' }, songs: {} };
    expect(dressPicked(n, song('x', 'nijigasaki', [4, 5]), [4], wear, units)).toEqual([n.sets.find((o) => o.id === 'maids')!.wear[4]]);
    expect(dressPicked(n, song('x'), [4], wear, units)).toEqual([n.sets.find((o) => o.id === 'suits')!.wear[4]]);
  });
  it('dresses nobody in an outfit one of the line has no picture of', () => {
    expect(dressPicked(n, song('x'), [1, 4], { girls: {}, outfits: { nijigasaki: 'maids' }, songs: {} })).toEqual([undefined, undefined]);
  });
  it('has nothing for a guest', () => {
    expect(dressPicked(looks.aqours, song('x', 'aqours', [1, 11]), [11], { girls: {}, outfits: {}, songs: {} })).toEqual([undefined]);
  });
});

describe('prizes', () => {
  const songs = [...some.map((id) => song(id, 'aqours')), song('solo', 'nijigasaki', [3]), song('trio', 'nijigasaki', [1, 3, 7])];
  const won = prizes(looks, songs);
  it('gives each picture once, never one they start with, always of a singer', () => {
    const all = [...won.values()].flat(2);
    expect(new Set(all).size).toBe(all.length);
    for (const s of songs) {
      for (const p of won.get(s.id)!.flat()) {
        expect(starting(looks[s.group]).has(p)).toBe(false);
        expect(s.singers.some((id) => looks[s.group].pictures[id].includes(p))).toBe(true);
      }
    }
  });
  it('is the same every time', () => { expect([...prizes(looks, songs)]).toEqual([...won]); });
  it('gives every song a first picture before any song a second', () => {
    const lots = Array.from({ length: 100 }, (_, i) => song(`s${i}`, 'aqours'));
    const got = [...prizes(looks, lots).values()];
    expect(got.every((g) => g[0].length === 1)).toBe(true);
    expect(got.some((g) => !g[1].length)).toBe(true);
  });
});

describe('goals', () => {
  it('ask for ten words, a good round, then most of the words', () => {
    expect(goalsOf(97)).toEqual([{ kind: 'words', need: 10 }, { kind: 'round', need: 8 }, { kind: 'words', need: 78 }]);
    expect(goalsOf(6).map((g) => g.need)).toEqual([6, 8, 6]);
  });
  it('are reached by words or by the best round, never in a song with no words loaded', () => {
    const [words, round] = goalsOf(97);
    expect([reached(words, 9, 10), reached(words, 10, 0), reached(round, 90, 7), reached(round, 0, 8)]).toEqual([false, true, false, true]);
    expect(reached(goalsOf(0)[0], 0, 0)).toBe(false);
  });
});
