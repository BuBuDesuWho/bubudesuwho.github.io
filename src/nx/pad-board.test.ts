import { describe, expect, it } from 'vitest';
import { fillLastRow, inLine, seats } from './pad-board';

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

describe('fillLastRow', () => {
  const seat = (id: number) => ({ id, row: Math.floor((id - 1) / 3), col: (id - 1) % 3 });
  const cast = (n: number) => Array.from({ length: n }, (_, i) => seat(i + 1));

  it('puts units beside a lone last singer and the rest in one row', () => {
    const fill = fillLastRow(cast(13), [4, 3])!;
    expect(fill.columns).toBe(15);
    expect(fill.singers[12]).toBe('5 / 1 / auto / span 5');
    expect(fill.units.slice(0, 3)).toEqual(['5 / 6 / auto / span 5', '5 / 11 / auto / span 5', '6 / 1 / auto / span 3']);
    expect(fill.units[6]).toBe('6 / 13 / auto / span 3');
  });

  it('leaves a board alone when no row would be saved', () => {
    expect(fillLastRow(cast(9), [3, 3])).toBeNull();
    expect(fillLastRow(cast(13), [4])).toBeNull();
    expect(fillLastRow(cast(11), [4, 3])).toBeNull();
  });
});
