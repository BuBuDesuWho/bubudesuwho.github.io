import { ALBUM_KEY, changeAlbum, parseAlbum, type AlbumSave, type Wear } from './album-save';
import { loadAllResults } from './bubudle-stats';
import { getContentBase } from './config';
import { frontGirls } from './front-girls';
import { getGroup, groupLabel, memberName, parentGroupOf } from './groups';
import { playResolver } from './hist';
import outfits from './outfits.json';
import { clearedSongs, countFor, due, GAMES, perGroup, stepsAt, type Game } from './rewards';
import { finishedRounds } from './songguess-round';
import { getStorage, loadHistory, setStorage } from './storage';
import type { MenuSong } from './types';
import { dress, dressPicked, starting, type Looks, type Outfit, type Unit } from './wardrobe';

// The person's album: which pictures they have, what the games have won them,
// and what they picked for everybody to wear.

// Not every outfit has everybody, which the JSON's own type can't say in Outfit's terms.
export const LOOKS = outfits as object as Record<string, Looks>;
export const GROUP_ORDER = ['nijigasaki', 'aqours', 'liella', 'muse'];
const NO_LOOKS: Looks = { sets: [], pictures: {}, games: { play: [], bubudle: [], utadle: [] } };

const start = new Set(Object.values(LOOKS).flatMap((l) => [...starting(l)]));
let album: AlbumSave = parseAlbum(null);
let won = new Set<string>();

const use = (now: AlbumSave): void => { album = now; won = new Set(now.won); };
const change = (fn: (a: AlbumSave) => void): void => use(changeAlbum(album, fn));
export const loadAlbum = (): void => use(parseAlbum(getStorage(ALBUM_KEY)));

/** A group that only adds guests to another wears the other's outfits. */
export const homeGroup = (group: string): string => (LOOKS[group] ? group : parentGroupOf(group) ?? group);
export const looksOf = (group: string): Looks => LOOKS[homeGroup(group)] ?? NO_LOOKS;

/** A year isn't a unit anyone sings as. */
export const unitsOf = (group: string): Unit[] => (getGroup(group)?.subunits ?? []).filter((u) => !/ years$/i.test(u.name));

export const has = (pic: string): boolean => start.has(pic) || won.has(pic);
export const pictureUrl = (group: string, pic: string): string => `${getContentBase()}css/images/thumbs/cutouts/${homeGroup(group)}/${pic}.webp`;
export const singerName = (group: string, id: number): string => memberName(group, id) ?? `#${id}`;

/** Who and what a picture shows. */
export function about(pic: string): { group: string; id: number; outfit?: Outfit } {
  for (const [group, { sets, pictures }] of Object.entries(LOOKS)) {
    const id = Object.keys(pictures).find((m) => pictures[m].includes(pic));
    if (id) return { group, id: Number(id), outfit: sets.find((o) => o.wear[id] === pic) };
  }
  throw new Error(`no picture ${pic}`);
}

/** The faces a group is known by, the middle one first. */
const USUAL: Record<string, number[]> = { muse: [1, 4, 9], aqours: [1, 6, 7], nijigasaki: [1, 7, 2], liella: [1, 2, 4] };

/** Won, but the page that shows it off hasn't yet. */
const unseen = (pic: string): boolean => album.fresh.includes(pic);

/** Her picture anywhere outside the album: the one she wears, else the last one they have of her. */
export function ownPicture(group: string, id: number): string | undefined {
  const pics = looksOf(group).pictures[id] ?? [];
  return girlWears(`${homeGroup(group)}/${id}`) ?? pics.filter((p) => has(p) && !unseen(p)).slice(-1)[0];
}

/** Three of a group for a small picture of it, the middle one first. */
export const groupFront = (group: string, favorite?: number): number[] =>
  frontGirls(looksOf(group).pictures, album.won.filter((p) => !unseen(p)), USUAL[homeGroup(group)] ?? [], favorite);

