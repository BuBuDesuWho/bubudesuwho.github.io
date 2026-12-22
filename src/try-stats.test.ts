import { describe, expect, it } from 'vitest';
import {
  accuracy, median, MIN_MIXUPS, MIN_PER_SINGER, MIN_TRIES, mixUps, singerSpeeds, speedTries, timeline, trend, type GroupTry,
} from './try-stats';

const t = (picks: number[], ans: number[], seconds?: number, over: Partial<GroupTry> = {}): GroupTry =>
  ({ group: 'g', line: 0, picks, ans, ...(seconds === undefined ? {} : { seconds }), ...over });
const times = (n: number, make: (i: number) => GroupTry) => Array.from({ length: n }, (_, i) => make(i));
const asIs = (group: string, id: number) => ({ group, id });

describe('median', () => {
  it('takes the middle, or halfway between the two', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('speedTries', () => {
  it('keeps timed solo lines named right', () => {
    const good = t([1], [1], 2);
    expect(speedTries([good, t([2], [1], 1), t([1], [1]), t([1, 2], [1, 2], 1)])).toEqual([good]);
  });
});

describe('accuracy', () => {
  it('waits for enough lines', () => {
    expect(accuracy(times(MIN_TRIES - 1, () => t([1], [1])))).toBeNull();
  });
  it('puts first tries next to where the same lines ended up', () => {
    const all = [...times(12, () => t([1], [1])), ...times(4, () => t([2], [1], undefined, { fixed: true })), ...times(4, () => t([2], [1]))];
    expect(accuracy(all)).toEqual({ lines: 20, first: 0.6, final: 0.8 });
  });
});

describe('trend', () => {
  const wobble = (i: number) => (i % 5) * 0.2;
  it('waits for two spans of enough answers', () => {
    expect(trend(times(59, () => t([], [])).map((_, i) => wobble(i)))).toBeNull();
  });
  it('compares the latest with the ones just before', () => {
    const v = [...Array(60).keys()].map((i) => (i < 30 ? 3 : 2) + wobble(i));
    expect(trend(v)).toMatchObject({ span: 30, before: 3.4, now: 2.4, way: 'faster' });
    expect(trend([...v].reverse())).toMatchObject({ way: 'slower' });
  });
  it('calls a difference chance could make the same', () => {
    const v = [...Array(60).keys()].map((i) => (i < 30 ? 2.15 : 2) + (i % 5));
    expect(trend(v)!.way).toBe('same');
  });
  it('looks at no more than the last 200', () => {
    expect(trend([...Array(500).keys()])!.span).toBe(100);
  });
});

describe('timeline', () => {
  it('needs three shares of ten, and stops at eight', () => {
    expect(timeline(Array(29).fill(1))).toEqual([]);
    expect(timeline([...Array(30).keys()])).toEqual([4.5, 14.5, 24.5]);
    expect(timeline(Array(500).fill(1))).toHaveLength(8);
  });
});

describe('singerSpeeds', () => {
  const singer = (id: number, s: number, n = MIN_PER_SINGER) => times(n, () => t([id], [id], s));
  it('ranks singers with enough lines, no one at both ends', () => {
    const all = [...singer(1, 1), ...singer(2, 2), ...singer(3, 3), ...singer(4, 4), ...singer(5, 0.1, MIN_PER_SINGER - 1)];
    const { fastest, slowest } = singerSpeeds(all, asIs)!;
    expect(fastest.map((s) => s.id)).toEqual([1, 2]);
    expect(slowest.map((s) => s.id)).toEqual([4, 3]);
  });
  it('waits for four of them', () => {
    expect(singerSpeeds([...singer(1, 1), ...singer(2, 2), ...singer(3, 3)], asIs)).toBeNull();
  });
  it('takes one singer in two groups together', () => {
    const half = MIN_PER_SINGER / 2;
    const split = [...times(half, () => t([1], [1], 1)), ...times(half, () => t([1], [1], 1, { group: 'g-extra' }))];
    const all = [...split, ...singer(2, 2), ...singer(3, 3), ...singer(4, 4)];
    expect(singerSpeeds(all, asIs)).toBeNull();
    expect(singerSpeeds(all, (_, id) => ({ group: 'g', id }))!.fastest[0]).toMatchObject({ id: 1, answers: MIN_PER_SINGER });
  });
});

describe('mixUps', () => {
  it('names who was picked for whom, out of the lines they sing', () => {
    const all = [...times(3, () => t([5], [4])), ...times(9, () => t([4], [4]))];
    expect(mixUps(all, asIs)).toEqual([{ picked: { group: 'g', id: 5 }, was: { group: 'g', id: 4 }, times: 3, of: 12 }]);
  });
  it('waits for a few of the same', () => {
    expect(mixUps(times(MIN_MIXUPS - 1, () => t([5], [4])), asIs)).toEqual([]);
  });
  it('reads a duet with one singer swapped', () => {
    expect(mixUps(times(3, () => t([1, 5], [1, 4])), asIs)[0]).toMatchObject({ picked: { id: 5 }, was: { id: 4 } });
  });
  it.each([['a missing singer', [1], [1, 4]], ['one too many', [4, 5], [4]], ['a guess at two', [5, 6], [4]], ['two swapped', [5, 6], [1, 4]]])(
    'says nothing for %s', (_, picks, ans) => {
      expect(mixUps(times(5, () => t(picks, ans)), asIs)).toEqual([]);
    });
});
