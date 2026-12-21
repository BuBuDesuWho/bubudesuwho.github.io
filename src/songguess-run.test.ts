import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuessSong } from './songguess-daily';
import { withGuess } from './songguess-round';
import { RunState, buildRunShareText, loadBest, loadRun, newRun, nextSong, recordBest, runOver, runPool, runScore, saveRun } from './songguess-run';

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

describe('pool', () => {
  it('filters by top group, folding subunits in', () => {
    const songs = [song('a', 'aqours'), song('b', 'saint-aqours-snow'), song('c', 'muse')];
    const top = (s: string) => (s === 'saint-aqours-snow' ? 'aqours' : s);
    expect(runPool(songs, 'aqours', top).map((s) => s.id)).toEqual(['a', 'b']);
    expect(runPool(songs, 'all', top)).toHaveLength(3);
  });
});

describe('a run', () => {
  it('starts on a song with no guesses, and at 0:00 for the intro', () => {
    const run = newRun({ kind: 'intro', group: 'all' }, pool, first)!;
    expect(run.round).toEqual({ songId: 'a', guesses: [], gaveUp: false });
    expect(run.start).toBe(0);
    expect(runScore(run)).toBe(0);
    expect(newRun({ kind: 'intro', group: 'all' }, [], first)).toBeNull();
  });

  it('starts a random-place clip at a timed line past the intro', () => {
    const run = newRun({ kind: 'place', group: 'all' }, pool, () => 0.99)!;
    expect([30, 61]).toContain(run.start);
  });

  it('moves on only after the song is named, counting the tries it took', () => {
    let run = newRun({ kind: 'intro', group: 'all' }, pool, first)!;
    expect(nextSong(run, pool, first)).toBe(run);
    run = nameIt(run, ['x', 'y']);
    expect(runScore(run)).toBe(1);
    run = nextSong(run, pool, first);
    expect(run.solved).toEqual([3]);
    expect(run.round.songId).toBe('b');
    expect(runScore(run)).toBe(1);
  });

  it('asks every song once before any repeats, and not the last song first after that', () => {
    let run = newRun({ kind: 'intro', group: 'all' }, pool, first)!;
    const asked = [run.round.songId];
    for (let i = 0; i < 3; i++) { run = nextSong(nameIt(run), pool, first); asked.push(run.round.songId); }
    expect(asked.slice(0, 3).sort()).toEqual(['a', 'b', 'c']);
    expect(asked[3]).not.toBe(asked[2]);
    expect(run.used).toEqual([asked[3]]);
  });

  it('draws the next song ahead, so its clip can load, and moves on to that song', () => {
    let run = newRun({ kind: 'place', group: 'all' }, pool, first)!;
    expect(run.upcoming).toEqual({ songId: 'b', start: 30 });
    const ahead = { songId: 'c', start: 61 };
    run = nextSong(nameIt({ ...run, upcoming: ahead }), pool, first);
    expect(run.round.songId).toBe('c');
    expect(run.start).toBe(61);
    expect(run.used).toEqual(['a', 'c']);
    expect(run.upcoming?.songId).toBe('b');
  });

  it('keeps a lost run\'s songs asked, so the next run starts on new ones, with the song drawn ahead', () => {
    const big = ['a', 'b', 'c', 'd', 'e'].map((id) => song(id));
    const settings = { kind: 'intro' as const, group: 'all' };
    const lost = { ...newRun(settings, big, first)!, used: ['a', 'b'], round: { songId: 'b', guesses: [], gaveUp: true }, upcoming: { songId: 'd', start: 0 } };
    const next = newRun(settings, big, first, lost)!;
    expect(next.round.songId).toBe('d');
    expect(next.used).toEqual(['a', 'b', 'd']);
    expect(next.solved).toEqual([]);
    expect(next.upcoming?.songId).toBe('c');
    // Once every song is asked, the cycle starts over.
    const spent = newRun(settings, big, first, { ...lost, used: ['a', 'b', 'c', 'd', 'e'], upcoming: undefined })!;
    expect(spent.used).toHaveLength(1);
  });

  it('draws afresh when the song drawn ahead left the pool', () => {
    const run = newRun({ kind: 'intro', group: 'all' }, pool, first)!;
    const next = nextSong(nameIt({ ...run, upcoming: { songId: 'gone', start: 0 } }), pool, first);
    expect(next.round.songId).toBe('b');
  });

  it('ends when a song gets away, by tries or by giving up', () => {
    const run = newRun({ kind: 'intro', group: 'all' }, pool, first)!;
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
    let run = newRun({ kind: 'intro', group: 'aqours' }, pool, first)!;
    run = nextSong(nameIt(run), pool, first);
    run = nextSong(nameIt(run, ['q', 'r']), pool, first);
    run = { ...run, round: { ...run.round, gaveUp: true } };
    expect(buildRunShareText(run, labels, 'https://x.test/utadle.html', 5).split('\n'))
      .toEqual(['Utadle Endless (Intro · Aqours) · 2 in a row', '', '1️⃣3️⃣❌', '', 'Best: 5', 'https://x.test/utadle.html']);
  });

  it('leaves the best out when this run is the best', () => {
    const run = nameIt(newRun({ kind: 'intro', group: 'all' }, pool, first)!);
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
    const run = newRun({ kind: 'place', group: 'muse' }, pool, first)!;
    saveRun(run);
    expect(loadRun(new Set(['a', 'b']))).toEqual(run);
    expect(loadRun(new Set(['b']))).toBeNull();
    saveRun(null);
    expect(loadRun(new Set(['a']))).toBeNull();
    localStorage.setItem('songguess-run', '{bad');
    expect(loadRun(new Set(['a']))).toBeNull();
  });

  it('keeps the best per clip type and group', () => {
    expect(recordBest({ kind: 'intro', group: 'all' }, 3)).toBe(true);
    expect(recordBest({ kind: 'intro', group: 'all' }, 2)).toBe(false);
    expect(loadBest({ kind: 'intro', group: 'all' })).toBe(3);
    expect(loadBest({ kind: 'place', group: 'all' })).toBe(0);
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
});
