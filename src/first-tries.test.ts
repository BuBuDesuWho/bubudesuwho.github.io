import { beforeEach, describe, expect, it } from 'vitest';
import { createFirstTries, LATE_PICK_S, type SongTick } from './first-tries';
import { LATE_S } from './nx/follow';

const line = (id: number, start: number, end: number, diff = 1) => ({ id, range: [start, end] as [number, number], diff });
const LINES = [line(0, 5, 8), line(1, 8, 10), line(2, 15, 18), line(3, 20, 22, 2)];

let tries = createFirstTries();
let now = 0;
let time = 0;
const FRAME = 1 / 60;

/** Let the song run to `to`, a frame at a time. */
function run(to: number, over: Partial<SongTick> = {}): void {
  while (time < to - 1e-9) {
    const step = Math.min(FRAME, to - time);
    time += step;
    now += (step * 1000) / (over.rate ?? 1);
    tries.tick({ time, now, seek: false, rate: 1, level: 1, hidden: false, answers: false, ...over });
  }
}
function seek(to: number): void {
  time = to;
  now += 16;
  tries.tick({ time, now, seek: true, rate: 1, level: 1, hidden: false, answers: false });
}
const pick = (id: number, fresh = true) => tries.pick(id, { time, now }, fresh);
const check = (id: number, picks = [1], shown = false) => tries.check([{ id, picks, ans: [1], shown }]);
/** The line's saved seconds, checking it right. */
const seconds = (id: number) => check(id)?.find((l) => l.line === id)?.seconds;

beforeEach(() => {
  tries = createFirstTries();
  now = 1000;
  time = 0;
  tries.open(LINES);
  seek(0);
});

describe('answer time', () => {
  it('runs from the line\'s start to the first pick', () => {
    run(6.5); pick(0);
    expect(seconds(0)).toBeCloseTo(1.5, 1);
  });

  it('is the first pick of a duet, not the last', () => {
    run(6); pick(0); run(7.5); pick(0);
    expect(tries.check([{ id: 0, picks: [1, 2], ans: [1, 2], shown: false }])![0].seconds).toBeCloseTo(1, 1);
  });

  it('counts a pick made just after the line, while the page still holds it', () => {
    expect(LATE_PICK_S).toBeGreaterThan(LATE_S);
    run(8 + LATE_S); pick(0);
    expect(seconds(0)).toBeCloseTo(3 + LATE_S, 1);
  });

  it('leaves out a later one', () => {
    run(8 + LATE_PICK_S + 0.1); pick(0);
    expect(seconds(0)).toBeUndefined();
  });

  it('leaves out a pick made before the line', () => {
    run(4); pick(0); run(6); pick(0);
    expect(seconds(0)).toBeUndefined();
  });

  it('leaves out a pick made while paused, or on a line with picks or its answer up', () => {
    run(6); pick(0, false);
    expect(seconds(0)).toBeUndefined();
  });

  it.each([0.6, 5])('leaves out a line paused in the middle for %s s', (pause) => {
    run(6); now += pause * 1000; run(6.5); pick(0);
    expect(seconds(0)).toBeUndefined();
  });

  it('counts a line that starts after a pause', () => {
    run(12); now += 60000; run(16); pick(2);
    expect(seconds(2)).toBeCloseTo(1, 1);
  });

  it('leaves out a stalled song that still reports ticks', () => {
    run(6);
    for (let i = 0; i < 60; i++) { now += 16; tries.tick({ time, now, seek: false, rate: 1, level: 1, hidden: false, answers: false }); }
    run(6.5); pick(0);
    expect(seconds(0)).toBeUndefined();
  });

  it.each([['its start', 5], ['a loop\'s lead-in', 4.6], ['its middle', 6]])('leaves out a line jumped to at %s', (_, to) => {
    seek(to); run(7); pick(0);
    expect(seconds(0)).toBeUndefined();
  });

  it('counts a line the song ran into well after a jump', () => {
    seek(13); run(16); pick(2);
    expect(seconds(2)).toBeCloseTo(1, 1);
  });

  it('leaves out a line heard before, whole or in part', () => {
    run(5.5); seek(2); run(6); pick(0);
    expect(seconds(0)).toBeUndefined();
    run(10); seek(2); run(9); pick(1);
    expect(seconds(1)).toBeUndefined();
  });

  it('leaves out other speeds, and a change of speed within the line', () => {
    run(9, { rate: 0.5 }); pick(1);
    expect(seconds(1)).toBeUndefined();
    run(15.5); run(16, { rate: 0.75 }); run(17); pick(2);
    expect(seconds(2)).toBeUndefined();
  });

  it('leaves out a line whose start came in a hidden tab, with or without ticks', () => {
    run(4); run(6, { hidden: true }); run(7); pick(0);
    expect(seconds(0)).toBeUndefined();
    now += 8000; time += 8; run(16); pick(2);
    expect(seconds(2)).toBeUndefined();
  });

  it('leaves out a line that wasn\'t asked at the level it went by at', () => {
    run(21); run(21.5, { level: 2 }); pick(3);
    expect(seconds(3)).toBeUndefined();
  });

  it('counts a harder line once its level is on', () => {
    run(12); run(21, { level: 2 }); pick(3);
    expect(seconds(3)).toBeCloseTo(1, 1);
  });

  it('isn\'t thrown by a position that drops to 0 for a frame', () => {
    run(5.5);
    now += 16; tries.tick({ time: 0, now, seek: false, rate: 1, level: 1, hidden: false, answers: false });
    time += 0.016; run(6); pick(0);
    expect(seconds(0)).toBeCloseTo(1, 1);
  });
});

