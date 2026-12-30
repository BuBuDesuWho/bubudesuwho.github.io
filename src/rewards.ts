// How playing wins pictures. Each game has its own list per group
// (outfits.json's `games`), and the only thing that counts is how much of the
// group has been played: no chance, no streaks, and nothing is taken back.

import { gradePlay, type PlayResolver } from './hist';
import type { Game } from './wardrobe';
import type { HistRecord } from './storage';

export type { Game } from './wardrobe';
export const GAMES: Game[] = ['play', 'bubudle', 'utadle'];

/** Pictures won by `count` cleared songs, or solved dailies: a song each, or the 1st daily, the 3rd, the 6th, the 9th... */
export const stepsAt = (game: Game, count: number): number => {
  if (game === 'play' || count < 1) return Math.max(0, count);
  return 1 + Math.floor(count / 3);
};

/** How many it takes for the `step`th picture. */
export const countFor = (game: Game, step: number): number => (game === 'play' || step < 2 ? step : 3 * (step - 1));

/** What a list still owes: the next pictures on it that aren't had yet, one for each step not given.
 *  `given` is what this game has already handed over. */
export function due(list: string[], given: string[], has: (pic: string) => boolean, steps: number): string[] {
  return list.filter((pic) => !has(pic)).slice(0, Math.max(0, steps - given.length));
}

/** Songs with every line right in one play, at any level. `kept` are ones saved before the history dropped its oldest plays. */
export function clearedSongs<S extends { id: string; name: string; hidden?: boolean }>(hist: HistRecord[], resolve: PlayResolver<S>, kept: string[] = []): Set<string> {
  const out = new Set(kept);
  for (const rec of hist) {
    const { total, correct } = gradePlay(rec.slots);
    // Bubudle's single lines weren't always marked as such, and no song has just one line.
    if (rec.line !== undefined || total < 2 || correct < total) continue;
    const song = resolve(rec);
    if (song && !song.hidden) out.add(song.id);
  }
  return out;
}

/** How many of these belong to each group. `groupOf` folds a guest group into the one it belongs to. */
export function perGroup(songs: Iterable<string>, groupOf: (song: string) => string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of songs) {
    const group = groupOf(id);
    if (group) out[group] = (out[group] ?? 0) + 1;
  }
  return out;
}
