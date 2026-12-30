import { describe, expect, it } from 'vitest';
import { frontGirls } from './front-girls';

const pictures = { 1: ['a1', 'a2'], 2: ['b1', 'b2'], 3: ['c1'], 4: ['d1'], 5: ['e1'] };
const usual = [1, 2, 3];

describe('frontGirls', () => {
  it('shows the usual faces before anything is won', () => {
    expect(frontGirls(pictures, [], usual)).toEqual([1, 2, 3]);
  });
  it('puts the newest picture won first, each girl once', () => {
    expect(frontGirls(pictures, ['d1', 'b2', 'e1', 'b1'], usual)).toEqual([2, 5, 4]);
  });
  it('fills up with usual faces', () => {
    expect(frontGirls(pictures, ['d1'], usual)).toEqual([4, 1, 2]);
  });
  it('keeps the favorite in the middle', () => {
    expect(frontGirls(pictures, ['d1'], usual, 3)).toEqual([3, 4, 1]);
  });
  it('ignores pictures of another group and a favorite without any', () => {
    expect(frontGirls(pictures, ['z9'], usual, 13)).toEqual([1, 2, 3]);
  });
});
