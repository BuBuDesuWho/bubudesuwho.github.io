import { describe, expect, it } from 'vitest';
import { walkRotation, lineKey, isSpotlightDay, SONG_GAP_DAYS, Spotlight } from './bubudle-rotation';
import { SPOTLIGHT_START, shiftDate } from './bubudle-daily';
import { isSingleRelease, isSpotlightLine, poolSong } from './bubudle-lines.js';

interface Line { songId: string; range: [number, number]; }

const poolOf = (n: number): Line[] =>
  Array.from({ length: n }, (_, i) => ({ songId: `song-${i}`, range: [i, i + 1] as [number, number] }));

const keyOf = (l: Line) => lineKey(l.songId, l.range);

/** Draw `days` consecutive days, carrying the rotation state forward. */
function draw(pool: Line[], days: number, scope = 'mode:anime', start = '2026-08-26') {
  const used = new Set<string>();
  const picks: Line[] = [];
  let cycle = 0;
  for (let i = 0; i < days; i++) {
    const date = shiftDate(start, i);
    const r = walkRotation(pool, keyOf, scope, used, cycle, date, date);
    cycle = r.cycle;
    picks.push(r.pick!);
  }
  return { picks, cycle, used };
}

describe('walkRotation', () => {
  it('never repeats a line within a cycle', () => {
    const pool = poolOf(50);
    const { picks } = draw(pool, 50);
    expect(new Set(picks.map(keyOf)).size).toBe(50);
  });

  it('uses every line exactly once per cycle', () => {
    const pool = poolOf(30);
    const { picks } = draw(pool, 30);
    expect(new Set(picks.map(keyOf))).toEqual(new Set(pool.map(keyOf)));
  });

  it('starts a new cycle once the pool is exhausted', () => {
    const pool = poolOf(10);
    const { picks, cycle } = draw(pool, 25);
    expect(cycle).toBe(2);
    // Each complete cycle is its own full permutation.
    expect(new Set(picks.slice(0, 10).map(keyOf)).size).toBe(10);
    expect(new Set(picks.slice(10, 20).map(keyOf)).size).toBe(10);
  });

  it('is deterministic for the same date and scope', () => {
    const pool = poolOf(40);
    expect(draw(pool, 15).picks.map(keyOf)).toEqual(draw(pool, 15).picks.map(keyOf));
  });

  it('gives different scopes different orderings', () => {
    const pool = poolOf(40);
    const a = draw(pool, 10, 'mode:anime').picks.map(keyOf);
    const b = draw(pool, 10, 'group:aqours').picks.map(keyOf);
    expect(a).not.toEqual(b);
  });

  it('walking a date range in one call matches walking it day by day', () => {
    const pool = poolOf(40);
    const stepwise = draw(pool, 12).picks.map(keyOf);
    const oneShot = walkRotation(pool, keyOf, 'mode:anime', new Set(), 0,
      '2026-08-26', shiftDate('2026-08-26', 11));
    expect(keyOf(oneShot.pick!)).toBe(stepwise[stepwise.length - 1]);
  });

  it('excludes lines already used, so a resumed walk skips them', () => {
    const pool = poolOf(20);
    const used = new Set(pool.slice(0, 19).map(keyOf));   // only one line left
    const r = walkRotation(pool, keyOf, 'mode:anime', used, 0, '2026-08-26', '2026-08-26');
    expect(keyOf(r.pick!)).toBe(keyOf(pool[19]));
    expect(r.cycle).toBe(0);
  });

  it('picks up new lines added to the pool mid-cycle', () => {
    const pool = poolOf(20);
    const used = new Set(pool.map(keyOf));   // whole original pool consumed
    const grown = [...pool, { songId: 'new-song', range: [99, 100] as [number, number] }];
    const r = walkRotation(grown, keyOf, 'mode:anime', used, 0, '2026-08-26', '2026-08-26');
    // The one unused line wins outright — no reset needed.
    expect(keyOf(r.pick!)).toBe('new-song|99|100');
    expect(r.cycle).toBe(0);
  });

  it('returns null for an empty pool rather than throwing', () => {
    const r = walkRotation<Line>([], keyOf, 'mode:anime', new Set(), 0, '2026-08-26', '2026-08-26');
    expect(r.pick).toBeNull();
  });
});

// Songs with several lines each, a third of the lines marked as spotlight lines.
interface SongLine extends Line { spot: boolean; }
const songsOf = (songs: number, perSong: number): SongLine[] =>
  Array.from({ length: songs * perSong }, (_, i) => ({
    songId: `song-${Math.floor(i / perSong)}`, range: [i, i + 1] as [number, number], spot: i % 3 === 0,
  }));
const spotOf = (): Spotlight<SongLine> => ({ songOf: (l) => l.songId, isSpot: (l) => l.spot, recent: new Map() });

function drawSpot(pool: SongLine[], days: number, start: string, scope = 'mode:anime') {
  const used = new Set<string>();
  const spot = spotOf();
  const picks: { date: string; line: SongLine }[] = [];
  let cycle = 0;
  for (let i = 0; i < days; i++) {
    const date = shiftDate(start, i);
    const r = walkRotation(pool, keyOf, scope, used, cycle, date, date, spot);
    cycle = r.cycle;
    picks.push({ date, line: r.pick! });
  }
  return { picks, spot };
}

