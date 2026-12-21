import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuessSong } from './songguess-daily';
import { withGuess } from './songguess-round';
import { NO_UNITS, RunState, buildRunShareText, cycleUnit, recencyWeight, sameSettings, loadBest, loadRun, newRun, nextSong, recordBest, runOver, runPool, runScore, saveRun } from './songguess-run';

const song = (id: string, group = 'aqours', lines: [number, number][] = [[2, 4], [30, 34], [61, 65]]): GuessSong =>
  ({ id, name: id, group, lines });
const pool = ['a', 'b', 'c'].map((id) => song(id));
/** Always takes the first choice, so draws follow the pool order. */
const first = () => 0;

const nameIt = (run: RunState, misses: string[] = []): RunState => {
  let r = run.round;
  for (const m of misses) r = withGuess(r, m);
  return { ...run, round: withGuess(r, run.round.songId) };
};

describe('settings', () => {
  const settings = { kind: 'intro' as const, group: 'aqours', length: 10 as const, units: NO_UNITS };
  const songs = [song('a', 'aqours'), song('b', 'aqours'), song('c', 'aqours'), song('d', 'aqours'), song('m', 'muse')];
  const unitOf = (s: { id: string }) => ({ a: 'guiltykiss', b: 'cyaron', c: 'group' } as Record<string, string>)[s.id] ?? null;
  const pool = (i: string[], e: string[]) => runPool(songs, { group: 'aqours', units: { i, e } }, undefined, unitOf).map((s) => s.id);

  it('keeps only the units picked, or leaves units out; a song no unit sings goes with leaving out, not keeping', () => {
    expect(pool([], [])).toEqual(['a', 'b', 'c', 'd']);
    expect(pool(['guiltykiss'], [])).toEqual(['a']);
    expect(pool(['guiltykiss', 'group'], [])).toEqual(['a', 'c']);
    expect(pool([], ['cyaron'])).toEqual(['a', 'c', 'd']);
    // On every group the unit filter doesn't apply.
    expect(runPool(songs, { group: 'all', units: { i: ['guiltykiss'], e: [] } }, undefined, unitOf)).toHaveLength(5);
  });

  it('cycles a unit through keep, leave out and off, as on Bubudle', () => {
    let u = cycleUnit(NO_UNITS, 'cyaron');
    expect(u).toEqual({ i: ['cyaron'], e: [] });
    u = cycleUnit(u, 'cyaron');
    expect(u).toEqual({ i: [], e: ['cyaron'] });
    expect(cycleUnit(u, 'cyaron')).toEqual(NO_UNITS);
  });

  it('tells settings apart, unit order aside', () => {
    expect(sameSettings(settings, { ...settings, units: { i: [], e: [] } })).toBe(true);
    expect(sameSettings({ ...settings, units: { i: ['a', 'b'], e: [] } }, { ...settings, units: { i: ['b', 'a'], e: [] } })).toBe(true);
    expect(sameSettings(settings, { ...settings, length: 5 })).toBe(false);
  });
});

describe('pool', () => {
  it('filters by top group, folding subunits in', () => {
    const songs = [song('a', 'aqours'), song('b', 'saint-aqours-snow'), song('c', 'muse')];
    const top = (s: string) => (s === 'saint-aqours-snow' ? 'aqours' : s);
    expect(runPool(songs, { group: 'aqours', units: NO_UNITS }, top).map((s) => s.id)).toEqual(['a', 'b']);
    expect(runPool(songs, { group: 'all', units: NO_UNITS }, top)).toHaveLength(3);
  });
});

