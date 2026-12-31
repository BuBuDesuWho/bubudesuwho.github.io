import { getStorage, removeStorage, setStorage } from './storage';
import { GroupName } from './types';

// One favorite member at a time, identified by canonical {group, id}.
// Stored as JSON in 'favorite-member'. Null/missing means no favorite.
// It syncs between devices (save-merge.ts), and a backup carries it.

export const FAVORITE_KEY = 'favorite-member';

export interface FavoriteMember {
  group: GroupName;
  id: number;
}

const listeners = new Set<() => void>();

/** Run `fn` after every change, made on this page or come in from another device. */
export function onFavorite(fn: () => void): void {
  listeners.add(fn);
}

export const tellFavorite = (): void => listeners.forEach((fn) => fn());

export function getFavorite(): FavoriteMember | null {
  const raw = getStorage(FAVORITE_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (v && typeof v.group === 'string' && typeof v.id === 'number') {
      return { group: v.group as GroupName, id: v.id };
    }
  } catch { /* fall through */ }
  return null;
}

export function setFavorite(group: GroupName, id: number): void {
  setStorage(FAVORITE_KEY, JSON.stringify({ group, id }));
  tellFavorite();
}

export function clearFavorite(): void {
  removeStorage(FAVORITE_KEY);
  tellFavorite();
}

export function isFavorite(group: GroupName, id: number): boolean {
  const fav = getFavorite();
  return !!fav && fav.group === group && fav.id === id;
}
