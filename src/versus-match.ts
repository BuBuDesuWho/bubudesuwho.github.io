import {
  ANSWER_MS, Clip, LEAD_MS, Mark, MatchView, Member, Phase, PlayerView, REVEAL_MS, ROUNDS, VERSUS_GROUPS, VersusGroup, VersusScope, isScope, pointsFor,
} from './versus-protocol';

// One Versus match as plain data and the moves on it. Nothing here touches the
// network, storage or the clock: the caller passes the time in. The match server
// (workers/versus/src/room.ts) runs it for two people, versus-cpu-room.ts in the
// page for one.

/** [song id, start, end, member id] per group: lines one member sings alone (scripts/versus-pool.mjs). */
export type Pool = Record<VersusGroup, [string, number, number, number][]>;

export interface Question { clip: Clip; answer: number }

interface Seat {
  /** The player's private key for this seat; never sent to the other player. */
  key: string;
  member: Member;
  ready: boolean;
  loaded: boolean;
  pick: { pick: number; ms: number } | null;
  marks: Mark[];
  wins: number;
}

export interface Match {
  scope: VersusScope;
  phase: Phase;
  round: number;
  questions: Question[];
  /** Songs already used in this room, so a rematch brings new ones. */
  used: string[];
  seats: Seat[];
  /** When the current clip starts. */
  startsAt: number;
  /** When the phase ends by itself; null in the lobby and once it's over. */
  deadline: number | null;
}

/** A player whose audio won't load doesn't hold the match up for longer than this. */
const LOAD_MS = 8_000;
/** Answers sent just before time ran out still count. */
const GRACE_MS = 1_200;
/** How far a player's own stopwatch may be ahead of the server's: slow audio and the trip here. */
const LAG_MS = 3_000;

export type Rand = () => number;
export const pickFrom = <T>(list: readonly T[], rand: Rand): T => list[Math.floor(rand() * list.length)];

/** Five clips from five songs. The singer is drawn first, so members with few solo lines come up as often as the rest. */
export function drawQuestions(pool: Pool, scope: VersusScope, used: readonly string[], rand: Rand): Question[] {
  const out: Question[] = [];
  const taken = new Set(used);
  for (let tries = 0; out.length < ROUNDS; tries++) {
    // A long run of rematches can use up a member's songs; then repeats are fine.
    if (tries === 200) { taken.clear(); out.forEach((q) => taken.add(q.clip.song)); }
    const group = scope === 'all' ? pickFrom(VERSUS_GROUPS, rand) : scope;
    const member = pickFrom([...new Set(pool[group].map((l) => l[3]))], rand);
    const lines = pool[group].filter((l) => l[3] === member && !taken.has(l[0]));
    if (!lines.length) continue;
    const [song, start, end, answer] = pickFrom(lines, rand);
    taken.add(song);
    out.push({ clip: { song, group, start, end }, answer });
  }
  return out;
}

export function newMatch(scope: VersusScope): Match {
  return { scope, phase: 'lobby', round: 0, questions: [], used: [], seats: [], startsAt: 0, deadline: null };
}

const between = (m: Match) => m.phase === 'lobby' || m.phase === 'over';

/**
 * Sit down, or come back to your seat. Between matches a friend who left can be
 * replaced (often the same person, moving from an app's built-in browser to
 * their real one). The first seat belongs to whoever made the match.
 */
export function join(m: Match, key: string, member: Member, online: (key: string) => boolean): 'ok' | 'full' {
  const mine = m.seats.find((s) => s.key === key);
  if (mine) return 'ok';
  const seat: Seat = { key, member, ready: false, loaded: false, pick: null, marks: [], wins: 0 };
  if (m.seats.length < 2) { m.seats.push(seat); return 'ok'; }
  if (between(m) && !online(m.seats[1].key)) {
    m.seats[1] = seat;
    // The old opponent's results mean nothing to the new one.
    Object.assign(m, { phase: 'lobby', round: 0, questions: [] });
    Object.assign(m.seats[0], { ready: false, marks: [], wins: 0 });
    return 'ok';
  }
  return 'full';
}

export function setMember(m: Match, key: string, member: Member): void {
  const s = m.seats.find((x) => x.key === key);
  if (s && between(m) && !s.ready) s.member = member;
}

/** A player who drops out between matches has to say they're ready again. */
export function leave(m: Match, key: string): void {
  const s = m.seats.find((x) => x.key === key);
  if (s && between(m)) s.ready = false;
}