// ─── Pictures won ───────────────────────────────────────────────────
/** Adds these to the album, to be shown the next time `takeFresh` is asked. */
export function addFresh(pics: string[]): void {
  if (pics.every(has)) return;
  change((a) => {
    // Another tab may have given and shown some of these already.
    const news = pics.filter((p) => !start.has(p) && !a.won.includes(p));
    a.won.push(...news);
    a.fresh.push(...news);
  });
}

export const hasFresh = (): boolean => album.fresh.length > 0;

/** Pictures won and not shown yet. Showing them once is enough. */
export function takeFresh(): string[] {
  const all = album.fresh;
  if (all.length) change((a) => { a.fresh = a.fresh.filter((p) => !all.includes(p)); });
  return all;
}

const CLEARED_KEY = 'play-cleared';
export type Counts = Record<Game, Record<string, number>>;

/** What counts so far in each game, by group. `justCleared` is a song on the board that the history may not have whole. */
export function gameCounts(songs: MenuSong[], justCleared?: string): Counts {
  const byId = new Map(songs.map((s) => [s.id, s]));
  let kept: unknown;
  try { kept = JSON.parse(getStorage(CLEARED_KEY) ?? '[]'); } catch { /* the history still has the recent ones */ }
  const before = Array.isArray(kept) ? kept as string[] : [];
  const cleared = clearedSongs(loadHistory(), playResolver(songs), before);
  if (justCleared && byId.get(justCleared) && !byId.get(justCleared)!.hidden) cleared.add(justCleared);
  // The history drops its oldest plays once it's full, so what they cleared is kept apart.
  if (cleared.size > before.length) setStorage(CLEARED_KEY, JSON.stringify([...cleared].sort()));
  const groupOf = (id: string): string | undefined => { const s = byId.get(id); return s && homeGroup(s.group); };
  // A song that has left the library still counts for the group whose daily it was.
  const scopeGroup = (id: string): string | undefined => { const g = /^group:(.+)/.exec(id)?.[1]; return g && homeGroup(g); };
  const solved = (['intro', 'place'] as const).flatMap(finishedRounds).filter((r) => r.result.correct);
  return {
    play: perGroup(cleared, groupOf),
    bubudle: perGroup(loadAllResults().filter((d) => d.result.correct).map((d) => (byId.has(d.result.songId) ? d.result.songId : d.scope)), (id) => groupOf(id) ?? scopeGroup(id)),
    utadle: perGroup(solved.map((r) => r.result.songId), groupOf),
  };
}

/** Hands over every picture the games owe, and says which list each came from. */
export function claimGames(counts: Counts): { game: Game; group: string; pics: string[] }[] {
  loadAlbum();
  const owed = (a: AlbumSave): { game: Game; group: string; pics: string[] }[] => {
    const had = new Set([...start, ...a.won]);
    return GAMES.flatMap((game) => Object.keys(LOOKS).map((group) => ({
      game, group, pics: due(LOOKS[group].games[game], a.games[`${game}/${group}`] ?? [], (p) => had.has(p), stepsAt(game, counts[game][group] ?? 0)),
    }))).filter((o) => o.pics.length);
  };
  if (!owed(album).length) return [];
  let got: ReturnType<typeof owed> = [];
  change((a) => {
    got = owed(a);
    for (const { game, group, pics } of got) {
      a.won.push(...pics);
      (a.games[`${game}/${group}`] ??= []).push(...pics);
    }
  });
  return got;
}

/** How many it takes for the next picture of a list, or for `pic`; nothing if it isn't one of the list's still to win. */
export function needed(game: Game, group: string, pic?: string): number | undefined {
  const left = LOOKS[group].games[game].filter((p) => !has(p));
  const at = pic ? left.indexOf(pic) : left.length ? 0 : -1;
  return at < 0 ? undefined : countFor(game, (album.games[`${game}/${group}`] ?? []).length + at + 1);
}

