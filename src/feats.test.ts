import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { preprocessSong } from './config';
import { clearMarks, versusMarks } from './feat-marks';
import { clearedSongs, FEATS, linesFor, type Evidence, type Play } from './feats';
import { playResolver } from './hist';
import { prizes } from './learn/prizes';
import type { HistRecord } from './storage';
import type { Looks, Song } from './wardrobe';

const json = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T;
const looks = json<Record<string, Looks>>('src/outfits.json');
const parents: Record<string, string> = { 'saint-aqours-snow': 'aqours', 'aqours-miku': 'aqours' };
const index = json<{ id: string; file: string; group: string; subunit?: string; hidden?: boolean }[]>('songs/index.anime.json').filter((s) => !s.hidden);
const entry = (id: string) => index.find((s) => s.id === id)!;
const home = (id: string) => parents[entry(id).group] ?? entry(id).group;

/** The answers a play of a real song asks for, at a level. */
function answers(id: string, level = 3): number[][] {
  const song = preprocessSong(json('songs/' + entry(id).file));
  return song.slotsBase.filter(({ mapping }) => (mapping.diff ?? 1) <= level).map(({ mapping }) => mapping.ans!);
}
/** Every line `right` picks out is right, the rest wrong. */
function play(id: string, right: (ans: number[]) => boolean = () => true, more: Partial<Play> & { level?: number } = {}): Play {
  const { level, ...rest } = more;
  return { song: id, group: home(id), date: '2026-12-30', slots: answers(id, level).map((ans) => [right(ans) ? ans : [99], ans]), ...rest };
}
const evidence = (more: Partial<Evidence> = {}): Evidence => ({
  plays: [], cleared: new Set(), songs: new Map(index.map((s) => [s.id, { group: home(s.id), subunit: s.subunit }])),
  dailies: {}, named: new Set(), endless: {}, marks: new Set(), lines: {}, ...more,
});
const feat = (key: string) => FEATS.find((f) => `${f.group}/${f.outfit}` === key)!;
const done = (key: string, more: Partial<Evidence>) => feat(key).done(evidence(more));
const solo = (...ids: number[]) => (ans: number[]) => ans.length === 1 && ids.includes(ans[0]);
const duet = (ans: number[]) => ans.length === 2;

describe('the list', () => {
  it('has one way to win each outfit nobody starts with', () => {
    const outfits = Object.entries(looks).flatMap(([g, l]) => l.sets.filter((o) => !o.start).map((o) => `${g}/${o.id}`));
    expect(FEATS.map((f) => `${f.group}/${f.outfit}`).sort()).toEqual(outfits.sort());
    expect(outfits).toHaveLength(48);
  });
  it('is won by nobody who has done nothing', () => {
    for (const f of FEATS) expect(f.done(evidence()), f.how).toBe(false);
  });
  it('links to songs that exist', () => {
    for (const f of FEATS) if (f.link.includes('#')) expect(entry(f.link.split('#')[1]), f.link).toBeDefined();
  });
});

