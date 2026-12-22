import { describe, expect, it } from 'vitest';
import { ANSWER_MS, LEAD_MS, REVEAL_MS, ROUNDS, VERSUS_GROUPS, pointsFor } from './versus-protocol';
import { Match, Pool, drawQuestions, join, leave, newMatch, parseMember, setAnswer, setLoaded, setMember, setReady, tick, viewFor } from './versus-match';
import realPool from './versus-pool.json';

const pool = realPool as unknown as Pool;
const A = 'player-a';
const B = 'player-b';
const chika = { group: 'aqours', id: 1 } as const;
const riko = { group: 'aqours', id: 3 } as const;
const all = () => true;
/** Deterministic stand-in for Math.random. */
function seeded(seed = 1) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function seated(): Match {
  const m = newMatch('aqours');
  join(m, A, chika, all);
  join(m, B, riko, all);
  return m;
}
function started(now = 0): Match {
  const m = seated();
  setReady(m, A, pool, now, seeded());
  setReady(m, B, pool, now, seeded());
  return m;
}
/** Both loaded: the clip starts LEAD_MS later. */
function playing(now = 0): Match {
  const m = started(now);
  setLoaded(m, A, 0, now);
  setLoaded(m, B, 0, now);
  return m;
}

describe('drawing clips', () => {
  it('gives five different songs, each clip sung by the named member', () => {
    for (const scope of [...VERSUS_GROUPS, 'all'] as const) {
      const qs = drawQuestions(pool, scope, [], seeded(7));
      expect(new Set(qs.map((q) => q.clip.song)).size).toBe(ROUNDS);
      for (const q of qs) {
        expect(pool[q.clip.group]).toContainEqual([q.clip.song, q.clip.start, q.clip.end, q.answer]);
      }
    }
  });
  it('skips songs the room has used, and still finishes once every song is used', () => {
    const used = pool.muse.map((l) => l[0]).filter((s, i, a) => a.indexOf(s) === i);
    const spare = used.slice(5);
    expect(drawQuestions(pool, 'muse', used.slice(0, 5), seeded(3)).every((q) => spare.includes(q.clip.song))).toBe(true);
    expect(drawQuestions(pool, 'muse', used, seeded(3))).toHaveLength(ROUNDS);
  });
  it('asks quiet members about as often as the ones with the most lines', () => {
    const rand = seeded(11);
    const count = new Map<number, number>();
    for (let i = 0; i < 600; i++) for (const q of drawQuestions(pool, 'liella', [], rand)) count.set(q.answer, (count.get(q.answer) ?? 0) + 1);
    const n = [...count.values()];
    expect(Math.min(...n) / Math.max(...n)).toBeGreaterThan(0.7);
  });
});

describe('seats', () => {
  it('starts only when both are ready', () => {
    const m = seated();
    setReady(m, A, pool, 0, seeded());
    expect(m.phase).toBe('lobby');
    setReady(m, B, pool, 0, seeded());
    expect(m.phase).toBe('load');
  });
  it('needs a second player before it can start', () => {
    const m = newMatch('muse');
    join(m, A, chika, all);
    setReady(m, A, pool, 0, seeded());
    expect(m.phase).toBe('lobby');
  });
  it('turns a third player away', () => {
    expect(join(seated(), 'player-c', chika, all)).toBe('full');
  });
  it('gives a returning player their own seat back', () => {
    const m = seated();
    expect(join(m, B, chika, all)).toBe('ok');
    expect(m.seats).toHaveLength(2);
    expect(m.seats[1].member).toEqual(riko);
  });
  it('lets a new friend take the seat of one who left, but never the first seat', () => {
    const m = seated();
    expect(join(m, 'player-c', chika, (k) => k === A)).toBe('ok');
    expect(m.seats.map((s) => s.key)).toEqual([A, 'player-c']);
    expect(join(m, 'player-d', chika, (k) => k === 'player-c')).toBe('full');
  });
  it('keeps the seat of a player who drops mid-match', () => {
    expect(join(started(), 'player-c', chika, (k) => k === A)).toBe('full');
  });
  it('un-readies a player who leaves the lobby', () => {
    const m = seated();
    setReady(m, A, pool, 0, seeded());
    leave(m, A);
    setReady(m, B, pool, 0, seeded());
    expect(m.phase).toBe('lobby');
  });
  it('locks the member once ready', () => {
    const m = seated();
    setMember(m, A, riko);
    setReady(m, A, pool, 0, seeded());
    setMember(m, A, chika);
    expect(m.seats[0].member).toEqual(riko);
  });
});