/** `left`: songs or dailies still to go. */
export interface HowTo { text: string; link: string; label: string; left?: number }

/** How a game wins a picture that's still missing, and how far along it is. */
export function howToWin(pic: string, counts: Counts): HowTo | undefined {
  const { group } = about(pic);
  const game = GAMES.find((g) => LOOKS[group].games[g].includes(pic));
  const need = game && needed(game, group, pic);
  if (!game || !need) return undefined;
  const name = groupLabel(group);
  const one = `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
  const now = counts[game][group] ?? 0;
  const have = need > 1 ? ` You have ${now}.` : '';
  return { left: need - now, ...{
    play: { text: `Get every line right in ${need > 1 ? `${need} ${name} songs` : `${one} song`} in Play.${have}`, link: 'play.html', label: 'Open Play' },
    bubudle: { text: `Solve ${need > 1 ? `${need} ${name} dailies` : `${one} daily`} in Bubudle.${have}`, link: `bubudle.html?daily=${group}`, label: 'Open Bubudle' },
    utadle: { text: `Name ${need > 1 ? `${need} ${name} songs` : `${one} song`} in Utadle’s dailies.${have}`, link: 'utadle.html', label: 'Open Utadle' },
  }[game] };
}

// ─── What they wear ─────────────────────────────────────────────────
/** The picked picture of each singer on a line, or undefined for anyone to be dressed as usual. */
export const wornBy = (song: { id: string; group: string; singers: number[] }, ids: number[]): (string | undefined)[] =>
  dressPicked(looksOf(song.group), { ...song, group: homeGroup(song.group) }, ids, album.wear, unitsOf(homeGroup(song.group))).map((pic) => pic && pictureUrl(song.group, pic));

/** The picture of each singer on a line, all in one outfit. Undefined for anyone without one. */
export const dressed = (song: { id: string; group: string; singers: number[] }, ids: number[]): (string | undefined)[] =>
  dress(looksOf(song.group), { ...song, group: homeGroup(song.group) }, ids, album.wear, unitsOf(homeGroup(song.group))).map((pic) => pic && pictureUrl(song.group, pic));

export const wearing = (): Wear => album.wear;
/** `who` is `group/member`. */
export const girlWears = (who: string): string | undefined => album.wear.girls[who];
/** `who` is a group, or `group/unit`. */
export const groupWears = (who: string): string | undefined => album.wear.outfits[who];

const set = (kind: keyof Wear, who: string, what?: string): void => change(({ wear }) => {
  if (what) wear[kind][who] = what;
  else delete wear[kind][who];
});
export const wearGirl = (who: string, pic?: string): void => set('girls', who, pic);
export const wearGroup = (who: string, outfit?: string): void => set('outfits', who, outfit);

const inGroup = (group: string) => (who: string): boolean => who === group || who.startsWith(`${group}/`);
export const anyPicked = (group: string): boolean => Object.keys({ ...album.wear.girls, ...album.wear.outfits }).some(inGroup(group));
export function undress(group: string): void {
  change(({ wear }) => {
    for (const picks of [wear.girls, wear.outfits]) for (const who of Object.keys(picks).filter(inGroup(group))) delete picks[who];
  });
}

/** Whose songs an outfit can be picked for: units it dresses completely, and the group if it dresses most of them. */
export function wearers(group: string, outfit: Outfit): { who: string; name: string; ids: number[] }[] {
  const girls = Object.keys(looksOf(group).pictures).map(Number);
  const inIt = girls.filter((id) => outfit.wear[id]);
  return [
    ...(inIt.length >= girls.length * 0.8 ? [{ who: group, name: groupLabel(group), ids: inIt }] : []),
    ...unitsOf(group).filter((u) => u.memberIds.every((id) => outfit.wear[id])).map((u) => ({ who: `${group}/${u.name}`, name: u.name, ids: u.memberIds })),
  ];
}
