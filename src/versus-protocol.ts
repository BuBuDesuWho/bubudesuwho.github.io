// What the Versus page and its match server (workers/versus) say to each other.
// The server owns the match: it picks the clips, keeps the clock and scores.
// It sends each player the whole match as they may see it after every change,
// so a reload or a dropped connection only needs the next message to catch up.

/** Groups a match can be played on; "all" mixes them. */
export const VERSUS_GROUPS = ['muse', 'aqours', 'nijigasaki', 'liella'] as const;
export type VersusGroup = (typeof VERSUS_GROUPS)[number];
export type VersusScope = VersusGroup | 'all';

export const ROUNDS = 5;
/** Time to answer, counted from the start of the clip. */
export const ANSWER_MS = 12_000;
/** Between "both have the clip" and the clip starting. */
export const LEAD_MS = 1_500;
export const REVEAL_MS = 5_500;

const RIGHT = 100;
const SPEED = 100;

/** A right answer scores 100, plus up to 100 for speed. */
export function pointsFor(right: boolean, ms: number): number {
  if (!right) return 0;
  const left = 1 - Math.min(ANSWER_MS, Math.max(0, ms)) / ANSWER_MS;
  return RIGHT + Math.round(SPEED * left);
}

export function isScope(v: unknown): v is VersusScope {
  return v === 'all' || (VERSUS_GROUPS as readonly unknown[]).includes(v);
}

/** The member a player plays for. */
export interface Member { group: VersusGroup; id: number }

export interface Clip { song: string; group: VersusGroup; start: number; end: number }

/** One player's answer to one round; pick is null when time ran out. */
export interface Mark { pick: number | null; ms: number; points: number; right: boolean }

/** `lobby` until both are ready, then `load`, `play`, `reveal` per round, then `over`. */
export type Phase = 'lobby' | 'load' | 'play' | 'reveal' | 'over';

export interface PlayerView {
  member: Member;
  online: boolean;
  ready: boolean;
  score: number;
  /** Matches won in this room. */
  wins: number;
  /** Has answered the round being played. */
  answered: boolean;
  /** Finished rounds, oldest first. */
  marks: Mark[];
}

export interface MatchView {
  t: 'state';
  scope: VersusScope;
  phase: Phase;
  /** The round being played, from 0. */
  round: number;
  you: PlayerView;
  them: PlayerView | null;
  /** What you picked this round, before the reveal. */
  yourPick: number | null;
  /** In load, play and reveal. */
  clip: Clip | null;
  /** The next round's clip during a reveal, so it can load early. */
  next: Clip | null;
  /** Finished rounds with their answers. */
  played: { clip: Clip; answer: number }[];
  /** Milliseconds until the clip starts; negative once it has. Only in play. */
  startsIn: number;
}

export type ServerMessage = MatchView;

export type ClientMessage =
  | { t: 'member'; member: Member }
  | { t: 'ready' }
  | { t: 'loaded'; round: number }
  | { t: 'answer'; round: number; pick: number; ms: number };

/** Close codes the server ends a connection with. */
export const CLOSE = { gone: 4404, full: 4409, replaced: 4410 } as const;

/** No 0/O or 1/I/L, so a code can be read out loud. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
