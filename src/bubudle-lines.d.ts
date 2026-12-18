import type { GroupName, LineEntry, LineObject } from './types';

export interface SongLine {
  lyric: string;
  lyricJp?: string;
  ans: number[];
  range: [number, number];
  diff: number;
  sourceLine: LineObject;
}

export interface SongLines {
  singers: number[];
  lines: SongLine[];
}

/** One line in the pool file: [start, end] or [start, end, diff]. */
export type PoolLine = [number, number] | [number, number, number];

/** A song as the Bubudle pool file carries it. */
export interface PoolSong {
  id: string;
  group: GroupName;
  menu?: GroupName;
  singers: number[];
  lines: PoolLine[];
  /** Positions (into lines) of the daily's spotlight lines; absent when none. */
  spot?: number[];
}

interface LinesSource {
  id: string;
  group: GroupName;
  menu?: GroupName;
  hidden?: boolean;
  lines?: LineEntry[];
}

export function songLines(song: LinesSource): SongLines | null;
/** The index fields isSingleRelease reads. */
export interface ReleaseInfo {
  releaseType?: string;
  trackPosition?: number;
}

export const SPOTLIGHT_MIN_SECONDS: number;
export function isSingleRelease(entry: ReleaseInfo | null | undefined): boolean;
export function isSpotlightLine(ans: readonly number[], range: readonly number[]): boolean;
export function poolSong(song: LinesSource, entry?: ReleaseInfo | null): PoolSong | null;
