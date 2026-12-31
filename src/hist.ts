// Reading play history: which song a record belongs to, and how it scored.
// Every page that folds `hist` goes through here so the menu, stats and the
// results card can't disagree about either.

import type { HistRecord } from './storage';
import { SlotState } from './types';
import { slotState } from './answer';
import { isoDay } from './achievements';
import { findLastIndex } from './utils';

interface HistSong {
  id: string;
  name: string;
  hidden?: boolean;
  sameAs?: string;
  formerId?: string;
}

export type PlayResolver<S extends HistSong> = (rec: Pick<HistRecord, 'songId' | 'songName'>) => S | undefined;

/** Map a history record to its song: by id when the record has one, else by
 *  name. Records saved before ids were stored only carry the display name,
 *  and a few songs share one (hidden test variants sit next to the real
 *  song), so a name prefers the first non-hidden song that has it. A record
 *  whose id no longer exists also falls back to its name, and one whose song is
 *  a second copy (`sameAs`) counts for the listed one.
 *  Two songs once shared some ids: the one that moved (`formerId`) keeps the
 *  plays saved under its name. */
export function playResolver<S extends HistSong>(songs: readonly S[]): PlayResolver<S> {
  const byId = new Map<string, S>();
  const byName = new Map<string, S>();
  const moved = new Map<string, S>();
  for (const s of songs) {
    byId.set(s.id, s);
    if (s.formerId) moved.set(`${s.formerId}|${s.name.trim()}`, s);
    const name = s.name.trim();
    const prev = byName.get(name);
    if (!prev || (prev.hidden && !s.hidden)) byName.set(name, s);
  }
  return (rec) => {
    const own = rec.songId ? moved.get(`${rec.songId}|${rec.songName.trim()}`) ?? byId.get(rec.songId) : undefined;
    if (!own) return byName.get(rec.songName.trim());
    return (own.sameAs ? byId.get(own.sameAs) : undefined) ?? own;
  };
}

/** Was this line answered exactly right? Same rule as the play page's Check. */
export function isLineRight(chosen: number[], ans: number[]): boolean {
  return slotState(chosen, ans) === SlotState.Correct;
}

/** Every line right. One line answered in Bubudle isn't the whole song. */
export function isPerfectPlay(rec: Pick<HistRecord, 'slots' | 'line'>): boolean {
  const { total, correct } = gradePlay(rec.slots);
  return rec.line === undefined && total > 0 && correct === total;
}

/** Where a record's nth line sits in its song, or -1 when that isn't known. */
export function linePosition(rec: Pick<HistRecord, 'line'>, n: number): number {
  return rec.line ?? n;
}

export interface PlayGrade {
  /** Lines in the play, answered or not. */
  total: number;
  /** Lines with at least one pick. */
  attempted: number;
  correct: number;
}

export function gradePlay(slots: HistRecord['slots']): PlayGrade {
  let attempted = 0;
  let correct = 0;
  for (const [chosen, ans] of slots) {
    if (chosen.length === 0) continue;
    attempted++;
    if (isLineRight(chosen, ans)) correct++;
  }
  return { total: slots.length, attempted, correct };
}

/** `hist` without `records`, taking one entry out for each. The same score on
 *  the same day is two equal records, and only the later one is meant. */
export function withoutRecords(hist: HistRecord[], records: HistRecord[]): HistRecord[] {
  const out = [...hist];
  for (const rec of records) {
    const key = JSON.stringify([rec.date, rec.songId, rec.slots, rec.line, rec.shown]);
    const at = findLastIndex(out, (r) => JSON.stringify([r.date, r.songId, r.slots, r.line, r.shown]) === key);
    if (at >= 0) out.splice(at, 1);
  }
  return out;
}

/** Today as a local-time YYYY-MM-DD (not UTC, so a late-night play lands on
 *  the day the player saw). */
export function histDate(d: Date = new Date()): string {
  return isoDay(d);
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A stored date for display. New records are ISO days, shown in the
 *  browser's locale like the older toLocaleDateString() records already are. */
export function formatHistDate(raw: string): string {
  const m = ISO_DAY.exec(raw);
  if (!m) return raw;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString();
}
