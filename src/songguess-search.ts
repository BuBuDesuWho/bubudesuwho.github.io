import { normalize, rankSongs, searchFields, SearchFields } from './menu-discovery';
import type { GuessSong } from './songguess-daily';

// Utadle's guess box. Titles rank first, as on the song menu; behind them a song is
// also found by who sings it (group, unit, member names, short forms like "niji")
// and its release year, partial words included, so "qu4" lists QU4RTZ's songs.

const LIMIT = 30;

/**
 * Search fields with the singers folded into the low-weight album field, so a title
 * match always outranks a group or member match. `who` is the words to find the song by.
 */
export function guessFields(song: GuessSong, who: string[]): SearchFields {
  const base = searchFields(song);
  const year = song.released?.slice(0, 4) ?? '';
  // "A·ZU·NA" is typed "azuna" as well as "a zu na".
  const words = who.flatMap((w) => [w, w.replace(/[^\p{L}\p{N}]+/gu, '')]);
  return { ...base, album: normalize([song.album ?? '', ...words, year].join(' ')) };
}

export function searchGuesses(songs: GuessSong[], query: string, fields: Map<string, SearchFields>): GuessSong[] {
  return rankSongs(songs, query, undefined, fields).map((r) => r.song as GuessSong).slice(0, LIMIT);
}
