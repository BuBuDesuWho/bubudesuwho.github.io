// What the Stats page says about first tries: how fast, how often right, and
// who gets taken for whom. Pure; stats-tries.ts draws it.

import type { TryLine } from './storage';
import { isLineRight } from './hist';

/** A first try with its song's group, whose member ids it uses. */
export interface GroupTry extends TryLine { group: string }

export interface SingerRef { group: string; id: number }
/** Folds a member who appears in several groups into one. */
export type SingerOf = (group: string, id: number) => SingerRef;

/** Fewer than this and one odd song decides the figure. */
export const MIN_TRIES = 20;
export const MIN_TIMES = 20;
export const MIN_PER_SINGER = 8;
export const MIN_SINGERS = 4;
export const MIN_MIXUPS = 3;
const TREND_SPAN = { min: 30, max: 100 };
const CHART = { min: 10, bars: 8 };
const TOP_SINGERS = 3;
const TOP_MIXUPS = 5;

export function median(values: number[]): number {
  return quantile(values, 0.5);
}

function quantile(values: number[], q: number): number {
  const v = [...values].sort((a, b) => a - b);
  const at = (v.length - 1) * q;
  const low = Math.floor(at);
  return v[low] + ((v[low + 1] ?? v[low]) - v[low]) * (at - low);
}

/** Speed is only read off solo lines named right first time: a wrong guess isn't
 *  recognising anyone, and one pick for several singers doesn't say whose voice it was. */
export function speedTries(tries: GroupTry[]): (GroupTry & { seconds: number })[] {
  return tries.filter((t): t is GroupTry & { seconds: number } =>
    t.seconds !== undefined && t.ans.length === 1 && isLineRight(t.picks, t.ans));
}

export interface Accuracy { lines: number; first: number; final: number }

/** Shares of the same lines, 0 to 1: right at once, and right by the end of the play. */
export function accuracy(tries: GroupTry[]): Accuracy | null {
  if (tries.length < MIN_TRIES) return null;
  const first = tries.filter((t) => isLineRight(t.picks, t.ans)).length;
  const fixed = tries.filter((t) => t.fixed).length;
  return { lines: tries.length, first: first / tries.length, final: (first + fixed) / tries.length };
}

export interface Trend {
  /** Answers in each of the two spans compared. */
  span: number;
  now: number;
  before: number;
  /** 'same' when the difference is within what chance alone gives. */
  way: 'faster' | 'slower' | 'same';
}

/** The latest answers against as many before them. `times` is oldest first. */
export function trend(times: number[]): Trend | null {
  const span = Math.min(TREND_SPAN.max, Math.floor(times.length / 2));
  if (span < TREND_SPAN.min) return null;
  const late = times.slice(-span);
  const early = times.slice(-2 * span, -span);
  const [now, before] = [median(late), median(early)];
  // A median's standard error, from the quartiles so one long wait can't swell it.
  const error = (v: number[]) => (0.93 * (quantile(v, 0.75) - quantile(v, 0.25))) / Math.sqrt(span);
  const enough = Math.max(0.1, 1.5 * Math.hypot(error(late), error(early)));
  const way = Math.abs(now - before) < enough ? 'same' : now < before ? 'faster' : 'slower';
  return { span, now, before, way };
}

/** Medians of equal shares of the answers, oldest first, for the chart. */
export function timeline(times: number[]): number[] {
  const bars = Math.min(CHART.bars, Math.floor(times.length / CHART.min));
  if (bars < 3) return [];
  return Array.from({ length: bars }, (_, i) =>
    median(times.slice(Math.floor((i * times.length) / bars), Math.floor(((i + 1) * times.length) / bars))));
}

export interface SingerSpeed extends SingerRef { seconds: number; answers: number }

const keyOf = (s: SingerRef) => `${s.group}:${s.id}`;

/** The two ends of the list, never the same singer in both. Null until there are
 *  enough singers with enough answers to rank. */
export function singerSpeeds(tries: GroupTry[], singerOf: SingerOf): { fastest: SingerSpeed[]; slowest: SingerSpeed[] } | null {
  const by = new Map<string, { who: SingerRef; times: number[] }>();
  for (const t of speedTries(tries)) {
    const who = singerOf(t.group, t.ans[0]);
    const entry = by.get(keyOf(who)) ?? { who, times: [] };
    entry.times.push(t.seconds);
    by.set(keyOf(who), entry);
  }
  const ranked = [...by.values()]
    .filter((e) => e.times.length >= MIN_PER_SINGER)
    .map((e): SingerSpeed => ({ ...e.who, seconds: median(e.times), answers: e.times.length }))
    .sort((a, b) => a.seconds - b.seconds);
  if (ranked.length < MIN_SINGERS) return null;
  const n = Math.min(TOP_SINGERS, Math.floor(ranked.length / 2));
  return { fastest: ranked.slice(0, n), slowest: ranked.slice(-n).reverse() };
}

export interface MixUp {
  picked: SingerRef;
  was: SingerRef;
  times: number;
  /** First tries at lines `was` sings. */
  of: number;
}

/** Who was picked for whom. Only answers off by exactly one singer say so: one
 *  wrong pick and one singer missed. With more wrong there's no telling which pick
 *  stood for which singer, and a duet with one pick is a miss, not a mix-up. */
export function mixUps(tries: GroupTry[], singerOf: SingerOf): MixUp[] {
  const pairs = new Map<string, MixUp>();
  const lines = new Map<string, number>();
  for (const { group, picks, ans } of tries) {
    for (const id of ans) {
      const k = keyOf(singerOf(group, id));
      lines.set(k, (lines.get(k) ?? 0) + 1);
    }
    const wrong = picks.filter((id) => !ans.includes(id));
    const missed = ans.filter((id) => !picks.includes(id));
    if (wrong.length !== 1 || missed.length !== 1) continue;
    const [picked, was] = [singerOf(group, wrong[0]), singerOf(group, missed[0])];
    const k = `${keyOf(picked)}>${keyOf(was)}`;
    const pair = pairs.get(k) ?? { picked, was, times: 0, of: 0 };
    pair.times++;
    pairs.set(k, pair);
  }
  return [...pairs.values()]
    .filter((p) => p.times >= MIN_MIXUPS)
    .map((p) => ({ ...p, of: lines.get(keyOf(p.was))! }))
    .sort((a, b) => b.times - a.times || b.times / b.of - a.times / a.of)
    .slice(0, TOP_MIXUPS);
}
