// First tries on the play page: how long a line took to name, and whether the
// first checked answer was right. Fed the song's position and the player's
// actions; no DOM, player or storage in here. game.ts does the wiring.

import type { TryLine } from './storage';
import type { Slot } from './types';
import { isLineRight } from './hist';
import { LATE_S } from './nx/follow';

/** The song has to run on its own for this long before a line, or its start
 *  wasn't heard the way it comes in the song. Longer than a loop's lead-in. */
export const LEAD_S = 0.5;
/** A pick later than this after the line's end isn't timed. The page moves off an
 *  unanswered line at LATE_S; the rest is for a tap already on its way. */
export const LATE_PICK_S = LATE_S + 0.3;
/** How far the song may slip against the clock (a pause, a stall) before a time is no good. */
const DRIFT_S = 0.3;
/** Frames stop in a hidden tab and while paused. */
const MAX_GAP_MS = 1000;
/** Audio elements now and then report an old position for a frame or two. */
const GLITCH_FRAMES = 2;

type Line = Pick<Slot, 'id' | 'range' | 'diff'>;

interface Moment {
  /** Position in the song, seconds. */
  time: number;
  /** A clock that only goes forward, milliseconds. */
  now: number;
}

export interface SongTick extends Moment {
  /** They sent the song somewhere. */
  seek: boolean;
  rate: number;
  /** The level being played: a harder line passing by wasn't being asked. */
  level: number;
  hidden: boolean;
  /** Something on screen names the singers as they sing (rhythm mode). */
  answers: boolean;
}

interface LineState {
  /** Any of it has been heard. */
  heard: boolean;
  /** The answer was on screen before a first check. */
  shown: boolean;
  /** It has had a first pick. */
  picked: boolean;
  /** It has had a first check. */
  tried: boolean;
  /** Clock time its start came round, while the song has run on since. */
  startedAt: number | null;
  seconds: number | null;
  record: TryLine | null;
}

interface Saved { states: Map<number, LineState>; lines: TryLine[]; cleared: boolean }

export interface FirstTries {
  /** A song was opened. `shown` when its answers have been on screen (the editor). */
  open(lines: Line[], shown?: boolean): void;
  /** Whether this is about these very lines. */
  isFor(lines: Line[]): boolean;
  tick(t: SongTick): void;
  /** A singer was pressed on a line. Only the first press on a line is timed, and
   *  only if `fresh`: the song playing, nothing picked and no answer up. */
  pick(id: number, at: Moment, fresh: boolean): void;
  /** Picks came back from an earlier visit. Whether that was their first try isn't
   *  known (Bubudle leaves only right ones), so the line has none in this play. */
  restored(id: number): void;
  show(id: number): void;
  /** Lines were checked. Returns the play's first tries so far (the same array for
   *  as long as it's the same play), or null when this changed nothing. */
  check(answers: { id: number; picks: number[]; ans: number[]; shown: boolean }[]): TryLine[] | null;
  /** Picks were cleared. It's a new play once the song starts over: until then the
   *  lines already heard and tried are still fresh in mind. */
  clear(): void;
  save(): Saved;
  /** Undo a clear. What was heard and tried since stays so. */
  restore(saved: Saved): void;
}

const blank = (): LineState =>
  ({ heard: false, shown: false, picked: false, tried: false, startedAt: null, seconds: null, record: null });

export function createFirstTries(): FirstTries {
  let lines: Line[] = [];
  let states = new Map<number, LineState>();
  let out: TryLine[] = [];
  let cleared = false;
  let last: Moment | null = null;
  let level = 0;
  /** Where the song has been running on from, untouched. */
  let from = Infinity;
  let behind = 0;

  const at = (id: number): LineState => {
    let s = states.get(id);
    if (!s) states.set(id, s = blank());
    return s;
  };

  function newPlay(): void {
    states = new Map();
    out = [];
    cleared = false;
  }

  function breakOff(time: number): void {
    from = time;
    for (const s of states.values()) s.startedAt = null;
  }

  return {
    open(next, shown = false) {
      lines = next;
      newPlay();
      last = null;
      from = Infinity;
      if (shown) for (const l of lines) at(l.id).shown = true;
    },

    isFor: (these) => these === lines,

    tick(t) {
      if (last && !t.seek && t.time < last.time && ++behind <= GLITCH_FRAMES) return;
      behind = 0;
      const wall = last ? (t.now - last.now) / 1000 : 0;
      const ranOn = last !== null && !t.seek && t.time >= last.time && t.time - last.time <= wall + DRIFT_S;
      const watched = ranOn && t.rate === 1 && !t.hidden && t.level === level && wall * 1000 <= MAX_GAP_MS;
      const before = last && ranOn ? last.time : t.time;
      if (cleared && t.time < Math.max(1, Math.min(...lines.map((l) => l.range[0])))) newPlay();
      if (!watched) breakOff(t.time);

      for (const { id, range: [start, end], diff } of lines) {
        const begins = start > before && start <= t.time;
        const inside = start <= t.time && t.time < end;
        if (!begins && !inside) continue;
        const s = at(id);
        if (begins && watched && !s.heard && diff <= t.level && from <= start - LEAD_S) {
          s.startedAt = t.now - (t.time - start) * 1000;
        }
        s.heard = true;
        if (t.answers && !s.tried) s.shown = true;
      }
      last = { time: t.time, now: t.now };
      level = t.level;
    },

    pick(id, { time, now }, fresh) {
      const s = at(id);
      const line = lines.find((l) => l.id === id);
      if (s.picked || !line) return;
      s.picked = true;
      if (!fresh || s.startedAt === null || s.shown || s.tried) return;
      const sung = time - line.range[0];
      const waited = (now - s.startedAt) / 1000;
      if (sung < 0 || time > line.range[1] + LATE_PICK_S || Math.abs(sung - waited) > DRIFT_S) return;
      s.seconds = Math.round(sung * 100) / 100;
    },

    restored(id) {
      const s = at(id);
      s.picked = true;
      s.tried = true;
    },

    show(id) { at(id).shown = true; },

    check(answers) {
      let news = false;
      for (const { id, picks, ans, shown } of answers) {
        if (!picks.length) continue;
        const s = at(id);
        const right = isLineRight(picks, ans);
        if (shown || s.shown) continue;
        if (!s.tried) {
          s.tried = true;
          s.record = { line: id, picks: [...picks], ans: [...ans], ...(s.seconds === null ? {} : { seconds: s.seconds }) };
          out.push(s.record);
          news = true;
        } else if (right && s.record && !s.record.fixed && !isLineRight(s.record.picks, ans)) {
          s.record.fixed = true;
          news = true;
        }
      }
      return news ? out : null;
    },

    clear() { cleared = true; },

    save: () => ({ states: new Map([...states].map(([id, s]) => [id, { ...s }])), lines: out, cleared }),

    restore(saved) {
      const since = states;
      states = saved.states;
      out = saved.lines;
      cleared = saved.cleared;
      for (const [id, s] of since) {
        const was = at(id);
        was.heard ||= s.heard;
        was.shown ||= s.shown;
        was.tried ||= s.tried;
        was.startedAt = null;
      }
    },
  };
}
