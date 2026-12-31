import { getStorage, removeStorage, setStorage } from './storage';
import { GroupName } from './types';

// One favorite member per group, identified by canonical {group, id}. The last
// one picked is the main one: the buddy, and the pages' colour.
// Stored as JSON in 'favorite-member': the main one, with the other groups' in
// `others`, latest first. Missing means no favorite.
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

/** Every favorite in a saved value, the main one first. Empty for one that can't be read. */
export function parseFavorites(raw: string | null | undefined): FavoriteMember[] {
  let v: unknown;
  try { v = JSON.parse(raw ?? 'null'); } catch { return []; }
  const others = (v as { others?: unknown } | null)?.others;
  const seen = new Set<string>();
  return [v, ...(Array.isArray(others) ? others : [])].flatMap((m) => {
    if (!m || typeof m.group !== 'string' || typeof m.id !== 'number' || seen.has(m.group)) return [];
    seen.add(m.group);
    return [{ group: m.group as GroupName, id: m.id as number }];
  });
}

export const packFavorites = ([main, ...others]: FavoriteMember[]): string =>
  JSON.stringify({ ...main, ...(others.length ? { others } : {}) });

export const getFavorites = (): FavoriteMember[] => parseFavorites(getStorage(FAVORITE_KEY));

/** The main one. */
export const getFavorite = (): FavoriteMember | null => getFavorites()[0] ?? null;

export const favoriteIn = (group: string): FavoriteMember | null => getFavorites().find((f) => f.group === group) ?? null;

/** In place of the group's last one, and now the main one. */
export function setFavorite(group: GroupName, id: number): void {
  setStorage(FAVORITE_KEY, packFavorites([{ group, id }, ...getFavorites().filter((f) => f.group !== group)]));
  tellFavorite();
}

export function clearFavorite(group: string): void {
  const left = getFavorites().filter((f) => f.group !== group);
  if (left.length) setStorage(FAVORITE_KEY, packFavorites(left));
  else removeStorage(FAVORITE_KEY);
  tellFavorite();
}

export const isFavorite = (group: string, id: number): boolean => favoriteIn(group)?.id === id;
