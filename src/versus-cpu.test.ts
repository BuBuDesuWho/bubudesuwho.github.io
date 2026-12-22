import { describe, expect, it } from 'vitest';
import { LATEST_MS, LISTEN_MS, Strength, cpuAnswer, hardness } from './versus-cpu';
import { Pool, Question, drawQuestions } from './versus-match';
import { ANSWER_MS } from './versus-protocol';
import realPool from './versus-pool.json';

const pool = realPool as unknown as Pool;
function seeded(seed = 1) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Clips drawn the way a match draws them. */
const drawn = (() => { const rand = seeded(9); return Array.from({ length: 300 }, () => drawQuestions(pool, 'all', [], rand)).flat(); })();

/** Three answers to each of those clips. */
function play(strength: Strength, keep: (q: Question) => boolean = () => true) {
  const rand = seeded(9);
  const got = drawn.filter(keep).flatMap((q) => [q, q, q])
    .map((q) => ({ q, ...cpuAnswer(pool, q, strength, rand) }));
  return {
    got,
    right: got.filter((a) => a.pick === a.q.answer).length / got.length,
    ms: got.reduce((sum, a) => sum + a.ms, 0) / got.length,
  };
}

describe('the CPU player', () => {
  it('gives the same answers for the same seed', () => {
    const [q] = drawQuestions(pool, 'aqours', [], seeded(4));
    const run = (seed: number) => { const r = seeded(seed); return Array.from({ length: 20 }, () => cpuAnswer(pool, q, 'normal', r)); };
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
  });
  it('is better and quicker at each strength, and never perfect', () => {
    const [easy, normal, hard] = (['easy', 'normal', 'hard'] as const).map((s) => play(s));
    expect(easy.right).toBeGreaterThan(0.3);
    expect(normal.right).toBeGreaterThan(easy.right + 0.1);
    expect(hard.right).toBeGreaterThan(normal.right + 0.1);
    expect(hard.right).toBeLessThan(0.95);
    expect(easy.ms).toBeGreaterThan(normal.ms + 500);
    expect(normal.ms).toBeGreaterThan(hard.ms + 500);
  });
  it('never answers before the clip could be recognised, or after time is up', () => {
    for (const s of ['easy', 'normal', 'hard'] as const) {
      const times = play(s).got.map((a) => a.ms);
      expect(Math.min(...times)).toBeGreaterThan(LISTEN_MS);
      expect(Math.max(...times)).toBeLessThanOrEqual(LATEST_MS);
      expect(new Set(times).size).toBeGreaterThan(1000);
    }
    expect(LATEST_MS).toBeLessThan(ANSWER_MS);
  });
  it('misses hard clips more often and takes longer over them', () => {
    for (const s of ['easy', 'normal', 'hard'] as const) {
      const [simple, tough] = [play(s, (q) => hardness(pool, q) < 0.4), play(s, (q) => hardness(pool, q) > 0.6)];
      expect(simple.right).toBeGreaterThan(tough.right + 0.05);
      expect(simple.ms).toBeLessThan(tough.ms);
    }
  });
  it('only picks members who are on the board', () => {
    for (const { q, pick } of play('easy').got) expect(pool[q.clip.group].some((l) => l[3] === pick)).toBe(true);
  });
});

describe('hardness', () => {
  it('rises for a shorter clip and for a member who seldom sings alone', () => {
    const clip = (id: number, seconds: number): Question => ({ answer: id, clip: { song: 'x', group: 'liella', start: 10, end: 10 + seconds } });
    expect(hardness(pool, clip(1, 7))).toBe(0);
    expect(hardness(pool, clip(1, 2.5))).toBeGreaterThan(hardness(pool, clip(1, 4)));
    expect(hardness(pool, clip(11, 4))).toBeGreaterThan(hardness(pool, clip(1, 4)));
    expect(hardness(pool, clip(11, 2))).toBeLessThanOrEqual(1);
  });
});