/** The least that wins each one decided by plays: only the lines it asks for are right. */
const BY_PLAY: Record<string, Play[]> = {
  'muse/snow': [play('snow-halation')],
  'muse/someday': [play('mogyu', () => false), play('mogyu')],
  'muse/yume': [play('yume-no-tobira', (a) => a.includes(2) || a.includes(4))],
  'muse/music': [play('music-start', solo(6), { level: 1 })],
  'aqours/aozora': [play('aozora', solo(9, 6), { level: 1 })],
  'aqours/aquarium': [play('koiaqua', solo(2), { level: 1 })],
  'aqours/train': [play('hapitore', solo(8), { level: 1 })],
  'aqours/sailor': [play('waterblue', solo(7, 5), { level: 1 })],
  'aqours/omoi': [play('omoi', duet, { level: 2 })],
  'aqours/newyear': [play('waterblue', solo(7), { date: '2027-01-07' })],
  'nijigasaki/piano': [play('colorful-dreams-colorful-smiles', (a) => a.length === 1)],
  'nijigasaki/chocolate': [play('monster-girls', solo(12), { date: '2027-02-14' })],
  'nijigasaki/spring': [play('4-seasons', duet)],
  'nijigasaki/summer': [play('waku-waku-monday-morning', undefined, { date: '2026-12-28' })],
  'nijigasaki/solo': [play('tokimeki-runners', (a) => a.length === 1, { level: 1 })],
  'nijigasaki/maids': [play('new-years-march', solo(4, 5, 7, 11))],
  'liella/mirai': [play('mirai-no-oto-ga-kikoeru', duet)],
  'liella/diner': [play('pop-talking')],
  'liella/leopard': [play('tokonatsu-sunshine', (a) => a.length === 2 && a.includes(2) && a.includes(4))],
  'liella/ribbons': [play('start-true-dreams', (a) => a.length === 1)],
  'liella/summer': [play('summer-escape', (a) => a.length === 1)],
};
const CLEARED: Record<string, string> = {
  'muse/rush': 'wonrush', 'muse/mogyu': 'mogyu', 'muse/halloween': 'dancing-stars-on-me', 'aqours/waterblue': 'waterblue', 'aqours/festival': 'ondo',
  'aqours/tailcoats': 'dazzling-white-town', 'aqours/winter': 'misty-frosty-love', 'aqours/spiders': 'phoenix-dance', 'nijigasaki/kimono': 'new-years-march',
  'nijigasaki/yukata': 'saika--saika-', 'liella/chance': 'pop-talking',
};
const OTHERS: Record<string, Partial<Evidence>> = {
  'muse/plaid': { named: new Set(['muse']) }, 'aqours/parade': { named: new Set(['aqours']) }, 'nijigasaki/blazers': { named: new Set(['nijigasaki']) }, 'liella/jackets': { named: new Set(['liella']) },
  'muse/animals': { dailies: { muse: [true, true, true] } }, 'aqours/neon': { dailies: { aqours: [false, true, true, true] } },
  'nijigasaki/practice': { dailies: { nijigasaki: [true, true, true, false] } }, 'liella/hoodies': { dailies: { liella: [true, true, true] } },
  'nijigasaki/black': { endless: { nijigasaki: 5 } },
  'muse/pajamas': { marks: new Set(clearMarks({ id: 'mogyu', group: 'muse' }, 23, false)) },
  'liella/cafe': { marks: new Set(clearMarks({ id: 'thank-you-good-morning', group: 'liella' }, 8, false)) },
  'muse/practice': { marks: new Set(clearMarks({ id: 'mogyu', group: 'muse' }, 12, true)) }, 'aqours/practice': { marks: new Set(clearMarks({ id: 'omoi', group: 'aqours' }, 12, true)) },
  'nijigasaki/suits': { marks: new Set(versusMarks('nijigasaki', [100], [50])) }, 'liella/robots': { marks: new Set(versusMarks('liella', [100], [50])) },
  'aqours/cheer': { marks: new Set(versusMarks('aqours', [0, 0, 0, 50, 100], [40, 0, 40, 0, 0])) },
};

describe('each one, with the real songs', () => {
  it('is covered here', () => {
    expect([...Object.keys(BY_PLAY), ...Object.keys(CLEARED), ...Object.keys(OTHERS)].sort()).toEqual(FEATS.map((f) => `${f.group}/${f.outfit}`).sort());
  });
  it.each(Object.entries(BY_PLAY))('%s is won by just the lines it names, and not by a wrong or a shown one', (key, plays) => {
    expect(done(key, { plays })).toBe(true);
    const last = plays[plays.length - 1];
    const before = plays.slice(0, -1);
    const right = last.slots.flatMap(([p], i) => (p[0] === 99 ? [] : [i]));
    expect(done(key, { plays: [...before, { ...last, shown: right }] })).toBe(false);
    expect(done(key, { plays: [...before, { ...last, slots: last.slots.map(([, a]) => [[99], a]) }] })).toBe(false);
  });
  it.each(Object.entries(CLEARED))('%s is won by clearing %s', (key, id) => {
    expect(done(key, { cleared: new Set([id]) })).toBe(true);
    expect(done(key, { cleared: new Set(['yume-no-tobira']) })).toBe(false);
  });
  it.each(Object.entries(OTHERS))('%s is won', (key, more) => { expect(done(key, more)).toBe(true); });

  it('Snow halation needs Insane', () => { expect(done('muse/snow', { plays: [play('snow-halation', undefined, { level: 2 })] })).toBe(false); });
  it('the dated ones need the day', () => {
    expect(done('aqours/newyear', { plays: [play('waterblue', undefined, { date: '2027-01-08' })] })).toBe(false);
    expect(done('aqours/newyear', { plays: [play('waterblue', undefined, { date: '2029-01-01' })] })).toBe(true);
    expect(done('nijigasaki/chocolate', { plays: [play('monster-girls', undefined, { date: '2027-02-22' })] })).toBe(false);
    expect(done('nijigasaki/summer', { plays: [play('waku-waku-monday-morning', undefined, { date: '2026-12-29' })] })).toBe(false);
    expect(done('nijigasaki/summer', { plays: [play('waku-waku-monday-morning', undefined, { date: '' })] })).toBe(false);
  });
  it('a lost daily starts the three over', () => { expect(done('muse/animals', { dailies: { muse: [true, true, false, true, true] } })).toBe(false); });
  it('one good play isn’t a turnaround', () => { expect(done('muse/someday', { plays: [play('mogyu'), play('mogyu', () => false)] })).toBe(false); });
});

