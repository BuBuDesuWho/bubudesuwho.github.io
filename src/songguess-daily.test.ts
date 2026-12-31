import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import type { MenuSong } from './types';
import type { PoolSong } from './bubudle-lines';
import { poolSong } from './bubudle-lines';
import { shiftDate } from './bubudle-daily';
import { GuessManifest, GuessSong, GUESS_START, guessSongs, pickGuess, pinFor, placeStart } from './songguess-daily';

const song = (id: string, lines: [number, number][] = [[1, 3], [30, 34], [60, 64]]): GuessSong =>
  ({ id, name: id.toUpperCase(), group: 'aqours', lines });
const catalog = (n: number) => Array.from({ length: n }, (_, i) => song(`song-${String(i).padStart(3, '0')}`));
const empty = (): GuessManifest => ({ intro: {}, place: {} });

describe('guessSongs', () => {
  const entry = (id: string, extra: Partial<MenuSong> = {}): MenuSong => ({ id, name: id, group: 'aqours', ...extra });
  const pool = (id: string): PoolSong => ({ id, group: 'aqours', singers: [1], lines: [[0, 2], [10, 12, 2]] });

  it('leaves out hidden songs and second copies, which are hidden elsewhere on the site', () => {
    const out = guessSongs(
      [entry('a'), entry('b', { hidden: true }), entry('c', { hidden: true, sameAs: 'a' }), entry('d', { sameAs: 'a' })],
      [pool('a'), pool('b'), pool('c'), pool('d')],
    );
    expect(out.map((s) => s.id)).toEqual(['a']);
  });

  it('leaves out songs with no timed lines and keeps the line ranges', () => {
    const out = guessSongs([entry('a'), entry('b')], [pool('a')]);
    expect(out.map((s) => s.id)).toEqual(['a']);
    expect(out[0].lines).toEqual([[0, 2], [10, 12]]);
  });

  it('is the same whatever order the index comes in', () => {
    const a = guessSongs([entry('x'), entry('y'), entry('z')], [pool('x'), pool('y'), pool('z')]);
    const b = guessSongs([entry('z'), entry('x'), entry('y')], [pool('y'), pool('z'), pool('x')]);
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id));
  });
});

describe('pickGuess', () => {
  it('gives the same song for the same date every time', () => {
    const songs = catalog(40);
    const a = pickGuess('intro', '2026-12-30', songs, empty());
    const b = pickGuess('intro', '2026-12-30', [...songs].reverse().sort((x, y) => (x.id < y.id ? -1 : 1)), empty());
    expect(a?.song.id).toBe(b?.song.id);
    expect(pickGuess('intro', '2026-12-30', songs, empty())?.song.id).toBe(a?.song.id);
  });

  it('starts the intro clip at 0 and the place clip on a timed line, past the intro when it can', () => {
    const songs = catalog(10);
    expect(pickGuess('intro', '2026-12-30', songs, empty())?.start).toBe(0);
    expect([30, 60]).toContain(pickGuess('place', '2026-12-30', songs, empty())?.start);
  });

  it('keeps a pinned day when songs are added, even if a fresh draw would differ', () => {
    const before = catalog(30);
    const manifest = empty();
    for (let d = GUESS_START, i = 0; i < 20; i++, d = shiftDate(d, 1)) {
      for (const kind of ['intro', 'place'] as const) manifest[kind][d] = pinFor(kind, pickGuess(kind, d, before, manifest)!);
    }
    const after = [...before, ...catalog(500).map((s) => ({ ...s, id: `new-${s.id}` }))];
    for (let d = GUESS_START, i = 0; i < 20; i++, d = shiftDate(d, 1)) {
      for (const kind of ['intro', 'place'] as const) {
        const was = pickGuess(kind, d, before, manifest)!;
        const now = pickGuess(kind, d, after, manifest)!;
        expect(now.song.id).toBe(was.song.id);
        expect(now.start).toBe(was.start);
      }
    }
  });

  it('does not repeat a song within a cycle across unpinned days', () => {
    const songs = catalog(40);
    const manifest = empty();
    const seen = new Set<string>();
    for (let d = GUESS_START, i = 0; i < 40; i++, d = shiftDate(d, 1)) {
      const p = pickGuess('intro', d, songs, manifest)!;
      expect(seen.has(p.song.id)).toBe(false);
      seen.add(p.song.id);
      manifest.intro[d] = pinFor('intro', p);
    }
    expect(seen.size).toBe(40);
  });

  it('draws the two dailies independently', () => {
    const songs = catalog(200);
    const same = Array.from({ length: 30 }, (_, i) => shiftDate(GUESS_START, i))
      .filter((d) => pickGuess('intro', d, songs, empty())!.song.id === pickGuess('place', d, songs, empty())!.song.id);
    expect(same.length).toBeLessThan(5);
  });

  it('falls back to a live draw when the pinned song has left the game', () => {
    const songs = catalog(20);
    const manifest = empty();
    manifest.intro['2026-12-30'] = { s: 'gone' };
    const p = pickGuess('intro', '2026-12-30', songs, manifest);
    expect(p).not.toBeNull();
    expect(p!.song.id).not.toBe('gone');
  });

  it('returns null with no songs', () => {
    expect(pickGuess('intro', '2026-12-30', [], empty())).toBeNull();
  });

  it('picks the same random place for the same song and date', () => {
    const s = song('x', [[25, 30], [40, 45], [70, 75], [90, 95]]);
    expect(placeStart(s, '2026-12-30')).toBe(placeStart(s, '2026-12-30'));
    expect(placeStart(song('y', [[1, 2], [5, 6]]), '2026-12-30')).toBeGreaterThanOrEqual(1);
  });
});