describe('a run', () => {
  it('starts on a song with no guesses, and at 0:00 for the intro', () => {
    const run = newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    expect(run.round).toEqual({ songId: 'a', guesses: [], gaveUp: false });
    expect(run.start).toBe(0);
    expect(runScore(run)).toBe(0);
    expect(newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, [], first)).toBeNull();
  });

  it('starts a random-place clip at a timed line past the intro', () => {
    const run = newRun({ kind: 'place', group: 'all', length: 10, units: NO_UNITS }, pool, () => 0.99)!;
    expect([30, 61]).toContain(run.start);
  });

  it('moves on only after the song is named, counting the tries it took', () => {
    let run = newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    expect(nextSong(run, pool, first)).toBe(run);
    run = nameIt(run, ['x', 'y']);
    expect(runScore(run)).toBe(1);
    run = nextSong(run, pool, first);
    expect(run.solved).toEqual([3]);
    expect(run.round.songId).toBe('b');
    expect(runScore(run)).toBe(1);
  });

  it('asks every song once within a run before any repeats, and not the last song first after that', () => {
    let run = newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    const asked = [run.round.songId];
    for (let i = 0; i < 3; i++) { run = nextSong(nameIt(run), pool, first); asked.push(run.round.songId); }
    expect(asked.slice(0, 3).sort()).toEqual(['a', 'b', 'c']);
    expect(asked[3]).not.toBe(asked[2]);
    expect(run.asked).toEqual(asked);
  });

  it('draws the next song ahead, so its clip can load, and moves on to that song', () => {
    let run = newRun({ kind: 'place', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    expect(run.upcoming).toEqual({ songId: 'b', start: 30 });
    const ahead = { songId: 'c', start: 61 };
    run = nextSong(nameIt({ ...run, upcoming: ahead }), pool, first);
    expect(run.round.songId).toBe('c');
    expect(run.start).toBe(61);
    expect(run.asked).toEqual(['a', 'c']);
    expect(run.heard).toEqual(['a', 'c']);
    expect(run.upcoming?.songId).toBe('b');
  });

  it('opens a new run on the song drawn ahead, carrying over what was heard', () => {
    const big = ['a', 'b', 'c', 'd', 'e'].map((id) => song(id));
    const settings = { kind: 'intro' as const, group: 'all', length: 10 as const, units: NO_UNITS };
    const lost = { ...newRun(settings, big, first)!, heard: ['a', 'b'], round: { songId: 'b', guesses: [], gaveUp: true }, upcoming: { songId: 'd', start: 0 } };
    const next = newRun(settings, big, first, lost)!;
    expect(next.round.songId).toBe('d');
    expect(next.asked).toEqual(['d']);
    expect(next.heard).toEqual(['a', 'b', 'd']);
    expect(next.solved).toEqual([]);
  });

  it('weights songs heard lately down, without ruling them out', () => {
    expect(recencyWeight([], 'a')).toBe(1);
    expect(recencyWeight(['a'], 'a')).toBeCloseTo(0.05);
    expect(recencyWeight(['a', ...Array(40).fill('x')], 'a')).toBeGreaterThan(0.6);
    expect(recencyWeight(['a', ...Array(100).fill('x')], 'a')).toBeGreaterThan(0.9);

    // Over many fresh runs, the song just heard comes up far less than one not heard, but still comes up.
    const big = ['a', 'b', 'c', 'd'].map((id) => song(id));
    let seed = 1;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const after = { ...newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, big, first)!, heard: ['a'], upcoming: undefined };
    const count: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
    for (let i = 0; i < 4000; i++) count[newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, big, rng, after)!.round.songId]++;
    expect(count.a).toBeGreaterThan(0);
    expect(count.a * 5).toBeLessThan(count.b);
  });

  it('draws afresh when the song drawn ahead left the pool', () => {
    const run = newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    const next = nextSong(nameIt({ ...run, upcoming: { songId: 'gone', start: 0 } }), pool, first);
    expect(next.round.songId).toBe('b');
  });

  it('ends when a song gets away, by tries or by giving up', () => {
    const run = newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!;
    let r = run.round;
    for (const g of ['w', 'x', 'y', 'z']) r = withGuess(r, g);
    expect(runOver({ ...run, round: r })).toBe(true);
    expect(runOver({ ...run, round: { ...run.round, gaveUp: true } })).toBe(true);
    expect(runOver(run)).toBe(false);
  });
});

