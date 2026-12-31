import { findLastIndex } from './utils';
import { storageKey } from './extra';

const MAXHIST = 10000;

export function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function getStorage(key: string): string | null {
  if (!hasLocalStorage()) return null;
  try {
    return localStorage.getItem(storageKey(key));
  } catch {
    return null;
  }
}

const savedListeners: ((key: string) => void)[] = [];
/** Told of every key the site writes or removes, for syncing and the menu. */
export function onSaved(tell: (key: string) => void): void { savedListeners.push(tell); }

/** False when the write didn't stick, most often QuotaExceededError once
 *  `hist` grows toward the ~5 MB origin limit. */
export function setStorage(key: string, value: string): boolean {
  if (!hasLocalStorage()) return false;
  try {
    localStorage.setItem(storageKey(key), value);
    savedListeners.forEach((tell) => tell(storageKey(key)));
    return true;
  } catch {
    return false;
  }
}

/** For a choice made on the way to another page: this one is about to go and shouldn't redraw for it. */
export function setOnLeaving(key: string, value: string): void {
  try { localStorage.setItem(storageKey(key), value); } catch { /* storage blocked or full: the next page opens on its own default */ }
}

export function removeStorage(key: string): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(storageKey(key));
    savedListeners.forEach((tell) => tell(storageKey(key)));
  } catch { /* storage blocked: there was nothing to remove */ }
}

export interface HistRecord {
  /** Local YYYY-MM-DD; records saved before that carry the browser's
   *  toLocaleDateString(). */
  date: string;
  songName: string;
  /** Missing on records saved before plays were keyed by id. hist.ts falls
   *  back to the name for those. */
  songId?: string;
  slots: [number[], number[]][];
  /** Set on a single line answered in Bubudle: its position in a play-page play
   *  of the song, -1 if unknown. Such a record is not a play of the song. */
  line?: number;
  /** Which of `slots` had their answer shown before they were right. */
  shown?: number[];
}

// On-disk shape. The song id rides at the end so older builds, which only
// read the first three fields, still understand newer records. A Bubudle line
// is marked inside the id ("yozora#3"): older builds drop a record with more
// fields, but don't find that id and go by the name. Lines whose answer was
// shown are listed there too ("yozora~0.4").
type HistSlots = [number[], number[]][];
export type HistTuple = [string, string, HistSlots] | [string, string, HistSlots, string];

function readHistTuples(): HistTuple[] {
  const raw = getStorage('hist');
  if (!raw) return [];
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(isHistTuple) : [];
  } catch {
    return [];
  }
}

export function writeHistTuples(arr: HistTuple[]): boolean {
  if (arr.length > MAXHIST) arr.splice(0, arr.length - MAXHIST);
  if (setStorage('hist', JSON.stringify(arr))) return true;
  // Out of quota: shed the oldest tenth and retry once rather than lose the
  // play that just finished.
  arr.splice(0, Math.max(1, Math.ceil(arr.length / 10)));
  return setStorage('hist', JSON.stringify(arr));
}

/** Never throws: corrupt storage reads as empty and malformed records are dropped. */
export function loadHistory(): HistRecord[] {
  return readHistTuples().map(([date, songName, slots, storedId]) => {
    if (!storedId) return { date, songName, slots };
    const [rest, line] = storedId.split('#');
    const [songId, shown] = rest.split('~');
    return {
      date, songName, songId, slots,
      ...(line ? { line: Number(line) } : {}),
      ...(shown ? { shown: shown.split('.').map(Number) } : {}),
    };
  });
}

