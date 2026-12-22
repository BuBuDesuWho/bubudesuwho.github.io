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

  it('keeps an unanswered line a moment past its end, then moves on', () => {
    const [a, b] = [line(10, 12), line(12, 16)];
    expect(lineToFollow([a, b], a, 13)).toBe(a);
    expect(lineToFollow([a, b], a, 13.3)).toBe(b);
  });

  it('moves on at once when the line has a pick', () => {
    const [a, b] = [line(10, 12, [1]), line(12, 16)];
    expect(lineToFollow([a, b], a, 12.1)).toBe(b);
  });

  it('gives a short line its turn even after it went by', () => {
    const [a, b, c] = [line(26.62, 27.08), line(27.3, 27.9), line(32.54, 33.12)];
    expect(lineToFollow([a, b, c], a, 28.2)).toBe(a);
    expect(lineToFollow([a, b, c], a, 28.3)).toBe(b);
    expect(lineToFollow([a, b, c], b, 29)).toBe(b);
    expect(lineToFollow([a, b, c], b, 32.6)).toBe(c);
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
