import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SlotState, type Slot, type Song } from './types';

vi.mock('./player', () => ({ loadSong() {} }));
vi.stubGlobal('navigator', { userAgent: 'test' });
vi.stubGlobal('location', { search: '' });

const { loadSong, makeSlotsFromBase, songLineIndex } = await import('./game');
const { state } = await import('./game-state');
const { loadChoicesForSong, saveChoicesForSong } = await import('./storage');

const line = (id: number, start: number) => ({ id, mapping: { id, range: [start, start + 1] as [number, number], ans: [1] } });
const song = (id: string): Song =>
  ({ id, name: id, group: 'aqours', ogg: 'sound/a.ogg', singers: [1, 2], slotsBase: [line(0, 0), line(1, 5)], lyricsBase: [], calls: [] });

// Loading another song saves the picks of the one being left.
const leave = () => loadSong(song('next'));

describe('saving picks', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
    state.song = null;
    state.oneLineBoard = false;
  });

  /** A Bubudle board: the song's second line on its own. */
  function showOneLine(): Slot {
    saveChoicesForSong('a', { '0/1': [1], '5/6': [2] });
    loadSong(song('a'));
    state.oneLineBoard = true;
    state.slots = [makeSlotsFromBase(song('a').slotsBase)[1]];
    return state.slots[0];
  }

  it('keeps the play page answer for a line only looked at in Bubudle', () => {
    showOneLine();
    leave();
    expect(loadChoicesForSong('a')).toEqual({ '0/1': [1], '5/6': [2] });
  });

  it('keeps it through an unfinished or wrong Bubudle guess', () => {
    const slot = showOneLine();
    slot.choices = [1, 2];
    slot.state = SlotState.Wrong;
    leave();
    expect(loadChoicesForSong('a')['5/6']).toEqual([2]);
  });

  it('saves a right Bubudle answer', () => {
    const slot = showOneLine();
    slot.choices = [1];
    slot.state = SlotState.Correct;
    leave();
    expect(loadChoicesForSong('a')).toEqual({ '0/1': [1], '5/6': [1] });
  });

  it('still saves un-picked lines on the play page', () => {
    saveChoicesForSong('a', { '0/1': [1], '5/6': [2] });
    loadSong(song('a'));
    state.slots[0].choices = [1];
    leave();
    expect(loadChoicesForSong('a')).toEqual({ '0/1': [1], '5/6': [] });
  });
});

describe('songLineIndex', () => {
  const at = (id: number, start: number, diff?: number) =>
    ({ id, mapping: { id, range: [start, start + 1] as [number, number], ans: [1], diff } });
  const song = { slotsBase: [at(0, 0), at(1, 5, 2), at(2, 9)] };

  it('counts only the lines a play at that difficulty shows', () => {
    expect(songLineIndex(song, { range: [9, 10], diff: 1 })).toBe(1);
    expect(songLineIndex(song, { range: [5, 6], diff: 2 })).toBe(1);
  });
  it('says so when the song no longer has the line', () => {
    expect(songLineIndex(song, { range: [7, 8], diff: 1 })).toBe(-1);
  });
});
