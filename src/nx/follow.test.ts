import { describe, expect, it } from 'vitest';
import { SlotState, type Slot } from '../types';
import { lineToFollow } from './follow';

const line = (start: number, end: number, choices: number[] = []) =>
  ({ range: [start, end], choices, ans: [1], state: SlotState.Idle, revealed: false }) as unknown as Slot;

describe('lineToFollow', () => {
  it('chooses the line being sung when nothing was chosen', () => {
    const [a, b] = [line(10, 12), line(12, 14)];
    expect(lineToFollow([a, b], null, 12.5)).toBe(b);
    expect(lineToFollow([a, b], null, 5)).toBeNull();
  });

  it('moves with the song, answered or not', () => {
    for (const a of [line(10, 12), line(10, 12, [1])]) {
      const b = line(12, 16);
      expect(lineToFollow([a, b], a, 11.9)).toBe(a);
      expect(lineToFollow([a, b], a, 12)).toBe(b);
    }
  });

  it('never trails through a run of short lines', () => {
    const lines = [line(101.22, 103.5), line(103.5, 104.82), line(104.37, 107.37), line(107.37, 108.47)];
    let on: Slot | null = null;
    for (const [time, want] of [[102, 0], [103.6, 1], [104.4, 2], [107.4, 3]] as const) {
      on = lineToFollow(lines, on, time);
      expect(on).toBe(lines[want]);
    }
  });

  it('stays on an unanswered line in the gap after it', () => {
    const [a, b] = [line(10, 12), line(14, 16)];
    expect(lineToFollow([a, b], a, 13)).toBe(a);
    expect(lineToFollow([a, b], a, 14)).toBe(b);
  });

  it('still offers a missed line while nobody sings', () => {
    const [a, b, c] = [line(26.62, 27.08, [1]), line(27.3, 27.9), line(32.54, 33.12)];
    expect(lineToFollow([a, b, c], a, 29.4)).toBe(b);
    expect(lineToFollow([a, b, c], a, 32)).toBe(b);
    expect(lineToFollow([a, b, c], b, 32.6)).toBe(c);
  });

  it('goes straight to where the song jumped', () => {
    const [a, b, c] = [line(10, 12), line(12, 16), line(40, 44)];
    expect(lineToFollow([a, b, c], a, 41)).toBe(c);
    expect(lineToFollow([a, b, c], c, 11)).toBe(a);
  });
});
