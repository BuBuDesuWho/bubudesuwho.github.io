import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTEN_MS } from './versus-cpu';
import { CpuRoom, openCpuRoom } from './versus-cpu-room';
import { ANSWER_MS, LEAD_MS, MatchView, REVEAL_MS, ROUNDS } from './versus-protocol';

const chika = { group: 'aqours', id: 1 } as const;
function seeded(seed = 1) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

let room: CpuRoom;
let view: MatchView;
let sent: number;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  vi.useFakeTimers();
  sent = 0;
  room = openCpuRoom('aqours', 'hard', chika, (v) => { view = v; sent++; }, seeded(3));
  await pass(0);
});
afterEach(() => { room.close(); vi.useRealTimers(); });

/** Load the round's clip and let it start. */
async function start(round = view.round) {
  room.send({ t: 'loaded', round });
  await pass(LEAD_MS);
}
const answer = (ms: number, pick = 1) => room.send({ t: 'answer', round: view.round, pick, ms });

describe('a match against the CPU', () => {
  it('goes straight to the first clip, against someone else from the group', () => {
    expect(view.phase).toBe('load');
    expect(view.you.member).toEqual(chika);
    expect(view.them?.member.group).toBe('aqours');
    expect(view.them?.member.id).not.toBe(chika.id);
  });
  it('plays five rounds to a result and rematches with new songs', async () => {
    const play = async () => {
      for (let r = 0; r < ROUNDS; r++) {
        await start(r);
        room.heard();
        await pass(2000);
        answer(2000);
        await pass(ANSWER_MS);
        expect(view.played).toHaveLength(r + 1);
        await pass(REVEAL_MS);
      }
    };
    await play();
    expect(view.phase).toBe('over');
    expect(view.them?.marks.every((m) => m.pick !== null && m.ms > LISTEN_MS)).toBe(true);
    const first = view.played.map((p) => p.clip.song);
    room.send({ t: 'ready' });
    await pass(0);
    expect([view.phase, view.round, view.you.score, view.them?.score]).toEqual(['load', 0, 0, 0]);
    await play();
    expect(view.played.some((p) => first.includes(p.clip.song))).toBe(false);
  });
  it('times the CPU from when the clip is heard, not when it was due', async () => {
    await start();
    await pass(2000);
    room.heard();
    await pass(LISTEN_MS);
    expect(view.them?.answered).toBe(false);
    await pass(ANSWER_MS);
    expect(view.them?.marks[0].ms).toBeGreaterThan(LISTEN_MS);
  });
  it('takes both answers when they come at the same moment', async () => {
    await start();
    room.heard();
    while (!view.them?.answered) await pass(1);
    answer(1900);
    await pass(0);
    expect(view.phase).toBe('reveal');
    expect(view.you.marks).toHaveLength(1);
    expect(view.them?.marks).toHaveLength(1);
    await pass(0);
    expect(view.you.marks[0].pick).toBe(1);
  });
  it("sits out a clip that won't play, and the answer comes up as soon as you pick", async () => {
    room.silent();
    await pass(LEAD_MS + 4000);
    expect(view.phase).toBe('play');
    expect(view.them?.answered).toBe(false);
    answer(4000);
    await pass(0);
    expect(view.phase).toBe('reveal');
    expect(view.them?.marks[0]).toMatchObject({ pick: null, points: 0 });
    await pass(REVEAL_MS);
    await start();
    room.heard();
    await pass(ANSWER_MS);
    expect(view.them?.answered).toBe(true);
  });
  it('joins back in if the clip is heard after all', async () => {
    await start();
    room.silent();
    await pass(500);
    room.heard();
    answer(100);
    await pass(0);
    expect(view.phase).toBe('play');
    await pass(LISTEN_MS + 8000);
    expect(view.them?.marks[0].pick).not.toBeNull();
  });
  it('stands still while held and goes on from the same moment', async () => {
    await start();
    room.heard();
    await pass(1000);
    room.hold();
    const before = sent;
    await pass(10 * 60_000);
    expect(sent).toBe(before);
    room.resume();
    await pass(0);
    expect(view.phase).toBe('play');
    expect(view.startsIn).toBeCloseTo(-1000, -1);
    expect(view.them?.answered).toBe(false);
    await pass(ANSWER_MS);
    expect(view.them?.answered).toBe(true);
    expect(view.phase).toBe('play');
  });
  it('says nothing more once left', async () => {
    await start();
    room.heard();
    room.close();
    const before = sent;
    await pass(60_000);
    expect(sent).toBe(before);
  });
});
