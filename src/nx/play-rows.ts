import type { LyricToken, Slot } from '../types';
import { SlotState } from '../types';

// What the new look's play screen shows, worked out from the shared game state.
// No DOM here so it can be unit tested.

/** A line to answer at this level. Everything else in the song (lines everyone
 *  sings, harder ones, calls) is on the lyric sheet, not in this list. */
export interface PlayRow {
  key: string;
  start: number;
  end: number;
  text: string[];
  jp: string[];
  slot: Slot;
  /** Position among this level's lines, from 1. */
  n: number;
}

/** The mappings a slot stands for: several when lines were joined into one answer. */
export const coveredIds = (slot: Slot): number[] => slot.mapping.members ?? [slot.mapping.id];

const isWords = (l: LyricToken) => l.type === 'lyric' && l.src !== 'calls';

/** Whether the song has lyrics to print, rather than timings alone. */
export const hasWords = (lyrics: LyricToken[]): boolean => lyrics.some((l) => isWords(l) && !!l.text?.trim());

/** The lines asked at a level, in song order. */
export function buildRows(input: { slots: Slot[]; lyrics: LyricToken[]; diff: number }): PlayRow[] {
  const words = new Map<number, LyricToken>();
  for (const l of input.lyrics) if (isWords(l) && l.mapping) words.set(l.mapping.id, l);
  return input.slots
    .filter((slot) => slot.diff <= input.diff)
    .sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1])
    .map((slot, i) => {
      const said = coveredIds(slot).map((id) => words.get(id));
      return {
        key: `s${slot.id}`, start: slot.range[0], end: slot.range[1], slot, n: i + 1,
        text: said.map((l) => l?.text ?? '').filter(Boolean),
        jp: said.map((l) => l?.textJp ?? '').filter(Boolean),
      };
    });
}

/** Breath between lines this long starts a new passage, in seconds. */
export const PASSAGE_GAP = 4;

/** Split a song with no lyrics into the stretches where someone is singing. */
export function passages(rows: PlayRow[]): PlayRow[][] {
  const out: PlayRow[][] = [];
  let end = -Infinity;
  for (const r of rows) {
    if (r.start - end >= PASSAGE_GAP || !out.length) out.push([]);
    out[out.length - 1].push(r);
    end = Math.max(end, r.end);
  }
  return out;
}

/** Columns for the member pad. More than nine members get stacked tiles. */
export function padColumns(members: number, phone: boolean): number {
  if (phone) return members > 9 ? 5 : Math.min(3, members);
  return Math.min(5, members);
}

export interface Progress {
  total: number;
  cleared: number;
  /** Picked, but not checked since. */
  waiting: number;
  open: Slot[];
}

/** Where a set of lines stands. `open` is every line still to get right. */
export function progressOf(slots: Slot[]): Progress {
  const open = slots.filter((s) => s.state !== SlotState.Correct);
  return {
    total: slots.length,
    cleared: slots.length - open.length,
    waiting: open.filter((s) => s.state === SlotState.Idle && s.choices.length > 0).length,
    open,
  };
}

/** The next line to work on after `from`, wrapping; null once all are right. */
export function nextOpen(slots: Slot[], from: Slot | null): Slot | null {
  const at = from ? slots.indexOf(from) : -1;
  const order = [...slots.slice(at + 1), ...slots.slice(0, at + 1)];
  return order.find((s) => s.state !== SlotState.Correct) ?? null;
}

/** Where to pick a song up again: the line they're on while it's open, else the next open one. */
export function resumeLine(slots: Slot[], selected: Slot | null): Slot | null {
  return selected && slots.includes(selected) && selected.state !== SlotState.Correct ? selected : nextOpen(slots, selected);
}

/** Lines each member sang, most first. Only for a cleared song: next to an
 *  unfinished one these counts give the missing lines away. */
export function voiceCounts(slots: Slot[]): { id: number; lines: number }[] {
  const n = new Map<number, number>();
  for (const s of slots) for (const id of s.ans) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n].map(([id, lines]) => ({ id, lines })).sort((a, b) => b.lines - a.lines || a.id - b.id);
}
