import { Pool, Question, Rand, pickFrom } from './versus-match';

// How the computer opponent answers a clip. Pure: the same random numbers give
// the same answers. Every clip in the pool has one singer, so what makes one
// hard is how little of it there is to hear and how rarely she sings alone.

export type Strength = 'easy' | 'normal' | 'hard';

interface Skill {
  /** Chance of a right answer on a clip of middling difficulty. */
  right: number;
  /** Its usual thinking time after LISTEN_MS on such a clip. */
  thinkMs: number;
}
export const SKILLS: Record<Strength, Skill> = {
  easy: { right: 0.45, thinkMs: 3800 },
  normal: { right: 0.65, thinkMs: 2500 },
  hard: { right: 0.85, thinkMs: 1400 },
};

/** Nobody hears a voice, places it and finds the button sooner than this. */
export const LISTEN_MS = 1_800;
/** The last moment it guesses, inside the time a round allows. */
export const LATEST_MS = 11_000;
/** How far the easiest and hardest clips move the chance of a right answer, together. */
const RIGHT_SWING = 0.4;
/** Spread of the thinking time: about two answers in three land within a factor of e^this. */
const SPREAD = 0.4;
/** An unsure answer takes longer. */
const DOUBT = 1.25;

/** Clips this long or longer count as easy, this short as hard (seconds). */
const LONG = 6;
const SHORT = 2;

/** 0 for a long clip of someone who often sings alone, 1 for a short clip of someone who hardly does. */
export function hardness(pool: Pool, { clip, answer }: Question): number {
  const solos = new Map<number, number>();
  for (const [, , , id] of pool[clip.group]) solos.set(id, (solos.get(id) ?? 0) + 1);
  const rare = 1 - (solos.get(answer) ?? 0) / Math.max(...solos.values());
  const short = Math.min(1, Math.max(0, (LONG - (clip.end - clip.start)) / (LONG - SHORT)));
  return 0.6 * short + 0.4 * rare;
}

/** A normally distributed number, mean 0 and spread 1 (Box–Muller). */
const normal = (rand: Rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

/** What it answers, and how long after first hearing the clip. */
export function cpuAnswer(pool: Pool, question: Question, strength: Strength, rand: Rand): { pick: number; ms: number } {
  const { right, thinkMs } = SKILLS[strength];
  const hard = hardness(pool, question);
  const knows = rand() < right - RIGHT_SWING * (hard - 0.5);
  const others = [...new Set(pool[question.clip.group].map((l) => l[3]))].filter((id) => id !== question.answer);
  const pick = knows ? question.answer : pickFrom(others, rand);
  const think = thinkMs * (0.7 + 0.6 * hard) * (knows ? 1 : DOUBT) * Math.exp(SPREAD * normal(rand));
  return { pick, ms: Math.round(Math.min(LATEST_MS, LISTEN_MS + think)) };
}
