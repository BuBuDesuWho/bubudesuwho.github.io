import { getStorage, setStorage } from './storage';

// Typed accessors for the simple scalar preferences: each owns its key, its
// default, and its parse/serialize. Call sites read/write real values and
// never touch a key string. Keys with bespoke logic stay with their owners —
// the menu's group/sort/groupBy (validation + legacy migration) and diff
// (clamped to the song's max) are not simple scalars.

interface Pref<T> {
  get(): T;
  set(v: T): void;
}

/** Boolean stored as 'true' / 'false'. Absent falls back to `def` — note the
 *  defaults differ per key (autoscroll/themed default on, the rest off). */
function boolPref(key: string, def: boolean): Pref<boolean> {
  return {
    get: () => { const v = getStorage(key); return v == null ? def : v === 'true'; },
    set: (v) => { setStorage(key, String(v)); },
  };
}

function numPref(key: string, def: number, parse: (s: string) => number): Pref<number> {
  return {
    get: () => {
      const v = parse(getStorage(key) ?? '');
      return Number.isFinite(v) ? v : def;
    },
    set: (v) => { setStorage(key, String(v)); },
  };
}

/** String enum stored verbatim; any value other than `on` reads as `off`. */
function enumPref<A extends string, B extends string>(key: string, on: A, off: B): Pref<A | B> {
  return {
    get: () => (getStorage(key) === on ? on : off),
    set: (v) => { setStorage(key, v); },
  };
}

/** One of a list of strings; anything else reads as the first. */
function choicePref<T extends string>(key: string, options: readonly T[]): Pref<T> {
  return {
    get: () => options.find((o) => o === getStorage(key)) ?? options[0],
    set: (v) => { setStorage(key, v); },
  };
}

export const SELECT_LAYOUTS = ['wheel', 'carousel', 'rack', 'wall'] as const;
export type SelectLayout = (typeof SELECT_LAYOUTS)[number];

/** 'auto' is the sidebar on a wide window and the cast on a narrow one (nx/menu-mode.ts). */
export const MENUS = ['auto', 'side', 'cast'] as const;

export const prefs = {
  // play.html toggles
  autoscroll: boolPref('autoscroll', true),
  /** ↑ and ↓ take the song to the line, instead of only choosing it. */
  arrowsSeek: boolPref('arrows-seek', false),
  themed: boolPref('themed', true),
  hints: boolPref('hints', false),
  inline: boolPref('inline', false),
  calls: boolPref('calls', false),
  callSFX: boolPref('callSFX', false),
  jpLyrics: boolPref('jpLyrics', false),
  /** New look: the lyrics panel prints each line's other script under it. */
  bothScripts: boolPref('both-scripts', false),

  // play.html scalars
  lyricsMode: numPref('lyrics', 0, (s) => parseInt(s, 10)),
  volume: numPref('volume', 0.3, parseFloat),
  playbackRate: numPref('playbackRate', 1, parseFloat),

  // song select (new look)
  selectLayout: choicePref('select-layout', SELECT_LAYOUTS),
  selectPreview: boolPref('select-preview', false),

  // app-wide toggles
  palette: enumPref('palette', 'official', 'default'),
  theme: enumPref('theme', 'dark', 'light'),
  ui: enumPref('ui', 'classic', 'new'),
  /** New look: which menu, and whether the sidebar is left open beside the page. */
  menu: choicePref('nx-menu', MENUS),
  sidebar: boolPref('nx-sidebar', true),
};
