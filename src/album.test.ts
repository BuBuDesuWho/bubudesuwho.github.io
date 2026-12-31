import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Looks } from './wardrobe';
import type { MenuSong } from './types';

const looks = JSON.parse(readFileSync('src/outfits.json', 'utf8')) as Record<string, Looks>;
const song = (id: string, group: string, more = {}): MenuSong => ({ id, name: id, group, ...more }) as unknown as MenuSong;
const songs = [...Array.from({ length: 40 }, (_, i) => song(`m${i}`, 'muse')), song('a1', 'aqours'), song('s1', 'saint-aqours-snow'), song('w1', 'wug'), song('h1', 'muse', { hidden: true }), song('wonrush', 'muse'), song('mogyu', 'muse')];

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
  return { ...album, claim: () => { const { outfits, pics } = album.claimWins(album.gatherEvidence(songs)); return { outfits: outfits.map((o) => `${o.group}/${o.outfit.id}`), pics }; } };
}

const clear = (...ids: string[]) => store.set('hist', JSON.stringify([...JSON.parse(store.get('hist') ?? '[]'), ...ids.map((id) => ['2026-12-20', id, [[[1], [1]], [[2], [2]]], id])]));
const daily = (day: number, more = {}, scope = 'group:muse') => store.set(`bubudle-daily-${scope}-2026-11-${String(day).padStart(2, '0')}`, JSON.stringify({ guesses: ['1'], correct: true, songId: 'm0', ...more }));
const saved = () => JSON.parse(store.get('learn-album') ?? '{"won":[]}') as { won: string[] };
const wear = (group: string, id: string) => Object.values(looks[group].sets.find((o) => o.id === id)!.wear);

describe('what playing wins', () => {
  it('a whole outfit at once, once', async () => {
    clear('wonrush');
    const { claim, has } = await open();
    expect(claim()).toEqual({ outfits: ['muse/rush'], pics: [] });
    expect(wear('muse', 'rush').every(has)).toBe(true);
    expect(claim()).toEqual({ outfits: [], pics: [] });
  });
  it('stays won once the history has dropped the play', async () => {
    clear('wonrush');
    (await open()).gatherEvidence(songs);
    store.set('hist', '[]');
    expect((await open()).claim().outfits).toEqual(['muse/rush']);
  });
  it('three dailies in a row, missed days and all, but not from the archive', async () => {
    daily(1); daily(4); daily(9, { archive: true }); daily(10, {}, 'mode:anime');
    expect((await open()).claim().outfits).toEqual([]);
    daily(12);
    expect((await open()).claim().outfits).toEqual(['muse/animals']);
  });
  it('a song named in Utadle, guests counting for the group they join', async () => {
    store.set('songguess-intro-2026-12-21', JSON.stringify({ songId: 'a1', guesses: ['m1'], gaveUp: false }));
    expect((await open()).claim().outfits).toEqual([]);
    store.set('songguess-place-2026-12-21', JSON.stringify({ songId: 's1', guesses: ['s1'], gaveUp: false }));
    store.set('feat-marks', JSON.stringify(['utadle:muse']));
    expect((await open()).claim().outfits.sort()).toEqual(['aqours/parade', 'muse/plaid']);
  });
  it('an Endless run of five, whatever its settings', async () => {
    store.set('songguess-best-intro-all', '9');
    store.set('songguess-best-place-nijigasaki-2s', '4');
    expect((await open()).claim().outfits).toEqual([]);
    store.set('songguess-best-intro-nijigasaki-5s-uqu4rtz~', '5');
    expect((await open()).claim().outfits).toEqual(['nijigasaki/black']);
  });
  it('her pictures, by how many different lines of hers were right', async () => {
    const line = (at: number, more = '') => ['2026-12-20', 'm1', [[[1], [1]]], `m1${more}#${at}`];
    store.set('hist', JSON.stringify([...Array.from({ length: 9 }, (_, i) => line(i)), line(0), line(20, '~0')]));
    const { claim, howToWin, gatherEvidence, about } = await open();
    expect(claim().pics).toEqual([]);
    store.set('hist', JSON.stringify(Array.from({ length: 10 }, (_, i) => line(i))));
    const { pics } = claim();
    expect(pics.length).toBeGreaterThan(0);
    expect(pics.every((p) => about(p).id === 1 && about(p).group === 'muse' && !about(p).outfit)).toBe(true);
    const worn = new Set(looks.muse.sets.flatMap((o) => Object.values(o.wear)));
    const next = looks.muse.pictures[1].find((p) => !worn.has(p) && !pics.includes(p))!;
    expect(howToWin(next, gatherEvidence(songs))?.text).toBe('Get 30 of #1’s lines right. You have 10.');
  });
  it('two tabs finishing at once don’t win the same thing twice, or lose one', async () => {
    const [one, two] = [await open(), await open()];
    clear('wonrush');
    one.claim();
    clear('mogyu');
    expect(two.claim().outfits).toEqual(['muse/mogyu']);
    expect(saved().won.sort()).toEqual([...wear('muse', 'rush'), ...wear('muse', 'mogyu')].sort());
  });
});

