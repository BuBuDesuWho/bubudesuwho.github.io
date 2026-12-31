import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SlotState, type Slot, type Song } from './types';

vi.mock('./player', () => ({ loadSong() {} }));
vi.stubGlobal('navigator', { userAgent: 'test' });
vi.stubGlobal('location', { search: '' });
vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null });

const {
  checkChoices, checkSlot, clearMark, loadSong, makeSlotsFromBase, resetChoices, restoreMarks, runRecords, snapshotPicks, storeChoices, toggleReveal,
} = await import('./game');
const { state } = await import('./game-state');
const { loadCheckedForSong, loadHistory, saveHistory } = await import('./storage');
const { buildProgress } = await import('./menu-discovery');

const line = (id: number, diff = 1) =>
  ({ id, mapping: { id, range: [id * 5, id * 5 + 1] as [number, number], ans: [1], diff } });
const song = (id = 'a'): Song => ({
  id, name: id, group: 'aqours', ogg: 'sound/a.ogg', singers: [1, 2],
  slotsBase: [line(0), line(1), line(2, 2)], lyricsBase: [], calls: [],
});
const menu = [{ id: 'a', name: 'a', group: 'aqours' }];
const element = { classList: { toggle() {}, remove() {} }, querySelectorAll: () => [], querySelector: () => null } as unknown as HTMLElement;

function open(id = 'a'): void {
  loadSong(song(id));
  state.diff = 1;
  state.slots.forEach((s) => { s.element = element; });
}
function answer(n: number, choices: number[]): void {
  const slot = state.slots[n];
  slot.choices = choices;
  clearMark(slot);
  checkSlot(slot);
}
const picks = () => loadHistory().map((r) => r.slots.map(([chosen]) => chosen));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  });
  vi.useFakeTimers({ now: new Date(2026, 5, 1, 12) });
  state.song = null;
  state.oneLineBoard = false;
  state.recordProgress = true;
  open();
});
afterEach(() => { vi.useRealTimers(); });

