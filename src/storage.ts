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

/** False when the write didn't stick, most often QuotaExceededError once
 *  `hist` grows toward the ~5 MB origin limit. */
export function setStorage(key: string, value: string): boolean {
  if (!hasLocalStorage()) return false;
  try {
    localStorage.setItem(storageKey(key), value);
    return true;
  } catch {
    return false;
  }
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
}

// On-disk shape. The song id rides at the end so older builds, which only
// read the first three fields, still understand newer records. A Bubudle line
// is marked inside the id ("yozora#3"): older builds drop a record with more
// fields, but don't find that id and go by the name.
type HistSlots = [number[], number[]][];
type HistTuple = [string, string, HistSlots] | [string, string, HistSlots, string];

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

function writeHistTuples(arr: HistTuple[]): boolean {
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
    const [songId, line] = storedId.split('#');
    return line ? { date, songName, songId, slots, line: Number(line) } : { date, songName, songId, slots };
  });
}

function toTuple({ date, songName, slots, songId, line }: HistRecord): HistTuple {
  if (!songId) return [date, songName, slots];
  return [date, songName, slots, line === undefined ? songId : `${songId}#${line}`];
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
const TRIES_KEY = 'first-tries';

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

function parseTryTuples(raw: string | null): TryTuple[] {
  if (!raw) return [];
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(isTryTuple) : [];
  } catch {
    return [];
  }
}

function writeTryTuples(arr: TryTuple[]): boolean {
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

/** Full runs only; more right lines wins, and the score breaks a tie. */
export function isBetterWhosingsRun(run: WhosingsRun, prev: WhosingsRun | undefined): boolean {
  if (run.partial) return false;
  if (!prev) return true;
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

// Profile backup — every key here is something we want to round-trip across
// devices/reinstalls. Keys NOT listed (mastery-cache, buddy-pos/side/size/anim,
// bubudle-current-*, bubudle-flags, sessionStorage) are intentionally excluded
// because they're either derived, device-specific, or ephemeral.
const PROFILE_STATIC_KEYS = new Set<string>([
  // Player progress
  'hist',
  TRIES_KEY,
  'whosings-results',
  'favorite-member',
  'bubudle-streak',
  // Game preferences (play.html)
  'autoscroll', 'arrows-seek', 'themed', 'hints', 'inline', 'diff', 'calls', 'callSFX', 'jpLyrics', 'both-scripts', 'lyrics',
  'playbackRate',
  // App-wide preferences
  'theme', 'palette', 'volume', 'ui',
  // Menu state
  'group', 'sort', 'groupBy', 'groupBySubunit', 'menu-filter', 'fav-songs', 'select-layout', 'select-preview', 'nx-sizes',
  // Learn page
  'learn-cards', 'learn-view',
  // Bubudle settings
  'bubudle-mode', 'bubudle-diff', 'bubudle-sdiff', 'bubudle-daily-scope', 'bubudle-infinite-all',
  'bubudle-count-progress',
  // The extra page's own (see extra.ts)
  'extra:hist', 'extra:group', 'extra:menu-filter', 'extra:fav-songs',
]);

function shouldExportKey(key: string): boolean {
  if (PROFILE_STATIC_KEYS.has(key)) return true;
  if (key.endsWith('-selections')) return true;          // <songId>-selections
  if (key.endsWith('-checked')) return true;             // <songId>-checked
  if (key.startsWith('bubudle-daily-')) return true;     // bubudle-daily-<scope>-<date>
  if (key.startsWith('bubudle-subunits-')) return true;  // bubudle-subunits-<group>
  return false;
}

export interface ProfileExport {
  kind: 'bubudesuwho-profile';
  version: 1;
  exportedAt: string;
  mode: 'anime' | 'kpop';
  keyCount: number;
  data: Record<string, string>;
}

export function exportProfileDoc(mode: 'anime' | 'kpop'): ProfileExport {
  const data: Record<string, string> = {};
  if (hasLocalStorage()) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !shouldExportKey(key)) continue;
      const value = localStorage.getItem(key);
      if (value === null) continue;
      data[key] = value;
    }
  }
  return {
    kind: 'bubudesuwho-profile',
    version: 1,
    exportedAt: new Date().toISOString(),
    mode,
    keyCount: Object.keys(data).length,
    data,
  };
}

export interface ProfileImportResult {
  histAdded: number;
  histSkipped: number;
  /** Plays whose first tries were new to this device. */
  triesAdded: number;
  prefsReplaced: number;
  ignored: number;
}

// Restore a profile backup. Plays (`hist`, first tries) are merged (dedupe by exact record); every
// other allow-listed key is replaced with the imported value. Keys absent
// from the import are left alone. Throws on schema mismatch so the UI can
// surface a useful error.
export function importProfileDoc(doc: unknown): ProfileImportResult {
  if (!doc || typeof doc !== 'object') throw new Error('File is not a JSON object.');
  const obj = doc as { kind?: unknown; data?: unknown };
  if (obj.kind !== 'bubudesuwho-profile') throw new Error('Not a BubuDesuWho profile file.');
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    throw new Error('Missing "data" object.');
  }
  const data = obj.data as Record<string, unknown>;

  const result: ProfileImportResult = { histAdded: 0, histSkipped: 0, triesAdded: 0, prefsReplaced: 0, ignored: 0 };
  for (const [key, value] of Object.entries(data)) {
    if (typeof value !== 'string') { result.ignored++; continue; }
    if (!shouldExportKey(key)) { result.ignored++; continue; }
    if (key === 'hist') {
      const merged = mergeHistRaw(value);
      result.histAdded = merged.added;
      result.histSkipped = merged.skipped;
    } else if (key === TRIES_KEY) {
      result.triesAdded = mergeTriesRaw(value);
    } else {
      setStorage(key, value);
      result.prefsReplaced++;
    }
  }
  return result;
}

function mergeHistRaw(incomingRaw: string): { added: number; skipped: number } {
  let incoming: unknown;
  try { incoming = JSON.parse(incomingRaw); }
  catch { throw new Error('Bad hist payload (invalid JSON).'); }
  if (!Array.isArray(incoming)) throw new Error('Bad hist payload (not an array).');

  const existing = readHistTuples();
  const seen = new Set(existing.map(e => JSON.stringify(e)));
  let added = 0;
  let skipped = 0;
  for (const entry of incoming) {
    if (!isHistTuple(entry)) throw new Error('Bad hist entry shape.');
    const key = JSON.stringify(entry);
    if (seen.has(key)) { skipped++; continue; }
    seen.add(key);
    existing.push(entry);
    added++;
  }
  if (!writeHistTuples(existing)) throw new Error('Not enough storage space to save the imported plays.');
  return { added, skipped };
}

function mergeTriesRaw(incomingRaw: string): number {
  const all = parseTryTuples(getStorage(TRIES_KEY));
  const seen = new Set(all.map((t) => JSON.stringify(t)));
  const news = parseTryTuples(incomingRaw).filter((t) => !seen.has(JSON.stringify(t)));
  if (!news.length) return 0;
  // Trimming and the trend over time both read the order as play order.
  const merged = [...all, ...news].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (!writeTryTuples(merged)) throw new Error('Not enough storage space to save the imported answer times.');
  return news.length;
}

function isNumberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((n) => typeof n === 'number');
}

function isHistTuple(entry: unknown): entry is HistTuple {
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