describe('an album from before the achievements', () => {
  it('keeps every picture and what’s worn, and an outfit begun is filled up', async () => {
    const some = [...wear('muse', 'rush').slice(0, 2), ...wear('liella', 'robots').slice(0, 1)];
    store.set('learn-album', JSON.stringify({ won: some, fresh: [some[0]], games: { 'play/muse': some }, wear: { girls: { 'muse/1': some[0] }, outfits: {} } }));
    clear('wonrush');
    const { claim, has, girlWears, takeFresh } = await open();
    expect(claim().outfits).toEqual(['muse/rush']);
    expect([...some, ...wear('muse', 'rush')].every(has)).toBe(true);
    expect(wear('liella', 'robots').filter(has)).toHaveLength(1);
    expect(girlWears('muse/1')).toBe(some[0]);
    expect(takeFresh()).toEqual([some[0]]);
  });
});

describe('what’s worn in a save from elsewhere', () => {
  it('is left out unless it is a plain id', async () => {
    const { parseAlbum } = await import('./album-save');
    const bad = '1" onerror="alert(1)';
    const wear = { girls: { 'muse/1': bad, 'muse/2': '10020001n' }, outfits: { muse: bad }, songs: { 'muse/x': 'a) url(b', 'muse/y': 'usual' } };
    expect(parseAlbum(JSON.stringify({ wear })).wear).toEqual({ girls: { 'muse/2': '10020001n' }, outfits: {}, songs: { 'muse/y': 'usual' } });
  });
});

describe('one song’s outfit', () => {
  const duo = { id: 'm1', group: 'muse', singers: [1, 2] };
  it('is one they have that fits its singers, the song’s usual, or the album’s', async () => {
    const { songChoices, wearSong, wearGirl, dressed, picksIn, unpick, undress, has } = await open();
    const all = songChoices(duo);
    expect(all.slice(0, 2).map((c) => [c.id, c.on])).toEqual([[undefined, true], ['usual', false]]);
    const sets = all.slice(2).map((c) => looks.muse.sets.find((o) => o.id === c.id)!);
    expect(sets.length).toBeGreaterThan(0);
    for (const o of sets) for (const id of duo.singers) expect(has(o.wear[id])).toBe(true);
    wearSong(duo, sets[0].id);
    expect(songChoices(duo).filter((c) => c.on).map((c) => c.id)).toEqual([sets[0].id]);
    expect(dressed(duo, [1])[0]).toContain(sets[0].wear[1]);
    wearGirl('muse/2', sets[0].wear[2]);
    const listed = () => picksIn('muse', () => 'Song One').map((p) => [p.name, p.what]);
    expect(listed()).toEqual([['#2', sets[0].name], ['Song One', sets[0].name]]);
    expect(picksIn('aqours', () => undefined)).toEqual([]);
    unpick(picksIn('muse', () => undefined)[0]);
    expect(listed()).toEqual([['Song One', sets[0].name]]);
    undress('muse');
    expect([listed(), songChoices(duo)[0].on]).toEqual([[], true]);
  });
});

describe('what the page says', () => {
  it('how to win every picture nobody starts with', async () => {
    const { howToWin, gatherEvidence, has } = await open();
    const e = gatherEvidence(songs);
    for (const pic of Object.values(looks).flatMap((l) => Object.values(l.pictures).flat())) if (!has(pic)) expect(howToWin(pic, e)?.text, pic).toBeTruthy();
    expect(howToWin(wear('muse', 'rush')[0], e)).toEqual({ text: 'Get every line right in Wonderful Rush.', link: 'play.html#wonrush', label: 'Open the song' });
  });
  it('names up to three things won', async () => {
    const { wonText } = await open();
    const outfits = ['rush', 'snow', 'plaid', 'pajamas'].map((id) => ({ group: 'muse', outfit: looks.muse.sets.find((o) => o.id === id)! }));
    expect(wonText({ outfits: outfits.slice(0, 1), pics: [] })).toBe('Wonderful Rush');
    expect(wonText({ outfits: outfits.slice(0, 3), pics: [] })).toBe('Wonderful Rush, Snow halation and Red plaid');
    expect(wonText({ outfits, pics: looks.muse.pictures[1].slice(0, 2) })).toBe('Wonderful Rush, Snow halation, 2 more outfits and 2 pictures of #1');
  });
});
