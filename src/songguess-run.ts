import type { ClipLength, GuessKind } from './songguess-config';
import { GAME_NAME, MAX_ATTEMPTS, parseLength } from './songguess-config';
import { GuessSong, placeStarts } from './songguess-daily';
import { RoundState, roundStatus } from './songguess-round';
import { getStorage, setStorage } from './storage';

// Endless: random songs back to back, four tries each, until one gets away.
// The score is how many were named in a row. A song doesn't repeat within a run,
// and songs heard lately, in this run or earlier ones, are drawn less often.

/** A top-level group slug, or 'all'. */
export type RunGroup = string;

/** Units to keep (`i`) or leave out (`e`), by unit key; both empty means every song in the group. */
export interface UnitFilter {
  i: string[];
  e: string[];
}

export interface RunSettings {
  kind: GuessKind;
  group: RunGroup;
  /** Seconds each clip plays. */
  length: ClipLength;
  /** Only meant for a single group; ignored on 'all'. */
  units: UnitFilter;
}

export const NO_UNITS: UnitFilter = { i: [], e: [] };

const unitsOn = (u: UnitFilter) => u.i.length > 0 || u.e.length > 0;

export function sameSettings(a: RunSettings, b: RunSettings): boolean {
  const key = (u: UnitFilter) => `${[...u.i].sort()}|${[...u.e].sort()}`;
  return a.kind === b.kind && a.group === b.group && a.length === b.length && key(a.units) === key(b.units);
}

/** Tap a unit: off → keep only it (and others kept) → leave it out → off, as on Bubudle. */
export function cycleUnit(u: UnitFilter, key: string): UnitFilter {
  const i = u.i.filter((k) => k !== key);
  const e = u.e.filter((k) => k !== key);
  if (u.i.includes(key)) return { i, e: [...e, key] };
  if (u.e.includes(key)) return { i, e };
  return { i: [...i, key], e };
}

export interface RunState extends RunSettings {
  /** Tries each named song took, in order. */
  solved: number[];
  /** The song being asked now. */
  round: RoundState;
  /** Where its clip starts. */
  start: number;
  /** This run's songs, the current one included. None of them comes back within the run. */
  asked: string[];
  /** Songs heard lately, across runs, most recent last; they're less likely to be drawn again soon. */
  heard: string[];
  /** The song after this one, drawn ahead so its clip can load in the background. */
  upcoming?: { songId: string; start: number };
}

export type Rng = () => number;

/** How far back `heard` reaches; older songs count as fresh. */
const HEARD_MAX = 200;
/** Songs it takes for a heard song to get most of its chance back. */
const RECOVER = 40;

/**
 * A heard song's chance against a fresh one's 1: the last song heard about 0.05,
 * back to two thirds about 40 songs later, nearly even by 100. Repeats happen, just rarely soon.
 */
export function recencyWeight(heard: string[], id: string): number {
  const at = heard.lastIndexOf(id);
  if (at < 0) return 1;
  const ago = heard.length - 1 - at;
  return 1 - 0.95 * Math.exp(-ago / RECOVER);
}

/**
 * The songs a run asks about: the group's (`topGroup` folds child groups in), then the unit filter.
 * `unitOf` names the unit that sings a song, or null for one no unit sings (a solo, a duet).
 */
export function runPool(songs: GuessSong[], settings: Pick<RunSettings, 'group' | 'units'>, topGroup: (slug: string) => string = (s) => s,
  unitOf: (s: GuessSong) => string | null = () => null): GuessSong[] {
  if (settings.group === 'all') return songs;
  const { i, e } = settings.units;
  return songs.filter((s) => {
    if (topGroup(s.group) !== settings.group) return false;
    const unit = unitOf(s);
    if (i.length && !(unit && i.includes(unit))) return false;
    return !(e.length && unit && e.includes(unit));
  });
}

function clipStart(kind: GuessKind, song: GuessSong, rng: Rng): number {
  if (kind === 'intro') return 0;
  const from = placeStarts(song);
  return from.length ? from[Math.floor(rng() * from.length)] : 0;
}

/** A song not yet in this run, weighted away from ones heard lately. A run that's asked the whole pool may repeat, but not the song just played. */
function draw(pool: GuessSong[], asked: string[], heard: string[], rng: Rng): GuessSong {
  let left = pool.filter((s) => !asked.includes(s.id));
  if (left.length === 0) left = pool.length > 1 ? pool.filter((s) => s.id !== asked[asked.length - 1]) : pool;
  const weights = left.map((s) => recencyWeight(heard, s.id));
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < left.length; i++) {
    r -= weights[i];
    if (r < 0) return left[i];
  }
  return left[left.length - 1];
}

const hear = (heard: string[], id: string) => [...heard, id].slice(-HEARD_MAX);

function drawUpcoming(kind: GuessKind, pool: GuessSong[], asked: string[], heard: string[], rng: Rng): RunState['upcoming'] {
  const song = draw(pool, asked, heard, rng);
  return { songId: song.id, start: clipStart(kind, song, rng) };
}

/** The run's next song: the one drawn ahead (its clip is already loading) while it still fits, else a fresh draw. */
function take(kind: GuessKind, pool: GuessSong[], asked: string[], heard: string[], upcoming: RunState['upcoming'], rng: Rng): { song: GuessSong; start: number } {
  const ahead = upcoming && !asked.includes(upcoming.songId) ? pool.find((s) => s.id === upcoming.songId) : undefined;
  if (ahead) return { song: ahead, start: upcoming!.start };
  const song = draw(pool, asked, heard, rng);
  return { song, start: clipStart(kind, song, rng) };
}

