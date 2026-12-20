// No-repeat rotation for the daily pick.
//
// The original pick was `seed(scopeKey|date) % poolSize` — an independent draw
// every day with no memory of the ones before it, so lines recur by chance.
// That's the birthday paradox, not a bug: ~1 repeat per 123 days in the 9109-line
// All pool, and several a year in the 1600–3700-line group pools. 2026-08-08 and
// 2026-08-09 drew the same line that way.
//
// Instead each day draws from the lines *not yet used this cycle*; when every
// line has been used the cycle resets and the whole pool is in play again.
//
// Why exclusion rather than a shuffled list indexed by day number: a fixed
// permutation only holds while the pool is frozen. Adding one song renumbers
// every position after it, so every future day changes and a line already served
// can come back. Excluding what's been used survives the library growing, and
// growing is what this library does.

import { SPOTLIGHT_START, seedFromString, shiftDate } from './bubudle-daily';

/** Identity for a lyric line that survives the pool being rebuilt. */
export function lineKey(songId: string, range: readonly number[]): string {
  return `${songId}|${range[0]}|${range[1]}`;
}

export interface RotationState<T> {
  /** The pick for the requested date, or null if the pool is empty. */
  pick: T | null;
  /** Lines used so far in the cycle, after the walk. */
  used: Set<string>;
  /** How many times the pool has been exhausted and reset. */
  cycle: number;
}

/** Days a song is kept off the daily after it's been drawn, from SPOTLIGHT_START. */
export const SONG_GAP_DAYS = 7;

/**
 * What the spotlight rule needs to know about a pool line, and the songs already
 * drawn. `recent` maps date → song id for days before the walk (from the
 * manifest); the walk adds its own picks to it.
 */
export interface Spotlight<T> {
  songOf: (item: T) => string;
  isSpot: (item: T) => boolean;
  recent: Map<string, string>;
}

/** Whether `date` is a spotlight day for this scope: about one in two, fixed by the date. */
export function isSpotlightDay(scopeKey: string, date: string): boolean {
  return seedFromString(`spotlight|${scopeKey}|${date}`) % 2 === 0;
}

/**
 * The lines a day may draw from, out of the ones not yet used this cycle. From
 * SPOTLIGHT_START: none from a song drawn in the last SONG_GAP_DAYS days, and on a
 * spotlight day only spotlight lines. Each narrowing is skipped when it would leave
 * nothing, so a day always has a line, and it only ever narrows `remaining`, so
 * the no-repeat guarantee holds.
 */
function choicesFor<T>(remaining: T[], scopeKey: string, date: string, spot?: Spotlight<T>): T[] {
  if (!spot || date < SPOTLIGHT_START) return remaining;
  const recent = new Set<string>();
  for (let i = 1; i <= SONG_GAP_DAYS; i++) {
    const song = spot.recent.get(shiftDate(date, -i));
    if (song) recent.add(song);
  }
  let choices = remaining;
  const fresh = choices.filter((item) => !recent.has(spot.songOf(item)));
  if (fresh.length) choices = fresh;
  if (isSpotlightDay(scopeKey, date)) {
    const spots = choices.filter(spot.isSpot);
    if (spots.length) choices = spots;
  }
  return choices;
}

/**
 * Walk the rotation from `from` to `to` inclusive, returning the pick for `to`.
 *
 * Days are walked rather than jumped because each pick depends on everything
 * drawn before it. In practice the walk is 0–1 days: the manifest records every
 * past day, so only dates it hasn't caught up to yet are simulated. Without
 * `spot` every day is drawn as before SPOTLIGHT_START.
 */
export function walkRotation<T>(
  pool: T[],
  keyOf: (item: T) => string,
  scopeKey: string,
  used: Set<string>,
  cycle: number,
  from: string,
  to: string,
  spot?: Spotlight<T>,
): RotationState<T> {
  if (pool.length === 0) return { pick: null, used, cycle };

  const poolKeys = pool.map(keyOf);
  let remaining = pool.filter((_, i) => !used.has(poolKeys[i]));
  let keys = poolKeys.filter((k) => !used.has(k));
  let pick: T | null = null;
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    if (remaining.length === 0) {
      // Every line has had its turn — start the next cycle.
      used.clear();
      cycle += 1;
      remaining = pool.slice();
      keys = poolKeys.slice();
    }
    const choices = choicesFor(remaining, scopeKey, date, spot);
    pick = choices[seedFromString(`${scopeKey}|${date}`) % choices.length];
    const picked = keyOf(pick);
    used.add(picked);
    // Two lines can share a key, so drop every match.
    for (let i = keys.indexOf(picked); i !== -1; i = keys.indexOf(picked, i)) {
      keys.splice(i, 1);
      remaining.splice(i, 1);
    }
    spot?.recent.set(date, spot.songOf(pick));
  }
  return { pick, used, cycle };
}