describe('marks', () => {
  it('know the hour', () => {
    const at = (h: number) => clearMarks({ id: 's', group: 'g' }, h, false);
    expect([21, 22, 3, 4, 8, 9].map(at)).toEqual([[], ['late:g'], ['late:g'], ['early:s'], ['early:s'], []]);
  });
  it('a match counts when it’s won, and as a comeback when it was behind before the last round', () => {
    expect(versusMarks('aqours', [10], [10])).toEqual([]);
    expect(versusMarks('aqours', [50, 50], [40, 0])).toEqual(['versus:aqours']);
    expect(versusMarks('aqours', [0, 90], [40, 0])).toEqual(['versus:aqours', 'comeback:aqours']);
  });
});

describe('pictures in no outfit', () => {
  const pools = Object.entries(looks).flatMap(([group, l]) => {
    const worn = new Set(l.sets.flatMap((o) => Object.values(o.wear)));
    return Object.entries(l.pictures).map(([id, pics]) => ({ group, id: Number(id), n: pics.filter((p) => !worn.has(p)).length }));
  });
  it('come in four steps, each a little further', () => {
    expect([0, 1, 2, 3].map((i) => linesFor('muse', 1, i, 4))).toEqual([10, 30, 75, 150]);
    expect(pools.reduce((n, p) => n + p.n, 0)).toBe(275);
  });
  it('never ask a girl for more than 70% of the lines she has', () => {
    const lines: Record<string, number> = {};
    for (const s of index) for (const ans of answers(s.id)) for (const id of ans) lines[`${home(s.id)}/${id}`] = (lines[`${home(s.id)}/${id}`] ?? 0) + 1;
    for (const { group, id, n } of pools) expect(linesFor(group, id, n - 1, n) / lines[`${group}/${id}`], `${group}/${id}`).toBeLessThan(.7);
  });
  it('are the only ones learning a song wins, and each comes once', () => {
    const songs = json<Song[]>('learn-data/songs.json').map((s) => ({ ...s, group: parents[s.group] ?? s.group }));
    const learned = [...prizes(looks, songs).values()].flat(2);
    const worn = new Set(Object.values(looks).flatMap((l) => l.sets.flatMap((o) => Object.values(o.wear))));
    expect(learned).toHaveLength(275);
    expect(new Set(learned).size).toBe(275);
    expect(learned.some((p) => worn.has(p))).toBe(false);
  });
});

describe('cleared songs', () => {
  const songs = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'h', name: 'H', hidden: true }, { id: 'b2', name: 'B2', sameAs: 'b' }];
  const rec = (songId: string | undefined, songName: string, right: boolean[], more: Partial<HistRecord> = {}): HistRecord =>
    ({ date: '2026-12-30', songName, songId, slots: right.map((r) => [[r ? 1 : 2], [1]]), ...more });
  const cleared = (hist: HistRecord[], kept?: string[]) => [...clearedSongs(hist, playResolver(songs), kept)].sort();
  it('need every line right, and count once', () => {
    expect(cleared([rec('a', 'A', [true, true]), rec('a', 'A', [true, true]), rec('b', 'B', [true, false])])).toEqual(['a']);
    expect(cleared([rec(undefined, 'B', [true, true]), rec('b2', 'B2', [true, true])])).toEqual(['b']);
  });
  it('are not a line from Bubudle, one with an answer shown, nor a hidden or unknown song', () => {
    expect(cleared([rec('a', 'A', [true], { line: 3 }), rec('a', 'A', [true]), rec('a', 'A', [true, true], { shown: [1] }), rec('h', 'H', [true, true]), rec('zz', 'Gone', [true, true])])).toEqual([]);
  });
  it('stay once the history has dropped them', () => { expect(cleared([rec('b', 'B', [true, true])], ['a'])).toEqual(['a', 'b']); });
});
