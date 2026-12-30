import { getContentBase } from '../config';
import { getGroup, parentGroupOf } from '../groups';
import outfits from '../outfits.json';
import { setStorage } from '../storage';
import { progress, saved, store } from './store';
import { dress, goalsOf, prizes, reached, starting, type Goal, type Looks, type Outfit, type Song, type Unit, type Wear } from './wardrobe';

// The person's album: which pictures they have, and what they picked for everybody to wear.

// Not every outfit has everybody, which the JSON's own type can't say in Outfit's terms.
const LOOKS = outfits as object as Record<string, Looks>;
const SAVED = 'learn-album';

/** What wins a picture. */
export interface Prize { song: string; goal: Goal; pics: string[]; done: boolean }

/** `won` only ever grows: a word forgotten later, or a new song shuffling the prizes, takes nothing back. */
const album = { won: new Set<string>(), fresh: [] as string[], wear: { girls: {}, outfits: {} } as Wear };
let prizeOf = new Map<string, string[][]>();
let start = new Set<string>();

/** A group that only adds guests to another wears the other's outfits. */
const homeGroup = (group: string): string => (LOOKS[group] ? group : parentGroupOf(group) ?? group);

export const looksOf = (group: string): Looks => LOOKS[homeGroup(group)] ?? { sets: [], pictures: {} };

/** A year isn't a unit anyone sings as. */
export const unitsOf = (group: string): Unit[] => (getGroup(group)?.subunits ?? []).filter((u) => !/ years$/i.test(u.name));

const songOf = (id: string): Song | undefined => {
  const s = store.list.find((x) => x.id === id);
  return s && { ...s, group: homeGroup(s.group) };
};

const keep = (): void => {
  setStorage(SAVED, JSON.stringify({ won: [...album.won], fresh: album.fresh, wear: album.wear }));
};

export function loadAlbum(): void {
  const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
  const picks = (x: unknown): Record<string, string> => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => typeof v === 'string'));
  const was = saved<{ won?: unknown; fresh?: unknown; wear?: { girls?: unknown; outfits?: unknown } }>(SAVED, {});
  album.won = new Set(strings(was.won));
  album.fresh = strings(was.fresh);
  album.wear = { girls: picks(was.wear?.girls), outfits: picks(was.wear?.outfits) };
  prizeOf = prizes(LOOKS, store.list.map((s) => songOf(s.id)!));
  start = new Set(Object.values(LOOKS).flatMap((l) => [...starting(l)]));
}

export const has = (pic: string): boolean => start.has(pic) || album.won.has(pic);

export function prizesOf(song: string): Prize[] {
  const { known, of } = progress(song);
  const won = prizeOf.get(song) ?? [];
  return goalsOf(of).map((goal, i) => ({ song, goal, pics: won[i] ?? [], done: reached(goal, known, store.best[song] ?? 0) })).filter((p) => p.pics.length);
}

/** Adds every picture that what they know has won and they don't have yet. */
export function claim(): void {
  const got = store.list.flatMap((s) => prizesOf(s.id)).filter((p) => p.done).flatMap((p) => p.pics).filter((p) => !has(p));
  if (!got.length) return;
  for (const p of got) album.won.add(p);
  album.fresh.push(...got);
  keep();
}

export const hasFresh = (): boolean => album.fresh.length > 0;

/** Pictures won and not shown yet. Showing them once is enough. */
export function takeFresh(): string[] {
  const all = album.fresh;
  if (all.length) { album.fresh = []; keep(); }
  return all;
}

export function howToWin(pic: string): Prize | undefined {
  const song = [...prizeOf].find(([, goals]) => goals.some((g) => g.includes(pic)))?.[0];
  return song ? prizesOf(song).find((p) => p.pics.includes(pic)) : undefined;
}

export const pictureUrl = (group: string, pic: string): string => `${getContentBase()}css/images/thumbs/cutouts/${homeGroup(group)}/${pic}.webp`;

/** The picture of each of a song's singers, as they stand on one of its lines. */
export function dressed(song: string, ids: number[]): (string | undefined)[] {
  const s = songOf(song);
  if (!s) return ids.map(() => undefined);
  return dress(looksOf(s.group), s, ids, album.wear, unitsOf(s.group)).map((pic) => pic && pictureUrl(s.group, pic));
}

/** Who and what a picture shows. */
export function about(pic: string): { group: string; id: number; outfit?: Outfit } {
  for (const [group, { sets, pictures }] of Object.entries(LOOKS)) {
    const id = Object.keys(pictures).find((m) => pictures[m].includes(pic));
    if (id) return { group, id: Number(id), outfit: sets.find((o) => o.wear[id] === pic) };
  }
  throw new Error(`no picture ${pic}`);
}

// ─── What they wear ─────────────────────────────────────────────────
/** `who` is `group/member`. */
export const girlWears = (who: string): string | undefined => album.wear.girls[who];
/** `who` is a group, or `group/unit`. */
export const groupWears = (who: string): string | undefined => album.wear.outfits[who];

const set = (picks: Record<string, string>, who: string, what?: string): void => {
  if (what) picks[who] = what;
  else delete picks[who];
  keep();
};
export const wearGirl = (who: string, pic?: string): void => set(album.wear.girls, who, pic);
export const wearGroup = (who: string, outfit?: string): void => set(album.wear.outfits, who, outfit);

const inGroup = (group: string) => (who: string): boolean => who === group || who.startsWith(`${group}/`);
export const anyPicked = (group: string): boolean => Object.keys({ ...album.wear.girls, ...album.wear.outfits }).some(inGroup(group));
export function songsChoose(group: string): void {
  for (const picks of [album.wear.girls, album.wear.outfits]) for (const who of Object.keys(picks).filter(inGroup(group))) delete picks[who];
  keep();
}

/** Whose songs an outfit can be picked for: units it dresses completely, and the group if it dresses most of them. */
export function wearers(group: string, outfit: Outfit): { who: string; name: string; ids: number[] }[] {
  const girls = Object.keys(looksOf(group).pictures).map(Number);
  const inIt = girls.filter((id) => outfit.wear[id]);
  return [
    ...(inIt.length >= girls.length * 0.8 ? [{ who: group, name: getGroup(group)?.name ?? group, ids: inIt }] : []),
    ...unitsOf(group).filter((u) => u.memberIds.every((id) => outfit.wear[id])).map((u) => ({ who: `${group}/${u.name}`, name: u.name, ids: u.memberIds })),
  ];
}

export const GROUP_ORDER = ['nijigasaki', 'aqours', 'liella', 'muse'];
export const albumGroups = (): string[] => GROUP_ORDER.filter((g) => store.list.some((s) => homeGroup(s.group) === g));
