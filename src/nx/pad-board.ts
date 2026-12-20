/** A cast this small gets one row, and only units that are all there. */
export const SMALL_CAST = 5;

export interface Seat { id: number; row: number; col: number }

/** Where each singer sits: classic's columns, which put a year (or the group's
 *  usual running order) together. Someone who isn't in the song leaves their seat
 *  empty, so the others stay where they always are. */
export function seats(columns: number[][], cast: number[]): Seat[] {
  const here = new Set(cast);
  const cols = columns.filter((c) => c.some((id) => here.has(id)));
  const depth = Math.max(0, ...cols.map((c) => c.length));
  const rows = [...Array(depth).keys()].filter((r) => cols.some((c) => here.has(c[r])));
  const out: Seat[] = [];
  cols.forEach((c, col) => rows.forEach((r, row) => { if (here.has(c[r])) out.push({ id: c[r], row, col }); }));
  const placed = new Set(out.map((s) => s.id));
  cast.filter((id) => !placed.has(id)).forEach((id, i) => {
    const wide = Math.max(1, cols.length);
    out.push({ id, row: rows.length + Math.floor(i / wide), col: i % wide });
  });
  return out;
}

/** The same order in a single row. */
export function inLine(columns: number[][], cast: number[]): number[] {
  // Nijigasaki's board counts across its rows; the others run down the columns.
  const across = columns.length > 1 && columns[1][0] === columns[0][0] + 1;
  return seats(columns, cast)
    .sort((a, b) => (across ? a.row - b.row || a.col - b.col : a.col - b.col || a.row - b.row))
    .map((s) => s.id);
}