describe('walkRotation spotlight rule', () => {
  it('changes nothing before SPOTLIGHT_START', () => {
    const pool = songsOf(30, 5);
    const start = shiftDate(SPOTLIGHT_START, -40);
    const plain = draw(pool, 40, 'mode:anime', start).picks.map(keyOf);
    const spot = drawSpot(pool, 40, start).picks.map((p) => keyOf(p.line));
    expect(spot).toEqual(plain);
  });

  it('never draws a song again within SONG_GAP_DAYS days', () => {
    const { picks } = drawSpot(songsOf(40, 6), 120, SPOTLIGHT_START);
    picks.forEach((p, i) => {
      for (let j = Math.max(0, i - SONG_GAP_DAYS); j < i; j++) {
        expect(picks[j].line.songId, p.date).not.toBe(p.line.songId);
      }
    });
  });

  it('draws only spotlight lines on spotlight days while any are left', () => {
    const { picks } = drawSpot(songsOf(40, 6), 60, SPOTLIGHT_START);
    const spotDays = picks.filter((p) => isSpotlightDay('mode:anime', p.date));
    expect(spotDays.length).toBeGreaterThan(15);
    for (const p of spotDays) expect(p.line.spot, p.date).toBe(true);
  });

  it('keeps the no-repeat guarantee: every line once per cycle', () => {
    const pool = songsOf(12, 5);
    const { picks } = drawSpot(pool, 60, SPOTLIGHT_START);
    expect(new Set(picks.map((p) => keyOf(p.line)))).toEqual(new Set(pool.map(keyOf)));
  });

  it('falls back to any unused line when the rule would leave none', () => {
    // One song, no spotlight lines: the gap and spotlight filters would both empty the choice.
    const pool = songsOf(1, 4).map((l) => ({ ...l, spot: false }));
    const { picks } = drawSpot(pool, 4, SPOTLIGHT_START);
    expect(new Set(picks.map((p) => keyOf(p.line))).size).toBe(4);
  });

  it('reads the song gap from days before the walk', () => {
    const pool = songsOf(2, 4);
    const spot = spotOf();
    spot.recent.set(shiftDate(SPOTLIGHT_START, -1), 'song-0');
    const r = walkRotation(pool, keyOf, 'mode:anime', new Set(), 0, SPOTLIGHT_START, SPOTLIGHT_START, spot);
    expect(r.pick!.songId).toBe('song-1');
  });

  it('is the same walked in one call or day by day', () => {
    const pool = songsOf(30, 5);
    const stepwise = drawSpot(pool, 20, SPOTLIGHT_START).picks.map((p) => keyOf(p.line));
    const oneShot = walkRotation(pool, keyOf, 'mode:anime', new Set(), 0, SPOTLIGHT_START, shiftDate(SPOTLIGHT_START, 19), spotOf());
    expect(keyOf(oneShot.pick!)).toBe(stepwise[19]);
  });
});

describe('spotlight lines', () => {
  it('counts a single\'s A and B sides, and singles with no track number', () => {
    expect(isSingleRelease({ releaseType: 'Single', trackPosition: 1 })).toBe(true);
    expect(isSingleRelease({ releaseType: 'Single', trackPosition: 2 })).toBe(true);
    expect(isSingleRelease({ releaseType: 'Single' })).toBe(true);
    expect(isSingleRelease({ releaseType: 'Single', trackPosition: 3 })).toBe(false);
    expect(isSingleRelease({ releaseType: 'Album', trackPosition: 1 })).toBe(false);
    expect(isSingleRelease({})).toBe(false);
    expect(isSingleRelease(undefined)).toBe(false);
  });

  it('wants one singer for at least two seconds', () => {
    expect(isSpotlightLine([2], [10, 12])).toBe(true);
    expect(isSpotlightLine([2], [10, 11.9])).toBe(false);
    expect(isSpotlightLine([2, 3], [10, 14])).toBe(false);
  });

  it('marks them by position in the pool song, only for a single', () => {
    const song = {
      id: 's', group: 'aqours' as const,
      lines: [
        { lyric: 'a', ans: [1], range: [0, 3] },
        { lyric: 'b', ans: [1, 2], range: [3, 6] },
        { lyric: 'c', ans: [2], range: [6, 7] },
        { lyric: 'd', ans: [3], range: [7, 10] },
      ],
    };
    expect(poolSong(song as never, { releaseType: 'Single', trackPosition: 1 })!.spot).toEqual([0, 3]);
    expect(poolSong(song as never, { releaseType: 'Album' })!.spot).toBeUndefined();
    expect(poolSong(song as never)!.spot).toBeUndefined();
  });
});

describe('lineKey', () => {
  it('distinguishes two lines of the same song', () => {
    expect(lineKey('a', [1, 2])).not.toBe(lineKey('a', [1, 3]));
  });

  it('distinguishes the same timings in different songs', () => {
    expect(lineKey('a', [1, 2])).not.toBe(lineKey('b', [1, 2]));
  });
});
