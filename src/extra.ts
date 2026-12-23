// extra.html is the play page over its own lists (songs/index.extra.json and
// songs/groups.extra.json). No other page links to it or reads those lists, so
// its songs stay out of the song list, the dailies, versus and the stats.

export const isExtraPath = (path: string): boolean => /\/extra(\.html)?$/.test(path);

export const IS_EXTRA = typeof location !== 'undefined' && isExtraPath(location.pathname);

/** The page song links open: this one while on extra, so its songs are found. */
export const PLAY_PAGE = IS_EXTRA ? location.pathname.split('/').pop()! : 'play.html';

/** Kept apart from the main site's: its plays would count in the site's stats, and its group isn't one of the site's. */
const OWN_KEYS = new Set(['hist', 'group', 'menu-filter', 'fav-songs']);

export const storageKey = (key: string, extra = IS_EXTRA): string => (extra && OWN_KEYS.has(key) ? `extra:${key}` : key);
