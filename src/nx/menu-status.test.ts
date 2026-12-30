import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isProgress } from '../save-merge';
import { MENU_KEYS, menuStatus } from './menu-status';

const DAY = '2026-12-30';
let saved: Map<string, string>;
const save = (key: string, value: unknown) => saved.set(key, typeof value === 'string' ? value : JSON.stringify(value));
const round = (guesses: (string | null)[], gaveUp = false) => ({ songId: 'a', guesses, gaveUp });

beforeEach(() => {
  saved = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe('menuStatus', () => {
  it('says nothing on a first visit, or about another day', () => {
    save('bubudle-daily-group:aqours-2026-12-29', { correct: true, guesses: ['1'] });
    save('songguess-intro-2026-12-29', round(['a']));
    expect(menuStatus('aqours', DAY)).toEqual({ bubudle: undefined, utadle: undefined, album: undefined });
  });

  it("reads the group's own Bubudle, or the one last picked", () => {
    save(`bubudle-daily-group:aqours-${DAY}`, { correct: true, guesses: ['1'] });
    save(`bubudle-daily-mode:anime-${DAY}`, { correct: false, guesses: ['1', '2'] });
    expect(menuStatus('aqours', DAY).bubudle).toEqual({ text: 'Solved', done: 100 });
    expect(menuStatus('muse', DAY).bubudle).toBeUndefined();
    save('bubudle-daily-scope', 'mode:anime');
    expect(menuStatus('aqours', DAY).bubudle).toEqual({ text: 'Played' });
  });

  it('counts the two Utadle rounds once each is over', () => {
    save(`songguess-intro-${DAY}`, round(['x']));
    expect(menuStatus('aqours', DAY).utadle).toBeUndefined();
    save(`songguess-intro-${DAY}`, round(['x', 'a']));
    expect(menuStatus('aqours', DAY).utadle).toEqual({ text: '1 of 2', done: 50 });
    save(`songguess-place-${DAY}`, round([], true));
    expect(menuStatus('aqours', DAY).utadle).toEqual({ text: 'Done', done: 100 });
  });

  it('counts pictures not looked at yet', () => {
    save('learn-album', { won: ['p1', 'p2'], fresh: ['p2'], games: {}, wear: {} });
    expect(menuStatus('aqours', DAY).album).toEqual({ text: '1 new' });
  });

  it('puts up with junk', () => {
    for (const key of [`bubudle-daily-group:aqours-${DAY}`, `songguess-intro-${DAY}`, 'learn-album']) save(key, '{no');
    expect(menuStatus('aqours', DAY)).toEqual({ bubudle: undefined, utadle: undefined, album: undefined });
  });

  it('is told of every key it reads', () => {
    for (const key of [`bubudle-daily-group:aqours-${DAY}`, 'bubudle-daily-scope', `songguess-place-${DAY}`, 'learn-album', 'group']) expect(MENU_KEYS.test(key)).toBe(true);
    expect(MENU_KEYS.test('volume')).toBe(false);
  });
});

it('keeps which menu to the device it was picked on', () => {
  expect(isProgress('nx-menu') || isProgress('nx-sidebar')).toBe(false);
});
