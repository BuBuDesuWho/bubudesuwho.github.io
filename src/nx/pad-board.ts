/** A cast this small gets one row, and only units that are all there. */
export const SMALL_CAST = 5;
/** As many unit buttons as fit side by side on a phone. */
const MOST_UNDER = 5;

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

export interface PhoneFill { columns: number; singers: string[]; units: string[] }

/** On a phone, units take the seats left at the end of the singers' last row and the
 *  rest share one row under it. Grid areas for each, or null when that saves no row. */
export function fillLastRow(placed: Seat[], unitCols: number[]): PhoneFill | null {
  const cols = Math.max(0, ...placed.map((s) => s.col)) + 1;
  const last = Math.max(0, ...placed.map((s) => s.row));
  const free = cols - 1 - Math.max(...placed.filter((s) => s.row === last).map((s) => s.col));
  const units = unitCols.reduce((a, b) => a + b, 0);
  const under = units - free;
  if (!free || unitCols.length < 2 || under < 1 || under > MOST_UNDER) return null;
  // Fine enough to split evenly both ways: a singer spans `under` columns, a unit below spans `cols`.
  const area = (row: number, at: number, span: number) => `${row + 1} / ${at * span + 1} / auto / span ${span}`;
  return {
    columns: cols * under,
    singers: placed.map((s) => area(s.row, s.col, under)),
    units: Array.from({ length: units }, (_, i) => (i < free
      ? area(last, cols - free + i, under) : area(last + 1, i - free, cols))),
  };
}

/** The same order in a single row. */
export function inLine(columns: number[][], cast: number[]): number[] {
  // Nijigasaki's board counts across its rows; the others run down the columns.
  const across = columns.length > 1 && columns[1][0] === columns[0][0] + 1;
  return seats(columns, cast)
    .sort((a, b) => (across ? a.row - b.row || a.col - b.col : a.col - b.col || a.row - b.row))
    .map((s) => s.id);
}
