import { describe, expect, it } from 'vitest';
import { revealPlan } from './bubudle-reveal';

describe('revealPlan', () => {
  it('turns a single answer at once', () => {
    expect(revealPlan([3], [], [1, 2, 3])).toEqual({ answer: [3], missed: [], delays: [0] });
  });
  it('marks only the wrong part of the last guess as missed', () => {
    const p = revealPlan([1, 2], [2, 5], [1, 2, 3, 4, 5]);
    expect(p.answer).toEqual([1, 2]);
    expect(p.missed).toEqual([5]);
    expect(p.delays).toEqual([0, 70]);
  });
  it('keeps a whole-group line inside the beat before the stats dialog', () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const { delays } = revealPlan(ids, [], ids);
    expect(delays).toHaveLength(9);
    expect(Math.max(...delays)).toBe(420);
  });
});
