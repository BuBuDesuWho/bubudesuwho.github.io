import { describe, expect, it } from 'vitest';
import { followClock, karaokeProgress, SweepClock } from './bubudle-karaoke';

describe('karaokeProgress', () => {
  const range: [number, number] = [10, 14];
  it('runs 0 to 1 across the sung part', () => {
    expect(karaokeProgress(10, range)).toBe(0);
    expect(karaokeProgress(12, range)).toBe(0.5);
    expect(karaokeProgress(14, range)).toBe(1);
  });
  it('is clamped in the lead-in and the tail', () => {
    expect(karaokeProgress(9.5, range)).toBe(0);
    expect(karaokeProgress(15, range)).toBe(1);
  });
  it('copes with an empty range', () => {
    expect(karaokeProgress(9, [10, 10])).toBe(0);
    expect(karaokeProgress(10, [10, 10])).toBe(1);
  });
});

describe('followClock', () => {
  /** Play from 5 s at 60 fps with the element reporting every `stepMs`. */
  function play(ms: number, stepMs: number): number[] {
    let c: SweepClock | null = null;
    const shown: number[] = [];
    for (let t = 0; t <= ms; t += 16) {
      c = followClock(c, 5 + (Math.floor(t / stepMs) * stepMs) / 1000, t);
      shown.push(c.shown);
    }
    return shown;
  }

  it('moves evenly when the element reports four times a second', () => {
    const shown = play(3000, 240).slice(20);
    const steps = shown.slice(1).map((s, i) => s - shown[i]);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThan(0.05);
    expect(Math.abs(shown[shown.length - 1] - 8)).toBeLessThan(0.25);
  });

  it('jumps on a seek or a replay, in either direction', () => {
    const c: SweepClock = { raw: 12, movedAt: 1000, shown: 12, at: 1000 };
    expect(followClock(c, 5, 1016).shown).toBe(5);
    expect(followClock(c, 20, 1016).shown).toBe(20);
  });

  it('waits while the audio has not started or is buffering', () => {
    let c = followClock(null, 5, 0);
    for (let t = 16; t < 200; t += 16) c = followClock(c, 5, t);
    expect(c.shown).toBe(5);
    c = followClock({ raw: 7, movedAt: 0, shown: 7.2, at: 400 }, 7, 900);
    expect(c.shown).toBe(7.2);
  });
});
