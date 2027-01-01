// Two saves of one player made into one, with nothing either had won or done
// lost. A save is the site's localStorage as it is, key to raw text.
//
// Progress comes out the same whichever save is `mine`, and merging the same two
// again changes nothing. Whatever isn't progress is a setting, and `mine` keeps its own.

import { localeDateOrder, parseStoredDate } from './achievements';
import { mergeAlbums, parseAlbum } from './album-save';
import { MAX_ATTEMPTS } from './bubudle-share';
import { packFavorites, parseFavorites } from './favorite';
import { dayAfter, parseCards, STEPS, type Card } from './learn/logic';
import { isBetterWhosingsRun, isHistTuple, parseTryTuples, type WhosingsResults, type WhosingsRun } from './storage';

export type Save = Record<string, string>;
type Merge = (mine: string, other: string) => string;
type Table = Record<string, unknown>;

const text = (x: unknown): string => JSON.stringify(x) ?? '';

function read(raw: string | undefined): unknown {
  try { return JSON.parse(raw ?? 'null'); } catch { return null; }
}
const list = (raw: string): string[] => {
  const all = read(raw);
  return Array.isArray(all) ? all.filter((x): x is string => typeof x === 'string') : [];
};
const table = (raw: string | undefined): Table => {
  const all = read(raw);
  return all && typeof all === 'object' && !Array.isArray(all) ? all as Table : {};
};

/** The one worth more by the first figure that differs. A dead heat goes by the text, so both sides agree on it. */
function better<T>(a: T, b: T, worth: (x: T) => (number | string)[]): T {
  const [x, y] = [[...worth(a), text(a)], [...worth(b), text(b)]];
  const at = x.findIndex((v, i) => v !== y[i]);
  return at < 0 || x[at] > y[at] ? a : b;
}

/** Two tables as one, with `pick` for what both have. */
function mergeTables<T>(a: Record<string, T>, b: Record<string, T>, pick: (x: T, y: T) => T): string {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return text(Object.fromEntries(keys.map((k) => [k, !(k in a) ? b[k] : !(k in b) ? a[k] : pick(a[k], b[k])])));
}

// ─── Records in play order ──────────────────────────────────────────

/** What `b` has beyond `a`. The same record twice on one side is two plays; one on each side is one play. */
function beyond<T>(a: T[], b: T[]): T[] {
  const have = new Map<string, number>();
  for (const x of a) have.set(text(x), (have.get(text(x)) ?? 0) + 1);
  return b.filter((x) => {
    const left = have.get(text(x)) ?? 0;
    if (left) have.set(text(x), left - 1);
    return !left;
  });
}

const order = localeDateOrder();
/** The day a record was saved on, or '' (before every day) when it can't be told. */
const dayOf = (date: string): string => parseStoredDate(date, order) ?? parseStoredDate(date, 'dmy') ?? parseStoredDate(date, 'mdy') ?? '';

function byDay<T extends [string, ...unknown[]]>(records: T[]): Map<string, T[]> {
  const days = new Map<string, T[]>();
  for (const r of records) {
    const day = dayOf(r[0]);
    const same = days.get(day);
    if (same) same.push(r);
    else days.set(day, [r]);
  }
  return days;
}

/** Records only carry a day, so within one each side's own order is kept and the sides follow one another. */
function mergeRecords<T extends [string, ...unknown[]]>(a: T[], b: T[]): T[] {
  const [mine, other] = [byDay(a), byDay(b)];
  return [...new Set([...mine.keys(), ...other.keys()])].sort().flatMap((day) => {
    const [x, y] = [mine.get(day) ?? [], other.get(day) ?? []];
    const [onlyX, onlyY] = [beyond(y, x), beyond(x, y)];
    // A side that already holds the other's keeps its order: that's what makes a second merge change nothing.
    const xFirst = !onlyY.length !== !onlyX.length ? !onlyY.length : text(x) <= text(y);
    return xFirst ? [...x, ...onlyY] : [...y, ...onlyX];
  });
}

/** Throws on an incoming log that isn't one: the plays in it would go missing without a word. */
const mergeHist: Merge = (mine, other) => {
  let news: unknown;
  try { news = JSON.parse(other); } catch { throw new Error('Bad hist payload (invalid JSON).'); }
  if (!Array.isArray(news)) throw new Error('Bad hist payload (not an array).');
  if (!news.every(isHistTuple)) throw new Error('Bad hist entry shape.');
  const was = read(mine);
  return text(mergeRecords(Array.isArray(was) ? was.filter(isHistTuple) : [], news));
};

// ─── One rule per key ───────────────────────────────────────────────

const mergeSet: Merge = (a, b) => text([...new Set([...list(a), ...list(b)])].sort());

const higher: Merge = (a, b) => (Number(b) > Number(a) || Number.isNaN(Number(a)) ? b : a);

const numbers = (raw: string): Record<string, number> =>
  Object.fromEntries(Object.entries(table(raw)).filter((e): e is [string, number] => typeof e[1] === 'number'));

/** A card doesn't say when it was last seen, but its wait counts from that day. */
const reviewed = (c: Card): string => dayAfter(c.due, -(STEPS[c.box] ?? 0));

/** A finished day only: a solved one, then one played on its own day, then the fewest guesses. */
const mergeDaily: Merge = (a, b) => better(a, b, (raw) => {
  const r = table(raw);
  return [Array.isArray(r.guesses) ? 1 : 0, r.correct === true ? 1 : 0, r.archive ? 0 : 1, Array.isArray(r.guesses) ? -r.guesses.length : 0];
});