describe('first try', () => {
  it('is the first checked answer; a later right one only marks it fixed', () => {
    run(6); pick(0);
    expect(check(0, [2])).toEqual([{ line: 0, picks: [2], ans: [1], seconds: expect.closeTo(1, 1) }]);
    expect(check(0, [3])).toBeNull();
    expect(check(0, [1])).toEqual([{ line: 0, picks: [2], ans: [1], seconds: expect.closeTo(1, 1), fixed: true }]);
    expect(check(0, [1])).toBeNull();
  });

  it('counts without a time', () => {
    pick(0, false);
    expect(check(0)).toEqual([{ line: 0, picks: [1], ans: [1] }]);
  });

  it('isn\'t a line with no picks', () => {
    expect(check(0, [])).toBeNull();
    expect(check(0)).toHaveLength(1);
  });

  it('is gone once the answer was shown, even if hidden again', () => {
    tries.show(0);
    expect(check(0)).toBeNull();
    expect(check(1, [1], true)).toBeNull();
  });

  it('isn\'t fixed by an answer that was shown', () => {
    check(0, [2]); tries.show(0);
    expect(check(0, [1])).toBeNull();
  });

  it('is gone for a line heard in rhythm mode or seen in the editor', () => {
    run(6, { answers: true });
    expect(check(0)).toBeNull();
    tries.open(LINES, true);
    expect(check(1)).toBeNull();
  });

  it('isn\'t a line restored from an earlier visit', () => {
    tries.restored(0);
    run(6); pick(0);
    expect(check(0)).toBeNull();
  });
});

describe('clearing the picks', () => {
  it('doesn\'t give a line a second first try, nor a second hearing', () => {
    run(16); check(1, [2]);
    tries.clear();
    seek(7); run(16); pick(2);
    expect(check(1, [1])![0]).toMatchObject({ picks: [2], fixed: true });
    expect(seconds(2)).toBeUndefined();
  });

  it('is a new play once the song starts over', () => {
    run(9); const first = check(0, [2]);
    tries.clear();
    seek(0); run(6); pick(0);
    const second = check(0);
    expect(second).not.toBe(first);
    expect(second).toEqual([{ line: 0, picks: [1], ans: [1], seconds: expect.closeTo(1, 1) }]);
  });

  it('undone, goes back to the same play', () => {
    run(9); const first = check(0, [2]);
    const saved = tries.save();
    tries.clear(); seek(0); run(9);
    tries.restore(saved);
    pick(1);
    expect(check(0, [1])).toBe(first);
    expect(seconds(1)).toBeUndefined();
  });
});