function toTuple({ date, songName, slots, songId, line, shown }: HistRecord): HistTuple {
  if (!songId) return [date, songName, slots];
  return [date, songName, slots, `${songId}${shown?.length ? `~${shown.join('.')}` : ''}${line === undefined ? '' : `#${line}`}`];
}

/** Add a record, or put it in place of one saved earlier (`replaces`). One
 *  that's gone by now (trimmed, or wiped in another tab) is simply added. */
export function saveHistory(record: HistRecord, replaces?: HistRecord): boolean {
  const arr = readHistTuples();
  if (replaces) {
    const old = JSON.stringify(toTuple(replaces));
    const at = findLastIndex(arr, (t) => JSON.stringify(t) === old);
    if (at >= 0) arr.splice(at, 1);
  }
  // At the end either way: array order is play order.
  arr.push(toTuple(record));
  return writeHistTuples(arr);
}

// ─── First tries ───────────────────────────────────────────────────
// Kept apart from `hist`, whose record holds how each line ended up. One entry
// per play that had a line checked.
export interface TryLine {
  /** Which of the song's lines, counting every level. Only good within the play. */
  line: number;
  /** What the first checked answer was, right or not. */
  picks: number[];
  ans: number[];
  /** From the line's start to the first pick. Missing when it couldn't be timed. */
  seconds?: number;
  /** Wrong at first, then right later in the same play. */
  fixed?: boolean;
}
export interface TryPlay { date: string; songId: string; lines: TryLine[] }

/** Lines kept over all plays, about 20 characters each. */
export const MAX_TRY_LINES = 10000;
export const TRIES_KEY = 'first-tries';

// On disk a time is whole hundredths of a second, -1 for none.
type TryLineTuple = [number, number[], number[], number] | [number, number[], number[], number, 1];
type TryTuple = [string, string, TryLineTuple[]];

function toTryTuple({ date, songId, lines }: TryPlay): TryTuple {
  return [date, songId, lines.map(({ line, picks, ans, seconds, fixed }): TryLineTuple => {
    const time = seconds === undefined ? -1 : Math.round(seconds * 100);
    return fixed ? [line, picks, ans, time, 1] : [line, picks, ans, time];
  })];
}

function isTryTuple(entry: unknown): entry is TryTuple {
  if (!Array.isArray(entry) || entry.length !== 3) return false;
  const [date, songId, lines] = entry;
  return typeof date === 'string' && typeof songId === 'string' && Array.isArray(lines) && lines.every((l) =>
    Array.isArray(l) && typeof l[0] === 'number' && isNumberArray(l[1]) && isNumberArray(l[2]) && typeof l[3] === 'number');
}

export function parseTryTuples(raw: string | null): TryTuple[] {
  if (!raw) return [];
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(isTryTuple) : [];
  } catch {
    return [];
  }
}

export function writeTryTuples(arr: TryTuple[]): boolean {
  let kept = 0;
  let first = arr.length;
  while (first > 0 && (kept += arr[first - 1][2].length) <= MAX_TRY_LINES) first--;
  const fits = arr.slice(first);
  if (setStorage(TRIES_KEY, JSON.stringify(fits))) return true;
  // Out of quota: shed the oldest half rather than lose the line just checked.
  return setStorage(TRIES_KEY, JSON.stringify(fits.slice(Math.floor(fits.length / 2))));
}

/** Oldest first. Never throws: corrupt storage reads as empty and malformed records are dropped. */
export function loadTries(): TryPlay[] {
  return parseTryTuples(getStorage(TRIES_KEY)).map(([date, songId, lines]) => ({
    date, songId,
    lines: lines.map(([line, picks, ans, time, fixed]) =>
      ({ line, picks, ans, ...(time >= 0 ? { seconds: time / 100 } : {}), ...(fixed ? { fixed: true } : {}) })),
  }));
}

/** Add a play, or put it in place of how it was last saved (`replaces`). */
export function saveTries(play: TryPlay, replaces?: TryPlay): boolean {
  const arr = parseTryTuples(getStorage(TRIES_KEY));
  if (replaces) {
    const old = JSON.stringify(toTryTuple(replaces));
    const at = findLastIndex(arr, (t) => JSON.stringify(t) === old);
    if (at >= 0) arr.splice(at, 1);
  }
  arr.push(toTryTuple(play));
  return writeTryTuples(arr);
}

/** Never throws; entries that aren't number arrays are dropped. */
export function loadChoicesForSong(songId: string): Record<string, number[]> {
  return readLineMap(songId + '-selections');
}

/** The picks that were last checked, per line. A pick not in here hasn't been
 *  checked, so nothing may be said about it. */
export function loadCheckedForSong(songId: string): Record<string, number[]> {
  return readLineMap(songId + '-checked');
}

export function saveCheckedForSong(songId: string, checked: Record<string, number[]>): boolean {
  return setStorage(songId + '-checked', JSON.stringify(checked));
}

