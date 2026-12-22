import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from './types';

const song: Song = {
  id: 'a', name: 'a', group: 'aqours', ogg: 'sound/a.ogg', singers: [1, 2], lyricsBase: [], calls: [],
  slotsBase: [0, 1].map((id) => ({ id, mapping: { id, range: [id * 5 + 5, id * 5 + 8] as [number, number], ans: [1], diff: 1 } })),
};
let time = 0;
let now = 0;
let playing = true;
vi.mock('./player', () => ({
  loadSong() {}, getCurrentTime: () => time, isPlaying: () => playing, getRate: () => 1,
}));
vi.stubGlobal('navigator', { userAgent: 'test' });
vi.stubGlobal('location', { search: '' });
vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, hidden: false, documentElement: { classList: { contains: () => false } } });

const { checkSlot, checkChoices, followTries, loadSong, makeSlotsFromBase, pickSinger, resetChoices, restoreChoices, toggleReveal } = await import('./game');
const { state } = await import('./game-state');
const { registerGroup } = await import('./groups');
registerGroup({ slug: 'aqours', name: 'Aqours', members: [1, 2].map((id) => ({ id, name: String(id), color: '#000000' })) } as Parameters<typeof registerGroup>[0]);
const { loadTries, loadHistory, saveChoicesForSong } = await import('./storage');

const board = { classList: { toggle() {}, remove() {}, add() {} }, querySelectorAll: () => [], querySelector: () => null } as unknown as HTMLElement;
/** toggleChoice reads a button's singers and whether it's on. */
const button = (id: number) => ({ dataset: { value: String(id) }, classList: { contains: () => false } }) as unknown as HTMLElement;

function run(to: number): void {
  while (time < to) { time += 0.02; now += 20; followTries(time, false, false); }
}
const press = (n: number, singer: number) => pickSinger(button(singer), state.slots[n]);

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  Object.assign(state, { song: null, oneLineBoard: false, recordProgress: true, editMode: false });
  time = 0; now = 0; playing = true;
  loadSong(song);
  state.slots.forEach((s) => { s.element = board; });
  followTries(0, true, false);
});

describe('first tries on the play page', () => {
  it('are saved once per line, one record per play, next to an untouched history', () => {
    run(6); press(0, 2); checkSlot(state.slots[0]);
    run(11.5); press(1, 1); checkSlot(state.slots[1]);
    state.slots[0].choices = [1]; checkChoices();
    expect(loadTries()).toEqual([{ date: expect.any(String), songId: 'a', lines: [
      { line: 0, picks: [2], ans: [1], seconds: expect.closeTo(1, 1), fixed: true },
      { line: 1, picks: [1], ans: [1], seconds: expect.closeTo(1.5, 1) },
    ] }]);
    expect(loadHistory().map((h) => h.slots)).toEqual([[[[1], [1]], [[1], [1]]]]);
  });

  it('go without a time when paused, and without a try once shown or restored', () => {
    run(6); playing = false; press(0, 1); checkSlot(state.slots[0]);
    toggleReveal(state.slots[1], true);
    press(1, 1); checkSlot(state.slots[1]);
    expect(loadTries()[0].lines).toEqual([{ line: 0, picks: [1], ans: [1] }]);

    loadSong(song);
    saveChoicesForSong('a', { '5/8': [1] });
    const el = { ...board, querySelector: () => button(1) } as unknown as HTMLElement;
    state.singers = [1, 2];
    state.slots.forEach((s) => { s.element = el; });
    restoreChoices();
    expect(state.slots[0].choices).toEqual([1]);
    checkSlot(state.slots[0]);
    expect(loadTries()).toHaveLength(1);
  });

  it('start a second record when the song starts over after a reset', () => {
    run(6); press(0, 1); checkSlot(state.slots[0]);
    resetChoices();
    time = 0; followTries(0, true, false);
    run(6); press(0, 1); checkSlot(state.slots[0]);
    expect(loadTries()).toHaveLength(2);
  });

  it('leave Bubudle and the editor out', () => {
    state.oneLineBoard = true;
    press(0, 1); checkSlot(state.slots[0]);
    state.oneLineBoard = false;
    state.editMode = true;
    press(1, 1); checkSlot(state.slots[1]);
    expect(loadTries()).toEqual([]);
    // Leaving the editor makes the lines anew, after it showed their answers.
    state.editMode = false;
    state.slots = makeSlotsFromBase(song.slotsBase);
    state.slots.forEach((s) => { s.element = board; });
    press(1, 1); checkSlot(state.slots[1]);
    expect(loadTries()).toEqual([]);
  });
});