describe('share', () => {
  const labels = { kind: 'Intro', group: 'Aqours' };
  it('lists the tries per song and marks the one that got away', () => {
    let run = newRun({ kind: 'intro', group: 'aqours', length: 10, units: NO_UNITS }, pool, first)!;
    run = nextSong(nameIt(run), pool, first);
    run = nextSong(nameIt(run, ['q', 'r']), pool, first);
    run = { ...run, round: { ...run.round, gaveUp: true } };
    expect(buildRunShareText(run, labels, 'https://x.test/utadle.html', 5).split('\n'))
      .toEqual(['Utadle Endless (Intro · Aqours) · 2 in a row', '', '1️⃣3️⃣❌', '', 'Best: 5', 'https://x.test/utadle.html']);
  });

  it('leaves the best out when this run is the best', () => {
    const run = nameIt(newRun({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, pool, first)!);
    expect(buildRunShareText(run, labels, 'u', 1)).not.toContain('Best');
  });
});

describe('saved', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('restores a run only while its song is still in the game', () => {
    const run = newRun({ kind: 'place', group: 'muse', length: 10, units: NO_UNITS }, pool, first)!;
    saveRun(run);
    expect(loadRun(new Set(['a', 'b']))).toEqual(run);
    expect(loadRun(new Set(['b']))).toBeNull();
    saveRun(null);
    expect(loadRun(new Set(['a']))).toBeNull();
    localStorage.setItem('songguess-run', '{bad');
    expect(loadRun(new Set(['a']))).toBeNull();
  });

  it('keeps the best per clip type and group', () => {
    expect(recordBest({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, 3)).toBe(true);
    expect(recordBest({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS }, 2)).toBe(false);
    expect(loadBest({ kind: 'intro', group: 'all', length: 10, units: NO_UNITS })).toBe(3);
    expect(loadBest({ kind: 'place', group: 'all', length: 10, units: NO_UNITS })).toBe(0);
    // A shorter clip or a unit filter keeps its own best; the plain settings keep the original key.
    expect(loadBest({ kind: 'intro', group: 'all', length: 5, units: NO_UNITS })).toBe(0);
    expect(loadBest({ kind: 'intro', group: 'aqours', length: 10, units: { i: ['cyaron'], e: [] } })).toBe(0);
    expect(localStorage.getItem('songguess-best-intro-all')).toBe('3');
  });
});

describe('clip strip', () => {
  it('draws the same bars for the same seed, inside the height range', async () => {
    const { barHeights, STRIP_BARS } = await import('./songguess-viz');
    const a = barHeights('intro|2026-12-20');
    expect(a).toHaveLength(STRIP_BARS);
    expect(barHeights('intro|2026-12-20')).toEqual(a);
    expect(barHeights('intro|2026-12-21')).not.toEqual(a);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0.18);
    expect(Math.max(...a)).toBeLessThanOrEqual(1);
  });

  it('draws the clip\'s own loudness: its slice of the envelope, silence as stubs, past the end flat', async () => {
    const { clipLevels } = await import('./songguess-viz');
    // 4 s of silence, then 4 s at full, at ten readings a second.
    const env = Uint8Array.from({ length: 80 }, (_, i) => (i < 40 ? 0 : 255));
    expect(clipLevels(env, 0, 8, 4)).toEqual([0.08, 0.08, 1, 1]);
    // A clip from 2 s: two bars of silence then two loud, sliced from its own start.
    expect(clipLevels(env, 2, 4, 4)).toEqual([0.08, 0.08, 1, 1]);
    // Past the song's end the bars sit at the floor.
    expect(clipLevels(env, 6, 4, 4)).toEqual([1, 1, 0.08, 0.08]);
    // A quarter-loud reading is lifted by the curve to about half height.
    expect(clipLevels(Uint8Array.from([64]), 0, 0.1, 1)[0]).toBeCloseTo(0.54, 1);
  });
});