function readLineMap(key: string): Record<string, number[]> {
  const raw = getStorage(key);
  if (!raw) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out: Record<string, number[]> = {};
  for (const [key, v] of Object.entries(parsed)) {
    if (isNumberArray(v)) out[key] = v;
  }
  return out;
}

export function saveChoicesForSong(songId: string, choices: Record<string, number[]>): boolean {
  return setStorage(songId + '-selections', JSON.stringify(choices));
}

// ─── Who's singing (rhythm mode) results ───────────────────────────
// Kept apart from `hist` on purpose: rhythm-mode guesses don't count toward
// the quiz's guesses or mastery. One entry per song: the latest run, and the
// best uninterrupted full run.
export interface WhosingsRun {
  correct: number;
  attempted: number;
  total: number;
  /** Part of the song was skipped (scrubbed or started partway). */
  partial: boolean;
  diff: number;
  date: string;
  /** Rhythm score and longest combo; missing on runs saved before scoring. */
  score?: number;
  maxCombo?: number;
}
export type WhosingsResults = Record<string, { last: WhosingsRun; best?: WhosingsRun }>;

export function loadWhosingsResults(): WhosingsResults {
  try {
    const parsed: unknown = JSON.parse(getStorage('whosings-results') || '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed as WhosingsResults).filter(([, r]) => r?.last));
  } catch {
    return {};
  }
}

/** Full runs only. One without a mistake beats one with any, then more right lines wins, and the score breaks a tie. */
export function isBetterWhosingsRun(run: WhosingsRun, prev: WhosingsRun | undefined): boolean {
  if (run.partial) return false;
  if (!prev) return true;
  const [clean, prevClean] = [run, prev].map((r) => r.correct === r.total);
  if (clean !== prevClean) return clean;
  if (run.correct !== prev.correct) return run.correct > prev.correct;
  return (run.score ?? 0) > (prev.score ?? 0);
}

export function saveWhosingsRun(songId: string, run: WhosingsRun): void {
  const all = loadWhosingsResults();
  const prev = all[songId]?.best;
  all[songId] = { last: run, best: isBetterWhosingsRun(run, prev) ? run : prev };
  setStorage('whosings-results', JSON.stringify(all));
}

// ─── Mastery cache ──────────────────────────────────────────────────
// Derived snapshot written by the stats page and read by the buddy on other
// pages. One shape, shared by both ends — so a field rename breaks the build
// instead of silently yielding NaN%/0 in the buddy. (Not in PROFILE_STATIC_KEYS:
// it's derived from `hist` and rebuilt on each stats-page render.)
export interface MasteryCacheEntry {
  group: string;
  id: number;
  correct: number;
  attempted: number;
  totalLines: number;
}

/** Mastery percentage from a correct/total pair: 0 when there's nothing to
 *  divide by, otherwise the rounded ratio clamped to 100. One formula shared
 *  by the stats dials and the buddy badge so the two can't drift. (Callers
 *  pre-clamp `correct <= total`, so the 100 ceiling is a guard, not a change.) */
export function masteryPct(correct: number, total: number): number {
  return total < 1 ? 0 : Math.min(100, Math.round((correct / total) * 100));
}

export function saveMasteryCache(entries: MasteryCacheEntry[]): void {
  setStorage('mastery-cache', JSON.stringify(entries));
}

export function loadMasteryCache(): MasteryCacheEntry[] {
  const raw = getStorage('mastery-cache');
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e === 'object') : [];
  } catch {
    return [];
  }
}

function isNumberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((n) => typeof n === 'number');
}

export function isHistTuple(entry: unknown): entry is HistTuple {
  if (!Array.isArray(entry) || (entry.length !== 3 && entry.length !== 4)) return false;
  const [date, songName, slots, songId] = entry;
  if (typeof date !== 'string' || typeof songName !== 'string' || !Array.isArray(slots)) return false;
  if (entry.length === 4 && typeof songId !== 'string') return false;
  for (const slot of slots) {
    if (!Array.isArray(slot) || slot.length !== 2) return false;
    if (!isNumberArray(slot[0]) || !isNumberArray(slot[1])) return false;
  }
  return true;
}
