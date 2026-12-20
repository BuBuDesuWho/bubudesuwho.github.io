import { describe, expect, it } from 'vitest';
import { SlotState, type LyricToken, type Slot } from '../types';
import { buildRows, hasWords, nextOpen, padColumns, passages, progressOf, resumeLine, voiceCounts } from './play-rows';

const slot = (id: number, range: [number, number], over: Partial<Slot> & { members?: number[] } = {}): Slot => ({
  id, range, ans: [1], diff: 1, active: false, revealed: false, choices: [], state: SlotState.Idle, element: null,
  mapping: { id, range, ...(over.members ? { members: over.members } : {}) }, ...over,
});
const token = (id: number, text: string, textJp?: string, src: 'mapping' | 'calls' = 'mapping'): LyricToken =>
  ({ id, type: 'lyric', text, textJp, src, mapping: { id, range: [id, id + 1] } });

describe('buildRows', () => {
  it("lists only this level's lines, in time order, numbered", () => {
    const rows = buildRows({ slots: [slot(2, [9, 10]), slot(0, [5, 6]), slot(1, [7, 8], { diff: 2 })], lyrics: [], diff: 1 });
    expect(rows.map((r) => [r.start, r.n])).toEqual([[5, 1], [9, 2]]);
  });

  it('gives a joined slot all of its lines', () => {
    const rows = buildRows({
      slots: [slot(9, [0, 4], { members: [0, 1] })],
      lyrics: [token(0, 'one', 'いち'), token(1, 'two', '')], diff: 1,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toEqual(['one', 'two']);
    expect(rows[0].jp).toEqual(['いち']);
  });

  it('does not take the words of a call that shares an id', () => {
    const rows = buildRows({ slots: [slot(0, [0, 1])], lyrics: [token(0, 'la'), token(0, 'hai!', undefined, 'calls')], diff: 1 });
    expect(rows[0].text).toEqual(['la']);
  });
});

describe('hasWords', () => {
  it('needs a sung line; calls alone are not lyrics', () => {
    expect(hasWords([token(0, 'la')])).toBe(true);
    expect(hasWords([token(0, 'hai!', undefined, 'calls'), token(1, '')])).toBe(false);
  });
});

describe('passages', () => {
  const rows = (...ranges: [number, number][]) =>
    buildRows({ slots: ranges.map((r, i) => slot(i, r)), lyrics: [], diff: 1 });
  it('breaks on silence, measured from the latest end so an overlap does not split', () => {
    expect(passages(rows([0, 20], [5, 6], [21, 22], [30, 31])).map((p) => p.length)).toEqual([3, 1]);
  });
  it('has nothing to show for no rows', () => { expect(passages([])).toEqual([]); });
});

describe('resumeLine', () => {
  const lines = [slot(0, [0, 1], { state: SlotState.Correct }), slot(1, [2, 3]), slot(2, [4, 5], { state: SlotState.Wrong })];
  it('is the selected line while that one is open', () => {
    expect(resumeLine(lines, lines[2])).toBe(lines[2]);
    expect(resumeLine(lines, lines[1])).toBe(lines[1]);
  });
  it('is the next open line otherwise', () => {
    expect(resumeLine(lines, lines[0])).toBe(lines[1]);
    expect(resumeLine(lines, null)).toBe(lines[1]);
    expect(resumeLine(lines.slice(0, 1), lines[0])).toBeNull();
  });
});

describe('padColumns', () => {
  it('never leaves empty columns for a small unit and stacks big casts', () => {
    expect([3, 9, 12].map((n) => padColumns(n, false))).toEqual([3, 5, 5]);
    expect([2, 9, 12].map((n) => padColumns(n, true))).toEqual([2, 3, 5]);
  });
});

describe('progress', () => {
  const a = slot(0, [0, 1], { state: SlotState.Correct, choices: [1] });
  const b = slot(1, [1, 2], { state: SlotState.Wrong, choices: [2] });
  const c = slot(2, [2, 3], { choices: [1], ans: [1, 2] });
  it('separates cleared, unchecked and open lines', () => {
    expect(progressOf([a, b, c])).toEqual({ total: 3, cleared: 1, waiting: 1, open: [b, c] });
  });
  it('finds the next open line, wrapping past the end', () => {
    expect(nextOpen([a, b, c], b)).toBe(c);
    expect(nextOpen([a, b, c], c)).toBe(b);
    expect(nextOpen([a], a)).toBeNull();
    expect(nextOpen([a, b], null)).toBe(b);
  });
  it('counts voices per member', () => {
    expect(voiceCounts([a, c])).toEqual([{ id: 1, lines: 2 }, { id: 2, lines: 1 }]);
  });
});