// The real catalog and the days pinned in songs/song-guess-manifest.json.
describe('the pinned manifest', () => {
  const read = (path: string) => readFileSync(new URL(`../songs/${path}`, import.meta.url), 'utf8');
  const index = JSON.parse(read('index.anime.json')) as (MenuSong & { file: string })[];
  const pool = index.flatMap((e) => {
    const ps = poolSong({ ...JSON.parse(read(e.file)), id: e.id, group: e.group, hidden: e.hidden }, e);
    return ps ? [ps] : [];
  });
  const songs = guessSongs(index, pool, (g) => JSON.parse(read(`${g}/group.json`)).excludeFrom?.includes('bubudle') ?? false);
  const manifest = JSON.parse(read('song-guess-manifest.json')) as GuessManifest;
  const byId = new Map(songs.map((s) => [s.id, s]));

  it('asks only about Love Live! songs', () => {
    expect(songs.some((s) => s.group === 'wug')).toBe(false);
  });

  it('only pins songs that are in the game, never a hidden one', () => {
    const hidden = new Set(index.filter((e) => e.hidden).map((e) => e.id));
    for (const kind of ['intro', 'place'] as const) {
      for (const [date, pin] of Object.entries(manifest[kind])) {
        expect(hidden.has(pin.s), `${kind} ${date}`).toBe(false);
        expect(byId.has(pin.s), `${kind} ${date} ${pin.s}`).toBe(true);
      }
    }
  });

  it('pins a clip start inside a timed line for every random-place day', () => {
    for (const [date, pin] of Object.entries(manifest.place)) {
      expect(byId.get(pin.s)!.lines.some((l) => l[0] === pin.t), `place ${date}`).toBe(true);
    }
  });

  it('has the days in a row from the first daily, and the pick reads back as pinned', () => {
    for (const kind of ['intro', 'place'] as const) {
      const days = Object.keys(manifest[kind]).sort();
      expect(days[0]).toBe(GUESS_START);
      days.forEach((d, i) => {
        expect(d).toBe(shiftDate(GUESS_START, i));
        const got = pickGuess(kind, d, songs, manifest)!;
        expect(got.song.id).toBe(manifest[kind][d].s);
      });
    }
  });

  it('keeps a song off the daily for a week after it was drawn', () => {
    for (const kind of ['intro', 'place'] as const) {
      const days = Object.keys(manifest[kind]).sort();
      days.forEach((d, i) => {
        const recent = days.slice(Math.max(0, i - 7), i).map((x) => manifest[kind][x].s);
        expect(recent.includes(manifest[kind][d].s), `${kind} ${d}`).toBe(false);
      });
    }
  });
});