describe('play history', () => {
  it('is one record for a song checked line by line', () => {
    answer(0, [1]);
    expect(buildProgress(loadHistory(), menu).get('a')).toEqual({ plays: 1, best: 50, mastered: false });
    answer(1, [2]);
    answer(1, [1]);
    expect(picks()).toEqual([[[1], [1]]]);
    expect(buildProgress(loadHistory(), menu).get('a')).toEqual({ plays: 1, best: 100, mastered: true });
  });

  it('leaves earlier records alone, even one that looks the same', () => {
    const earlier = { date: '2026-06-01', songName: 'a', songId: 'a', slots: [[[1], [1]], [[], [1]]] as [number[], number[]][] };
    saveHistory(earlier);
    saveHistory({ date: '1/2/2020', songName: 'Old', slots: [[[1], [1]]] });
    answer(0, [1]);
    answer(1, [1]);
    expect(loadHistory().slice(0, 2)).toEqual([earlier, { date: '1/2/2020', songName: 'Old', slots: [[[1], [1]]] }]);
    expect(loadHistory()).toHaveLength(3);
  });

  it('notes the lines shown before they were right, until the picks are cleared', () => {
    toggleReveal(state.slots[0], true);
    answer(0, [1]);
    answer(1, [1]);
    toggleReveal(state.slots[1], true);
    expect(loadHistory()).toMatchObject([{ songId: 'a', shown: [0] }]);
    const undo = snapshotPicks();
    resetChoices();
    undo();
    checkChoices();
    expect(loadHistory()).toMatchObject([{ songId: 'a', shown: [0] }]);
    resetChoices();
    answer(0, [1]);
    expect(loadHistory()[1]).toEqual({ date: '2026-06-01', songName: 'a', songId: 'a', slots: [[[1], [1]], [[], [1]]] });
  });

  it('marks the hour a song was cleared, and a day with all its levels', () => {
    const marks = () => JSON.parse(localStorage.getItem('feat-marks') ?? '[]') as string[];
    vi.setSystemTime(new Date(2026, 5, 1, 22, 30));
    answer(0, [1]);
    expect(marks()).toEqual([]);
    answer(1, [1]);
    expect(marks()).toEqual(['late:aqours']);
    state.diff = 2;
    answer(2, [1]);
    expect(marks()).toEqual(['late:aqours', 'levels:aqours']);
  });

  it("doesn't count a pick nobody has checked", () => {
    state.slots[1].choices = [1];
    answer(0, [1]);
    expect(picks()).toEqual([[[1], []]]);
  });

  it('keeps a checked answer while the line is being picked over', () => {
    answer(0, [2]);
    state.slots[0].choices = [1];
    clearMark(state.slots[0]);
    answer(1, [1]);
    expect(picks()).toEqual([[[2], [1]]]);
  });

  it('keeps a line that was got right once', () => {
    answer(0, [1]);
    state.slots[0].choices = [2];
    checkChoices();
    expect(picks()).toEqual([[[1], []]]);
  });

  it('starts another record after a reset, and goes back on undo', () => {
    answer(0, [1]);
    const undo = snapshotPicks();
    resetChoices();
    expect(runRecords()).toEqual([]);
    undo();
    expect(runRecords()).toHaveLength(1);
    resetChoices();
    answer(0, [1]);
    expect(picks()).toEqual([[[1], []], [[1], []]]);
  });

  it('starts another record for another visit, level or day', () => {
    answer(0, [1]);
    state.diff = 2;
    answer(2, [1]);
    state.diff = 1;
    answer(1, [1]);
    expect(picks().map((r) => r.length).sort()).toEqual([2, 3]);
    vi.setSystemTime(new Date(2026, 5, 2, 0, 5));
    answer(1, [1]);
    expect(loadHistory().map((r) => r.date)).toEqual(['2026-06-01', '2026-06-01', '2026-06-02']);
    expect(runRecords()).toHaveLength(3);
    open('b');
    open('a');
    answer(0, [1]);
    expect(loadHistory()).toHaveLength(4);
  });

  it('keeps every Bubudle answer', () => {
    state.oneLineBoard = true;
    state.slots = [{ ...makeSlotsFromBase(song().slotsBase)[1], element } as Slot];
    answer(0, [2]);
    answer(0, [1]);
    expect(loadHistory().map((r) => [r.line, r.slots[0][0]])).toEqual([[1, [2]], [1, [1]]]);
  });
});

describe('marks from an earlier visit', () => {
  /** Leave and come back, the picks put back as the page does it. */
  function reopen(): void {
    const kept = state.slots.map((s) => s.choices);
    storeChoices();
    open('b');
    open('a');
    state.slots.forEach((s, i) => { s.choices = kept[i]; });
  }
  const marks = () => state.slots.map((s) => s.state);

  it('come back for checked lines only', () => {
    answer(0, [1]);
    answer(1, [2]);
    state.slots[2].choices = [1];
    reopen();
    expect(marks()).toEqual([SlotState.Idle, SlotState.Idle, SlotState.Idle]);
    restoreMarks();
    expect(marks()).toEqual([SlotState.Correct, SlotState.Wrong, SlotState.Idle]);
  });

  it("don't vouch for a pick changed under its mark", () => {
    answer(0, [2]);
    state.slots[0].choices = [1];
    reopen();
    restoreMarks();
    expect(marks()[0]).toBe(SlotState.Idle);
  });

  it('survive a visit that shows none', () => {
    answer(0, [1]);
    reopen();
    storeChoices();
    reopen();
    restoreMarks();
    expect(marks()[0]).toBe(SlotState.Correct);
  });

  it('are gone after a reset', () => {
    answer(0, [1]);
    storeChoices();
    resetChoices();
    expect(loadCheckedForSong('a')).toEqual({});
  });
});
