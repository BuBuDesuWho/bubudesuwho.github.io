import type { GroupName, MenuSong } from './types';
import type { PoolSong } from './bubudle-lines';
import { seedFromString, shiftDate } from './bubudle-daily';
import { walkRotation } from './bubudle-rotation';
import { CLIP_SECONDS, GuessKind } from './songguess-config';

// The two dailies of the guess-the-song game: which song, and where in it the
// clip starts.
//
// A day the manifest records is pinned to what it served, so the song library
// growing or being edited can't change a day anyone has played. Days past the
// manifest are drawn from the songs not yet used this cycle, the same
// no-repeat walk Bubudle uses: excluding what was used survives songs being
// added, where an index into a fixed list would shift every later day.

/** The first day either daily is served. */
export const GUESS_START = '2026-12-20';

/** A song the game can ask about or accept as a guess. */
export interface GuessSong {
  id: string;
  name: string;
  name_jp?: string;
  group: GroupName;
  album?: string;
  subunit?: string;
  released?: string;
  /** Member ids of who sings it, from the pool. */
  singers?: number[];
  cover?: string;
  /** [start, end] of each timed line, for picking a random place. */
  lines: [number, number][];
}

export interface GuessPin {
  /** Song id. */
  s: string;
  /** Where the clip starts, for the random-place daily. */
  t?: number;
  /** Rotation cycle, absent for 0. */
  c?: number;
}

export type GuessManifest = Record<GuessKind, Record<string, GuessPin>>;

export interface GuessPick {
  song: GuessSong;
  /** Clip start in seconds. */
  start: number;
  cycle: number;
}

/**
 * The songs the game uses: listed (not a hidden second copy) songs that have
 * timed lines, from the groups `excluded` lets through. Sorted by id so the draw doesn't depend on the order the index
 * or pool happen to be written in.
 */
export function guessSongs(index: MenuSong[], pool: PoolSong[], excluded: (group: string) => boolean = () => false): GuessSong[] {
  const lines = new Map(pool.map((p) => [p.id, p.lines.map((l): [number, number] => [l[0], l[1]])]));
  const singers = new Map(pool.map((p) => [p.id, p.singers]));
  return index
    .filter((s) => !s.hidden && !s.sameAs && !excluded(s.group) && lines.has(s.id))
    .map((s) => ({ id: s.id, name: s.name, name_jp: s.name_jp, group: s.group, album: s.album, subunit: s.subunit, released: s.released, singers: singers.get(s.id), cover: s.cover, lines: lines.get(s.id)! }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Lines starting before this are the intro's ground; the random place leaves them out when it can. */
const PLACE_MIN_START = 20;

/** Where a random-place clip may start: the song's timed lines, past the intro when it has any there. */
export function placeStarts(song: GuessSong): number[] {
  const later = song.lines.filter((l) => l[0] >= PLACE_MIN_START);
  return (later.length ? later : song.lines).map((l) => l[0]);
}

/** Where the random-place clip starts: a timed line of the song, fixed by the date. */
export function placeStart(song: GuessSong, date: string): number {
  const from = placeStarts(song);
  if (from.length === 0) return 0;
  return from[seedFromString(`songguess-place|${song.id}|${date}`) % from.length];
}

const scopeOf = (kind: GuessKind) => `songguess:${kind}`;

/**
 * The day's song and clip. A pinned day wins as long as its song is still in
 * the game; anything else is walked from the last pinned day.
 */
export function pickGuess(kind: GuessKind, date: string, songs: GuessSong[], manifest: GuessManifest): GuessPick | null {
  if (songs.length === 0) return null;
  const days = manifest[kind] ?? {};
  const pinned = days[date];
  const pinnedSong = pinned && songs.find((s) => s.id === pinned.s);
  if (pinned && pinnedSong) {
    return { song: pinnedSong, start: kind === 'place' ? pinned.t ?? placeStart(pinnedSong, date) : 0, cycle: pinned.c ?? 0 };
  }

  const past = Object.entries(days).filter(([d]) => d < date);
  const cycle = past.reduce((max, [, e]) => Math.max(max, e.c ?? 0), 0);
  const used = new Set(past.filter(([, e]) => (e.c ?? 0) === cycle).map(([, e]) => e.s));
  const last = past.reduce<string | null>((m, [d]) => (m === null || d > m ? d : m), null);
  const from = last ? shiftDate(last, 1) : GUESS_START;
  const walked = walkRotation(songs, (s) => s.id, scopeOf(kind), used, cycle, from, date);
  if (!walked.pick) return null;
  return { song: walked.pick, start: kind === 'place' ? placeStart(walked.pick, date) : 0, cycle: walked.cycle };
}

/** The manifest entry for a pick, as written to songs/song-guess-manifest.json. */
export function pinFor(kind: GuessKind, pick: GuessPick): GuessPin {
  return { s: pick.song.id, ...(kind === 'place' ? { t: pick.start } : {}), ...(pick.cycle ? { c: pick.cycle } : {}) };
}

export function clipEnd(start: number): number {
  return start + CLIP_SECONDS;
}
