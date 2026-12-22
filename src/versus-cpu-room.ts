import type { Room } from './versus-client';
import { Strength, cpuAnswer } from './versus-cpu';
import { Pool, Rand, join, newMatch, pickFrom, setAnswer, setLoaded, setMember, setReady, tick, viewFor } from './versus-match';
import { Member, ServerMessage, VERSUS_GROUPS, VersusScope } from './versus-protocol';
import clips from './versus-pool.json';

// A Versus room in the page, for a match against the CPU. It runs the server's
// rules (versus-match.ts) and sends the same messages, so the page draws it like
// any other match. Nothing is saved or counted: it's gone when the page is.

const pool = clips as unknown as Pool;
const YOU = 'you';
const CPU = 'cpu';
const here = () => true;

export interface CpuRoom extends Room {
  /** The player can hear the clip: the CPU starts listening too. */
  heard(): void;
  /** The clip can't be heard: the CPU won't answer it unless it's heard after all. */
  silent(): void;
  /** Stop the match's clock, and start it again where it stopped. */
  hold(): void;
  resume(): void;
}

export function openCpuRoom(scope: VersusScope, strength: Strength, member: Member, onMessage: (msg: ServerMessage) => void, rand: Rand = Math.random): CpuRoom {
  const match = newMatch(scope);
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heldAt: number | null = null;
  let heldFor = 0;
  let answer: { pick: number; ms: number; at: number } | null = null;
  let unheard = false;

  const now = () => (heldAt ?? performance.now()) - heldFor;

  /** Do whatever is due, tell the page, and wait for the next thing. */
  function settle(): void {
    clearTimeout(timer);
    if (closed || heldAt !== null) return;
    if (answer && now() >= answer.at) {
      setAnswer(match, CPU, match.round, answer.pick, answer.ms, now());
      answer = null;
    }
    // With the CPU sitting out, there's no other answer to wait for.
    if (unheard && match.phase === 'play' && match.seats[0].pick) match.deadline = now();
    tick(match, now());
    if (match.phase === 'reveal' || match.phase === 'over') { answer = null; unheard = false; }
    const next = Math.min(answer?.at ?? Infinity, match.deadline ?? Infinity);
    if (next < Infinity) timer = setTimeout(settle, Math.max(0, Math.ceil(next - now())));
    // Later, as from a server: the page isn't in the middle of its own move.
    queueMicrotask(() => {
      const view = closed || heldAt !== null ? null : viewFor(match, YOU, here, now());
      if (view) onMessage(view);
    });
  }

  function ready(): void {
    for (const key of [CPU, YOU]) setReady(match, key, pool, now(), rand);
  }
  function loaded(round: number): void {
    for (const key of [CPU, YOU]) setLoaded(match, key, round, now());
  }

  const members = (scope === 'all' ? VERSUS_GROUPS : [scope])
    .flatMap((group) => [...new Set(pool[group].map((l) => l[3]))].map((id): Member => ({ group, id })))
    .filter((m) => m.group !== member.group || m.id !== member.id);
  join(match, YOU, member, here);
  join(match, CPU, pickFrom(members, rand), here);
  ready();
  settle();

  return {
    send(msg) {
      if (msg.t === 'member') setMember(match, YOU, msg.member);
      else if (msg.t === 'ready') ready();
      else if (msg.t === 'loaded') loaded(msg.round);
      else setAnswer(match, YOU, msg.round, msg.pick, msg.ms, now());
      settle();
    },
    heard() {
      if (match.phase !== 'play' || answer || match.seats[1].pick) return;
      unheard = false;
      const plan = cpuAnswer(pool, match.questions[match.round], strength, rand);
      answer = { ...plan, at: now() + plan.ms };
      settle();
    },
    silent() {
      if (match.phase !== 'load' && match.phase !== 'play') return;
      unheard = true;
      loaded(match.round);
      settle();
    },
    hold() {
      heldAt ??= performance.now();
      clearTimeout(timer);
    },
    resume() {
      if (heldAt === null) return;
      heldFor += performance.now() - heldAt;
      heldAt = null;
      settle();
    },
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}
