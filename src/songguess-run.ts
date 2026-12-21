import type { GuessKind } from './songguess-config';
import { GAME_NAME, MAX_ATTEMPTS } from './songguess-config';
import { GuessSong, placeStarts } from './songguess-daily';
import { RoundState, roundStatus } from './songguess-round';
import { getStorage, setStorage } from './storage';

// Endless: random songs back to back, four tries each, until one gets away.
// The score is how many were named in a row. Songs don't repeat within a run
// until every song in the filter has been asked.

/** A top-level group slug, or 'all'. */
export type RunGroup = string;

export interface RunSettings {
  kind: GuessKind;
  group: RunGroup;
}

export interface RunState extends RunSettings {
  /** Tries each named song took, in order. */
  solved: number[];
  /** The song being asked now. */
  round: RoundState;
  /** Where its clip starts. */
  start: number;
  /** Songs asked since the pool last ran out, the current one included. */
  used: string[];
  /** The song after this one, drawn ahead so its clip can load in the background. */
  upcoming?: { songId: string; start: number };
}

export type Rng = () => number;

/** The songs a run with this group filter asks about. `topGroup` folds subunits into their group. */
export function runPool(songs: GuessSong[], group: RunGroup, topGroup: (slug: string) => string = (s) => s): GuessSong[] {
  return group === 'all' ? songs : songs.filter((s) => topGroup(s.group) === group);
}

function clipStart(kind: GuessKind, song: GuessSong, rng: Rng): number {
  if (kind === 'intro') return 0;
  const from = placeStarts(song);
  return from.length ? from[Math.floor(rng() * from.length)] : 0;
}

/** The next song: one not asked since the pool last ran out, else the pool starts over. */
function draw(pool: GuessSong[], used: string[], rng: Rng, avoid?: string): { song: GuessSong; used: string[] } {
  let left = pool.filter((s) => !used.includes(s.id));
  if (left.length === 0) {
    used = [];
    // Starting over shouldn't hand back the song just played.
    left = pool.length > 1 ? pool.filter((s) => s.id !== avoid) : pool;
  }
  const song = left[Math.floor(rng() * left.length)];
  return { song, used: [...used, song.id] };
}

/** The song after `used`'s last, by the same no-repeat rule, without marking it used yet. */
function drawUpcoming(kind: GuessKind, pool: GuessSong[], used: string[], rng: Rng): RunState['upcoming'] {
  const { song } = draw(pool, used, rng, used[used.length - 1]);
  return { songId: song.id, start: clipStart(kind, song, rng) };
}

/**
 * A fresh run. `after` is the run before it: its songs stay asked, so a new run
 * doesn't bring them back before the rest of the pool, and its song drawn ahead
 * (already loaded) opens this one.
 */
export function newRun(settings: RunSettings, pool: GuessSong[], rng: Rng = Math.random, after?: RunState | null): RunState | null {
  if (pool.length === 0) return null;
  const ids = new Set(pool.map((s) => s.id));
  let used = (after?.used ?? []).filter((id) => ids.has(id));
  if (used.length >= pool.length) used = [];
  const ahead = after?.upcoming && after.kind === settings.kind && pool.find((s) => s.id === after.upcoming!.songId && !used.includes(s.id));
  let song: GuessSong, start: number;
  if (ahead) {
    song = ahead;
    start = after!.upcoming!.start;
    used = [...used, song.id];
  } else {
    ({ song, used } = draw(pool, used, rng, after?.round.songId));
    start = clipStart(settings.kind, song, rng);
  }
  return { ...settings, solved: [], round: { songId: song.id, guesses: [], gaveUp: false }, start, used, upcoming: drawUpcoming(settings.kind, pool, used, rng) };
}

/** On to the next song after the current one was named; unchanged unless it was. */
export function nextSong(run: RunState, pool: GuessSong[], rng: Rng = Math.random): RunState {
  if (roundStatus(run.round) !== 'won' || pool.length === 0) return run;
  // The song drawn ahead, unless the pool changed under it since.
  const ahead = run.upcoming && pool.find((s) => s.id === run.upcoming!.songId);
  let song: GuessSong, used: string[], start: number;
  if (ahead && ahead.id !== run.round.songId) {
    song = ahead;
    start = run.upcoming!.start;
    // Drawn as the pool ran out, it starts the next pass.
    used = pool.every((s) => run.used.includes(s.id)) ? [song.id] : [...run.used, song.id];
  } else {
    ({ song, used } = draw(pool, run.used, rng, run.round.songId));
    start = clipStart(run.kind, song, rng);
  }
  return {
    ...run,
    solved: [...run.solved, run.round.guesses.length],
    round: { songId: song.id, guesses: [], gaveUp: false },
    start,
    used,
    upcoming: drawUpcoming(run.kind, pool, used, rng),
  };
}

/** Songs named in a row, counting the current one once it's named. */
export function runScore(run: RunState): number {
  return run.solved.length + (roundStatus(run.round) === 'won' ? 1 : 0);
}

export const runOver = (run: RunState): boolean => roundStatus(run.round) === 'lost';

// ─── Saved run and best scores ──────────────────────────────────

const RUN_KEY = 'songguess-run';
const bestKey = ({ kind, group }: RunSettings) => `songguess-best-${kind}-${group}`;

export function saveRun(run: RunState | null): void {
  setStorage(RUN_KEY, run ? JSON.stringify(run) : '');
}

/** The saved run, if its current song is still in the game. */
export function loadRun(songIds: Set<string>): RunState | null {
  const raw = getStorage(RUN_KEY);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as RunState;
    if (!r?.round || !songIds.has(r.round.songId) || !Array.isArray(r.solved) || !Array.isArray(r.used) || !Array.isArray(r.round.guesses)) return null;
    if (r.kind !== 'intro' && r.kind !== 'place') return null;
    const upcoming = r.upcoming && typeof r.upcoming.songId === 'string' && songIds.has(r.upcoming.songId)
      ? { songId: r.upcoming.songId, start: Number(r.upcoming.start) || 0 } : undefined;
    return { ...r, group: typeof r.group === 'string' ? r.group : 'all', start: Number(r.start) || 0, upcoming };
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
