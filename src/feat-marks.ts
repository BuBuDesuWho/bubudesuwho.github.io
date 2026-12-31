// The few things an achievement needs that no other save remembers: the hour a
// song was cleared, and matches won against the CPU. Kept as a set of short
// words, so two devices' marks simply add up.

import { getStorage, setStorage } from './storage';

export const MARKS_KEY = 'feat-marks';

export function loadMarks(): Set<string> {
  try {
    const all: unknown = JSON.parse(getStorage(MARKS_KEY) ?? '[]');
    return new Set(Array.isArray(all) ? all.filter((m): m is string => typeof m === 'string') : []);
  } catch { return new Set(); }
}

export function addMarks(marks: string[]): void {
  const have = loadMarks();
  if (marks.every((m) => have.has(m))) return;
  setStorage(MARKS_KEY, JSON.stringify([...new Set([...have, ...marks])].sort()));
}

/** What clearing a song at this hour is worth remembering for. `allLevels`: every one of its levels was cleared today. */
export function clearMarks(song: { id: string; group: string }, hour: number, allLevels: boolean): string[] {
  return [
    ...(hour >= 22 || hour < 4 ? [`late:${song.group}`] : []),
    ...(hour >= 4 && hour < 9 ? [`early:${song.id}`] : []),
    ...(allLevels ? [`levels:${song.group}`] : []),
  ];
}

/** `you` and `cpu` are the points of each round, in order. */
export function versusMarks(scope: string, you: number[], cpu: number[]): string[] {
  const sum = (points: number[]) => points.reduce((a, b) => a + b, 0);
  if (sum(you) <= sum(cpu)) return [];
  return [`versus:${scope}`, ...(sum(you.slice(0, -1)) < sum(cpu.slice(0, -1)) ? [`comeback:${scope}`] : [])];
}
