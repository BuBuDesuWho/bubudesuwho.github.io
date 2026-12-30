import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportProfileDoc, importProfileDoc } from './profile';
import { loadHistory, loadTries, MAX_TRY_LINES, saveHistory, saveTries, type TryPlay } from './storage';

let store: Map<string, string>;
/** Characters the browser would take. */
let room = Infinity;

beforeEach(() => {
  store = new Map();
  room = Infinity;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > room) throw new Error('QuotaExceededError'); store.set(k, v); },
    get length() { return store.size; },
    key: (i: number) => [...store.keys()][i] ?? null,
  });
});

const play = (date: string, lines = 1, songId = 'a'): TryPlay => ({
  date, songId, lines: Array.from({ length: lines }, (_, line) => ({ line, picks: [1], ans: [1], seconds: 1.23 })),
});

describe('saved first tries', () => {
  it('come back as they were', () => {
    const p: TryPlay = { date: '2026-06-01', songId: 'a', lines: [
      { line: 0, picks: [1], ans: [1], seconds: 1.23 }, { line: 3, picks: [2], ans: [1, 2], fixed: true }, { line: 4, picks: [2], ans: [2], seconds: 0 },
    ] };
    expect(saveTries(p)).toBe(true);
    expect(loadTries()).toEqual([p]);
    expect(store.get('first-tries')).toBe('[["2026-06-01","a",[[0,[1],[1],123],[3,[2],[1,2],-1,1],[4,[2],[2],0]]]]');
  });

  it('take the place of how the play was last saved', () => {
    saveTries(play('2026-06-01', 1)); saveTries(play('2026-06-01', 2), play('2026-06-01', 1));
    expect(loadTries().map((p) => p.lines.length)).toEqual([2]);
  });

  it('drop the oldest plays past the cap', () => {
    for (let d = 1; d <= 5; d++) saveTries(play(`2026-06-0${d}`, MAX_TRY_LINES / 4));
    expect(loadTries().map((p) => p.date)).toEqual(['2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05']);
  });

  it('shed old plays when the browser is full, and never throw', () => {
    for (let d = 1; d <= 4; d++) saveTries(play(`2026-06-0${d}`, 50));
    room = store.get('first-tries')!.length;
    expect(saveTries(play('2026-06-05', 50))).toBe(true);
    expect(loadTries().map((p) => p.date)).toEqual(['2026-06-03', '2026-06-04', '2026-06-05']);
    room = 0;
    expect(saveTries(play('2026-06-06'))).toBe(false);
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    expect(saveTries(play('2026-06-06'))).toBe(false);
    expect(loadTries()).toEqual([]);
  });

  it.each(['null', '{}', '7', '{not json', '[null,["x"],["d","a",[[0,"1",[1],5]]]]'])('read %s as empty', (raw) => {
    store.set('first-tries', raw);
    expect(loadTries()).toEqual([]);
  });

  it('travel in a profile backup and merge with what is here, in date order', () => {
    saveTries(play('2026-06-01')); saveTries(play('2026-06-03'));
    const doc = exportProfileDoc('anime');
    store.clear();
    saveTries(play('2026-06-02')); saveTries(play('2026-06-03'));
    expect(importProfileDoc(doc)).toMatchObject({ triesAdded: 1, prefsReplaced: 0 });
    expect(loadTries().map((p) => p.date)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
  });

  it('leave the play history alone', () => {
    saveHistory({ date: '2026-06-01', songName: 'a', songId: 'a', slots: [[[1], [1]]] });
    const before = store.get('hist');
    saveTries(play('2026-06-01'));
    expect(store.get('hist')).toBe(before);
    expect(loadHistory()).toHaveLength(1);
  });
});