/** A fresh run. `after` is the run before it: what was heard there carries over, and its song drawn ahead opens this one. */
export function newRun(settings: RunSettings, pool: GuessSong[], rng: Rng = Math.random, after?: RunState | null): RunState | null {
  if (pool.length === 0) return null;
  const heard = after?.heard ?? [];
  const upcoming = after && after.kind === settings.kind ? after.upcoming : undefined;
  const { song, start } = take(settings.kind, pool, [], heard, upcoming, rng);
  const asked = [song.id];
  const nowHeard = hear(heard, song.id);
  return { ...settings, solved: [], round: { songId: song.id, guesses: [], gaveUp: false }, start, asked, heard: nowHeard, upcoming: drawUpcoming(settings.kind, pool, asked, nowHeard, rng) };
}

/** On to the next song after the current one was named; unchanged unless it was. */
export function nextSong(run: RunState, pool: GuessSong[], rng: Rng = Math.random): RunState {
  if (roundStatus(run.round) !== 'won' || pool.length === 0) return run;
  const { song, start } = take(run.kind, pool, run.asked, run.heard, run.upcoming, rng);
  const asked = [...run.asked, song.id];
  const heard = hear(run.heard, song.id);
  return {
    ...run,
    solved: [...run.solved, run.round.guesses.length],
    round: { songId: song.id, guesses: [], gaveUp: false },
    start,
    asked,
    heard,
    upcoming: drawUpcoming(run.kind, pool, asked, heard, rng),
  };
}

/** Songs named in a row, counting the current one once it's named. */
export function runScore(run: RunState): number {
  return run.solved.length + (roundStatus(run.round) === 'won' ? 1 : 0);
}

export const runOver = (run: RunState): boolean => roundStatus(run.round) === 'lost';

// ─── Saved run and best scores ──────────────────────────────────

const RUN_KEY = 'songguess-run';
/** Best per setting. The plain settings keep the original key, so bests from before the options still count. */
function bestKey({ kind, group, length, units }: RunSettings): string {
  const len = length !== 10 ? `-${length}s` : '';
  const unit = group !== 'all' && unitsOn(units) ? `-u${[...units.i].sort().join('+')}~${[...units.e].sort().join('+')}` : '';
  return `songguess-best-${kind}-${group}${len}${unit}`;
}

export function saveRun(run: RunState | null): void {
  setStorage(RUN_KEY, run ? JSON.stringify(run) : '');
}

/** The saved run, if its current song is still in the game. */
export function loadRun(songIds: Set<string>): RunState | null {
  const raw = getStorage(RUN_KEY);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as RunState;
    if (!r?.round || !songIds.has(r.round.songId) || !Array.isArray(r.solved) || !Array.isArray(r.round.guesses)) return null;
    // Runs saved before songs were weighted kept one list, `used`.
    const legacy = (r as unknown as { used?: unknown }).used;
    const heard = Array.isArray(r.heard) ? r.heard : Array.isArray(legacy) ? legacy as string[] : [r.round.songId];
    const asked = Array.isArray(r.asked) ? r.asked : [r.round.songId];
    if (r.kind !== 'intro' && r.kind !== 'place') return null;
    const upcoming = r.upcoming && typeof r.upcoming.songId === 'string' && songIds.has(r.upcoming.songId)
      ? { songId: r.upcoming.songId, start: Number(r.upcoming.start) || 0 } : undefined;
    const u = r.units as Partial<UnitFilter> | undefined;
    const units = { i: Array.isArray(u?.i) ? u!.i : [], e: Array.isArray(u?.e) ? u!.e : [] };
    return { ...r, group: typeof r.group === 'string' ? r.group : 'all', length: parseLength(r.length), units, start: Number(r.start) || 0, asked, heard, upcoming };
  } catch { return null; }
}

export function loadBest(settings: RunSettings): number {
  return Math.max(0, Number(getStorage(bestKey(settings))) || 0);
}

/** Records the score if it beats the best for these settings; true when it did. */
export function recordBest(settings: RunSettings, score: number): boolean {
  if (score <= loadBest(settings)) return false;
  setStorage(bestKey(settings), String(score));
  return true;
}

// ─── Share ──────────────────────────────────────────────────────

const TRIES = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
const SHOWN = 30;

export function buildRunShareText(run: RunState, labels: { kind: string; group: string }, url: string, best?: number): string {
  const score = runScore(run);
  const done = [...run.solved, ...(roundStatus(run.round) === 'won' ? [run.round.guesses.length] : [])];
  const marks = done.slice(0, SHOWN).map((n) => TRIES[Math.min(Math.max(n, 1), MAX_ATTEMPTS) - 1]).join('');
  const more = done.length > SHOWN ? ` +${done.length - SHOWN}` : '';
  return [
    `${GAME_NAME} Endless (${labels.kind} · ${labels.group}) · ${score} in a row`,
    '',
    `${marks}${more}${runOver(run) ? '❌' : ''}`,
    '',
    ...(best && best > score ? [`Best: ${best}`] : []),
    url,
  ].join('\n');
}