describe('a round', () => {
  it('scores the right answer by speed and the wrong one nothing', () => {
    const m = playing();
    const { answer } = m.questions[0];
    setAnswer(m, A, 0, answer, 3000, LEAD_MS + 3100);
    expect(m.phase).toBe('play');
    setAnswer(m, B, 0, answer === 1 ? 2 : 1, 1000, LEAD_MS + 3200);
    expect(m.phase).toBe('reveal');
    expect(m.seats[0].marks[0]).toEqual({ pick: answer, ms: 3000, right: true, points: pointsFor(true, 3000) });
    expect(m.seats[1].marks[0].points).toBe(0);
  });
  it('keeps the first answer', () => {
    const m = playing();
    setAnswer(m, A, 0, 1, 2000, LEAD_MS + 2000);
    setAnswer(m, A, 0, 2, 2500, LEAD_MS + 2500);
    expect(m.seats[0].pick?.pick).toBe(1);
  });
  it("doesn't take the player's word for an impossible time", () => {
    const m = playing();
    setAnswer(m, A, 0, 1, 10, LEAD_MS + 9000);
    expect(m.seats[0].pick?.ms).toBe(6000);
    const n = playing();
    setAnswer(n, A, 0, 1, 10, LEAD_MS - 200);
    expect(n.seats[0].pick).toBeNull();
    setAnswer(n, A, 0, 1, -50, LEAD_MS + 500);
    expect(n.seats[0].pick?.ms).toBe(0);
  });
  it('ignores answers for another round', () => {
    const m = playing();
    setAnswer(m, A, 1, 1, 2000, LEAD_MS + 2000);
    expect(m.seats[0].pick).toBeNull();
  });
  it('marks a missing answer when time runs out', () => {
    const m = playing();
    tick(m, m.deadline! - 1);
    expect(m.phase).toBe('play');
    tick(m, m.deadline!);
    expect(m.phase).toBe('reveal');
    expect(m.seats[0].marks[0]).toEqual({ pick: null, ms: ANSWER_MS, right: false, points: 0 });
  });
  it("starts without a player whose audio won't load", () => {
    const m = started();
    setLoaded(m, A, 0, 100);
    expect(m.phase).toBe('load');
    tick(m, m.deadline!);
    expect(m.phase).toBe('play');
  });
});

describe('a whole match', () => {
  function playOut(m: Match, now: number, winner: string | null): number {
    for (let r = 0; r < ROUNDS; r++) {
      setLoaded(m, A, r, now); setLoaded(m, B, r, now);
      now += LEAD_MS + 2000;
      const { answer } = m.questions[r];
      for (const k of [A, B]) setAnswer(m, k, r, winner === null || k === winner ? answer : 99, 2000, now);
      now += REVEAL_MS;
      expect(tick(m, now)).toBe(r === ROUNDS - 1);
    }
    return now;
  }
  it('ends after five rounds, counts the win, and rematches with new songs', () => {
    const m = started();
    const first = m.questions.map((q) => q.clip.song);
    const now = playOut(m, 0, B);
    expect(m.phase).toBe('over');
    expect(m.deadline).toBeNull();
    expect(m.seats.map((s) => s.wins)).toEqual([0, 1]);
    setReady(m, A, pool, now, seeded(5));
    expect(m.phase).toBe('over');
    setReady(m, B, pool, now, seeded(5));
    expect(m.phase).toBe('load');
    expect(m.seats.every((s) => s.marks.length === 0)).toBe(true);
    expect(m.questions.some((q) => first.includes(q.clip.song))).toBe(false);
  });
  it('gives nobody the win on a tie', () => {
    const m = started();
    playOut(m, 0, null);
    expect(m.seats.map((s) => s.wins)).toEqual([0, 0]);
  });
});

describe('what a player is sent', () => {
  it("hides the answer, the other player's pick and both keys until the reveal", () => {
    const m = playing();
    setAnswer(m, B, 0, 7, 2000, LEAD_MS + 2000);
    const sent = JSON.stringify(viewFor(m, A, all, LEAD_MS + 2000));
    const v = viewFor(m, A, all, LEAD_MS + 2000)!;
    expect(v.them?.answered).toBe(true);
    expect(v.them?.marks).toEqual([]);
    expect(v.played).toEqual([]);
    expect(v.yourPick).toBeNull();
    expect(sent).not.toContain('player-');
    expect(sent).not.toContain('"answer"');
    expect(sent).not.toContain('"pick"');
  });
  it('shows the answer and the next clip during the reveal', () => {
    const m = playing();
    tick(m, m.deadline!);
    const v = viewFor(m, A, all, 0)!;
    expect(v.played).toEqual([{ clip: m.questions[0].clip, answer: m.questions[0].answer }]);
    expect(v.next).toEqual(m.questions[1].clip);
  });
  it('says how long until the clip starts', () => {
    expect(viewFor(playing(1000), A, all, 1500)!.startsIn).toBe(LEAD_MS - 500);
  });
  it('is nothing for someone without a seat', () => {
    expect(viewFor(seated(), 'player-c', all, 0)).toBeNull();
  });
});

describe('parseMember', () => {
  it('takes a known group and a sane id only', () => {
    expect(parseMember({ group: 'muse', id: 4 })).toEqual({ group: 'muse', id: 4 });
    for (const bad of [null, 'x', { group: 'all', id: 1 }, { group: 'bts', id: 1 }, { group: 'muse', id: 0 }, { group: 'muse', id: 1.5 }, { group: 'muse', id: '1' }]) {
      expect(parseMember(bad)).toBeNull();
    }
  });
});
