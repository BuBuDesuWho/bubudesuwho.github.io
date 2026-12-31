// How the album is saved (`learn-album`), apart from the pictures themselves, so
// a page can look at it without loading the outfit list.

import { getStorage, setStorage } from './storage';

export const ALBUM_KEY = 'learn-album';

/** What the person picked: a picture by `group/member`, an outfit by `group` or `group/unit`, and one song's by `group/song`. */
export interface Wear { girls: Record<string, string>; outfits: Record<string, string>; songs: Record<string, string> }

export interface AlbumSave {
  /** Every picture won. It only ever grows: a word forgotten later, or new prize lists, take nothing back. */
  won: string[];
  /** Won on the Learn page and not shown yet. */
  fresh: string[];
  wear: Wear;
}

const strings = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string'))] : []);
const entries = (x: unknown): [string, unknown][] => (x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x) : []);
/** A save can come from a file someone else made, and these end up in addresses and markup. */
const ID = /^[\w-]+$/;
const picks = (x: unknown): Record<string, string> =>
  Object.fromEntries(entries(x).filter((e): e is [string, string] => typeof e[1] === 'string' && ID.test(e[1])));

/** Never throws: what can't be read is left out. */
export function parseAlbum(raw: string | null | undefined): AlbumSave {
  let was: { won?: unknown; fresh?: unknown; wear?: { girls?: unknown; outfits?: unknown; songs?: unknown } } = {};
  try { was = (JSON.parse(raw ?? 'null') as typeof was | null) ?? {}; } catch { /* reads as an empty album */ }
  return {
    won: strings(was.won),
    fresh: strings(was.fresh),
    wear: { girls: picks(was.wear?.girls), outfits: picks(was.wear?.outfits), songs: picks(was.wear?.songs) },
  };
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];

/** Both albums' pictures, the same whichever comes first. Where they picked different clothes, `mine` stays. */
export function mergeAlbums(mine: AlbumSave, other: AlbumSave): AlbumSave {
  const shown = (s: AlbumSave, pic: string): boolean => s.won.includes(pic) && !s.fresh.includes(pic);
  return {
    won: union(mine.won, other.won).sort(),
    fresh: union(mine.fresh, other.fresh).filter((pic) => !shown(mine, pic) && !shown(other, pic)).sort(),
    wear: {
      girls: { ...other.wear.girls, ...mine.wear.girls }, outfits: { ...other.wear.outfits, ...mine.wear.outfits },
      songs: { ...other.wear.songs, ...mine.wear.songs },
    },
  };
}

/** Change the saved album. It starts from what is stored now, not from `mine`, because another tab may have won
 *  something since; `mine` only makes sure nothing this tab won goes missing. */
export function changeAlbum(mine: AlbumSave, change: (album: AlbumSave) => void): AlbumSave {
  const raw = getStorage(ALBUM_KEY);
  const now = raw === null ? structuredClone(mine) : parseAlbum(raw);
  now.won = union(now.won, mine.won);
  change(now);
  setStorage(ALBUM_KEY, JSON.stringify(now));
  return now;
}
