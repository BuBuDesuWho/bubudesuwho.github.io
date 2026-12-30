import { ALBUM_KEY, parseAlbum } from '../album-save';
import { currentDateEst } from '../bubudle-daily';
import { roundStatus, type RoundState } from '../songguess-round';
import { getStorage } from '../storage';

// What the menu can say about today, from what's already saved. It's on every
// page, so nothing here loads the songs, the puzzles or the outfit list.

export interface Status {
  text: string;
  /** How full the lamp is, 0 to 100. Left out for something that isn't a share of anything. */
  done?: number;
}
export type StatusOf = Partial<Record<'bubudle' | 'utadle' | 'album', Status>>;

/** Saved keys that can change what the menu shows. */
export const MENU_KEYS = /^(bubudle-daily-|songguess-(intro|place)-|learn-album$|favorite-member$|(extra:)?group$)/;

function read<T>(key: string): Partial<T> | null {
  try {
    const v: unknown = JSON.parse(getStorage(key) ?? 'null');
    return v && typeof v === 'object' ? v as Partial<T> : null;
  } catch { return null; }
}

/** The daily Bubudle opens on: the last one picked, else the group's own. */
function bubudle(group: string, today: string): Status | undefined {
  const scope = getStorage('bubudle-daily-scope') || `group:${group}`;
  const result = read<{ correct: boolean; guesses: unknown }>(`bubudle-daily-${scope}-${today}`);
  if (!Array.isArray(result?.guesses)) return undefined;
  return result.correct ? { text: 'Solved', done: 100 } : { text: 'Played' };
}

function utadle(today: string): Status | undefined {
  const over = (['intro', 'place'] as const).filter((kind) => {
    const round = read<RoundState>(`songguess-${kind}-${today}`);
    return !!round && Array.isArray(round.guesses) && roundStatus(round as RoundState) !== 'playing';
  }).length;
  if (!over) return undefined;
  return over === 2 ? { text: 'Done', done: 100 } : { text: '1 of 2', done: 50 };
}

export function menuStatus(group: string, today = currentDateEst()): StatusOf {
  const fresh = parseAlbum(getStorage(ALBUM_KEY)).fresh.length;
  return {
    bubudle: bubudle(group, today),
    utadle: utadle(today),
    album: fresh ? { text: `${fresh} new` } : undefined,
  };
}