export function setReady(m: Match, key: string, pool: Pool, now: number, rand: Rand): void {
  const s = m.seats.find((x) => x.key === key);
  if (!s || !between(m)) return;
  s.ready = true;
  if (m.seats.length < 2 || !m.seats.every((x) => x.ready)) return;
  m.questions = drawQuestions(pool, m.scope, m.used, rand);
  m.used.push(...m.questions.map((q) => q.clip.song));
  for (const x of m.seats) { x.ready = false; x.marks = []; }
  startLoad(m, 0, now);
}

function startLoad(m: Match, round: number, now: number): void {
  m.phase = 'load';
  m.round = round;
  m.deadline = now + LOAD_MS;
  for (const s of m.seats) { s.loaded = false; s.pick = null; }
}

function startPlay(m: Match, now: number): void {
  m.phase = 'play';
  m.startsAt = now + LEAD_MS;
  m.deadline = m.startsAt + ANSWER_MS + GRACE_MS;
}

export function setLoaded(m: Match, key: string, round: number, now: number): void {
  const s = m.seats.find((x) => x.key === key);
  if (!s || m.phase !== 'load' || round !== m.round) return;
  s.loaded = true;
  if (m.seats.every((x) => x.loaded)) startPlay(m, now);
}

export function setAnswer(m: Match, key: string, round: number, pick: number, ms: number, now: number): void {
  const s = m.seats.find((x) => x.key === key);
  if (!s || s.pick || m.phase !== 'play' || round !== m.round) return;
  const elapsed = now - m.startsAt;
  // Too early to have heard anything.
  if (elapsed < 0) return;
  s.pick = { pick, ms: Math.round(Math.min(ANSWER_MS, elapsed, Math.max(0, elapsed - LAG_MS, ms))) };
  if (m.seats.every((x) => x.pick)) reveal(m, now);
}

function reveal(m: Match, now: number): void {
  const { answer } = m.questions[m.round];
  for (const s of m.seats) {
    const right = s.pick?.pick === answer;
    const ms = s.pick?.ms ?? ANSWER_MS;
    s.marks.push({ pick: s.pick?.pick ?? null, ms, right, points: pointsFor(right, ms) });
  }
  m.phase = 'reveal';
  m.deadline = now + REVEAL_MS;
}

const score = (s: Seat) => s.marks.reduce((sum, k) => sum + k.points, 0);

/** Move on if the phase's time is up. True when this ended the match. */
export function tick(m: Match, now: number): boolean {
  if (m.deadline === null || now < m.deadline) return false;
  if (m.phase === 'load') startPlay(m, now);
  else if (m.phase === 'play') reveal(m, now);
  else if (m.phase === 'reveal' && m.round + 1 < m.questions.length) startLoad(m, m.round + 1, now);
  else if (m.phase === 'reveal') {
    m.phase = 'over';
    m.deadline = null;
    const [a, b] = m.seats;
    if (score(a) > score(b)) a.wins++;
    else if (score(b) > score(a)) b.wins++;
    return true;
  }
  return false;
}

export function viewFor(m: Match, key: string, online: (key: string) => boolean, now: number): MatchView | null {
  const you = m.seats.find((s) => s.key === key);
  if (!you) return null;
  const them = m.seats.find((s) => s.key !== key) ?? null;
  const show = (s: Seat): PlayerView => ({
    member: s.member, online: online(s.key), ready: s.ready, score: score(s), wins: s.wins, answered: !!s.pick, marks: s.marks,
  });
  const live = m.phase === 'load' || m.phase === 'play' || m.phase === 'reveal';
  return {
    t: 'state',
    scope: m.scope,
    phase: m.phase,
    round: m.round,
    you: show(you),
    them: them && show(them),
    yourPick: you.pick?.pick ?? null,
    clip: live ? m.questions[m.round].clip : null,
    next: m.phase === 'reveal' ? m.questions[m.round + 1]?.clip ?? null : null,
    played: m.questions.slice(0, you.marks.length).map((q) => ({ clip: q.clip, answer: q.answer })),
    startsIn: m.phase === 'play' ? m.startsAt - now : 0,
  };
}

export function parseMember(v: unknown): Member | null {
  const x = v as Member | null;
  if (!x || typeof x !== 'object' || !isScope(x.group) || (x.group as string) === 'all') return null;
  return Number.isInteger(x.id) && x.id > 0 && x.id < 100 ? { group: x.group, id: x.id } : null;
}
