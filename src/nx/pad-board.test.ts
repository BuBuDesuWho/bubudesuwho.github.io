import { describe, expect, it } from 'vitest';
import { inLine, seats } from './pad-board';

const MUSE = [[1, 3, 4], [6, 5, 8], [9, 7, 2]];
const NIJI = [[1, 4, 7, 10], [2, 5, 8, 11], [3, 6, 9, 12]];
const grid = (columns: number[][], cast: number[]) => {
  const out: (number | undefined)[][] = [];
  for (const s of seats(columns, cast)) (out[s.row] ??= [])[s.col] = s.id;
  return out.map((r) => Array.from(r));
};

describe('singer board', () => {
  it('keeps classic\'s places', () => {
    expect(grid(MUSE, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([[1, 6, 9], [3, 5, 7], [4, 8, 2]]);
  });
  it('drops a row nobody is in', () => {
    expect(grid(NIJI, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
  });
  it('leaves an absent singer\'s place empty', () => {
    expect(grid(MUSE, [1, 2, 4, 5, 6, 7, 8, 9])).toEqual([[1, 6, 9], [undefined, 5, 7], [4, 8, 2]]);
  });
  it('seats guests after everyone else', () => {
    expect(seats(NIJI, [1, 2, 3, 13])).toContainEqual({ id: 13, row: 1, col: 0 });
  });
  it('lines a small cast up in the same order', () => {
    expect(inLine(MUSE, [2, 6, 9])).toEqual([6, 9, 2]);
    expect(inLine(NIJI, [2, 6, 8, 9])).toEqual([2, 6, 8, 9]);
  });
});