/** Utadle saves a day from its first guess: solved, then finished, then furthest along. */
const mergeRound: Merge = (a, b) => better(a, b, (raw) => {
  const r = table(raw);
  if (!Array.isArray(r.guesses)) return [0, 0, 0, 0];
  const [won, over] = [r.guesses.includes(r.songId), r.gaveUp === true || r.guesses.length >= MAX_ATTEMPTS];
  return [won ? 3 : over ? 2 : 1, r.archive ? 0 : 1, won ? -r.guesses.length : r.guesses.length, 0];
});

/** Dailies left part way: the one with more guesses in it. */
const mergeOpen: Merge = (a, b) => mergeTables(table(a), table(b), (x, y) =>
  better(x, y, (o) => [list(text((o as Table | null)?.guesses)).length]));

const mergeWhosings: Merge = (a, b) => mergeTables(table(a) as WhosingsResults, table(b) as WhosingsResults, (x, y) => {
  if (!x?.last || !y?.last) return x?.last ? x : y;
  const best = (p?: WhosingsRun, q?: WhosingsRun): WhosingsRun | undefined => {
    if (!p || !q) return p ?? q;
    const [up, down] = [isBetterWhosingsRun(p, q), isBetterWhosingsRun(q, p)];
    return up === down ? better(p, q, (r) => [r.date]) : up ? p : q;
  };
  const top = best(x.best, y.best);
  return { last: better(x.last, y.last, (r) => [r.date]), ...(top ? { best: top } : {}) };
});

/** The Learn page's own settings, and the songs opened there, which its Started list is made of. */
const mergeView: Merge = (a, b) => {
  const recent = [...new Set([a, b].flatMap((raw) => list(text(table(raw).recent))))];
  return text({ ...table(b), ...table(a), recent });
};

/** Changed on two devices: the one syncing now has its own, and the other's for the groups it has none in. */
const mergeFavorites: Merge = (a, b) => {
  const mine = parseFavorites(a);
  const all = [...mine, ...parseFavorites(b).filter((f) => !mine.some((m) => m.group === f.group))];
  return all.length ? packFavorites(all) : a;
};

const RULES: [key: RegExp, merge: Merge][] = [
  [/^(extra:)?hist$/, mergeHist],
  [/^first-tries$/, (a, b) => text(mergeRecords(parseTryTuples(a), parseTryTuples(b)))],
  [/^learn-album$/, (a, b) => text(mergeAlbums(parseAlbum(a), parseAlbum(b)))],
  [/^(learn-known|learn-dome|learn-dome-sung|play-cleared|feat-marks|(extra:)?fav-songs)$/, mergeSet],
  [/^learn-view$/, mergeView],
  [/^favorite-member$/, mergeFavorites],
  [/^learn-best$/, (a, b) => mergeTables(numbers(a), numbers(b), Math.max)],
  [/^learn-cards$/, (a, b) => mergeTables(parseCards(a), parseCards(b), (x, y) => better(x, y, (c) => [reviewed(c), c.box]))],
  [/^whosings-results$/, mergeWhosings],
  [/^bubudle-daily-.+-\d{4}-\d\d-\d\d$/, mergeDaily],
  [/^bubudle-open$/, mergeOpen],
  [/^songguess-(intro|place)-\d{4}-\d\d-\d\d$/, mergeRound],
  // Bubudle's own streak counts Infinite too, so the dailies can't rebuild it. The daily streaks are never saved:
  // every page works them out from the days above.
  [/^(bubudle-streak|songguess-best-.+)$/, higher],
];

/** Progress and the favorite singer, as against a setting: what syncing carries between devices. */
export const isProgress = (key: string): boolean => RULES.some(([k]) => k.test(key)) || /^.+-(selections|checked)$/.test(key);

const picked = (p: unknown): boolean => Array.isArray(p) && p.length > 0;

/** A song's picks and which of them were checked go together, line by line. Where both picked, a checked line beats an
 *  unchecked one, then the side with more of the song filled in has it. */
function mergeSongPicks(song: string, mine: Save, other: Save): Save {
  const [sel, chk] = [`${song}-selections`, `${song}-checked`];
  const side = (save: Save) => {
    const picks = table(save[sel]);
    const filled = Object.values(picks).filter(picked).length;
    return { picks, checked: table(save[chk]), filled };
  };
  const [a, b] = [side(mine), side(other)];
  const picks: Table = {};
  const checked: Table = {};
  for (const line of [...new Set([...Object.keys(a.picks), ...Object.keys(b.picks)])].sort()) {
    const from = better(a, b, (s) => [picked(s.picks[line]) ? 1 : 0, s.checked[line] ? 1 : 0, s.filled, text(s.picks[line])]);
    picks[line] = from.picks[line] ?? [];
    if (from.checked[line]) checked[line] = from.checked[line];
  }
  return { [sel]: text(picks), ...(mine[chk] ?? other[chk] ? { [chk]: text(checked) } : {}) };
}

/** Everything in both. */
export function mergeSaves(mine: Save, other: Save): Save {
  const out: Save = { ...other, ...mine };
  for (const [key, value] of Object.entries(other)) {
    const merge = RULES.find(([k]) => k.test(key))?.[1];
    if (merge && mine[key] !== value && (key in mine || merge === mergeHist)) out[key] = merge(mine[key] ?? '[]', value);
    const song = /^(.+)-(?:selections|checked)$/.exec(key)?.[1];
    if (song && mine[key] !== value && [`${song}-selections`, `${song}-checked`].some((k) => k in mine)) Object.assign(out, mergeSongPicks(song, mine, other));
  }
  return out;
}
