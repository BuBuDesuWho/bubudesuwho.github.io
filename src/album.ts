import { localeDateOrder, parseStoredDate } from './achievements';
import { ALBUM_KEY, changeAlbum, parseAlbum, type AlbumSave, type Wear } from './album-save';
import { loadScopeResults } from './bubudle-stats';
import { getContentBase } from './config';
import { loadMarks } from './feat-marks';
import { clearedSongs, FEATS, linesFor, type Evidence, type Play } from './feats';
import { frontGirls } from './front-girls';
import { canonicalMember, getGroup, groupLabel, memberName, parentGroupOf } from './groups';
import { isLineRight, linePosition, playResolver } from './hist';
import outfits from './outfits.json';
import { finishedRounds } from './songguess-round';
import { getStorage, hasLocalStorage, loadHistory, setStorage } from './storage';
import type { MenuSong } from './types';
import { AS_USUAL, dress, dressPicked, starting, type Looks, type Outfit, type Unit } from './wardrobe';

// The person's album: which pictures they have, what playing has won them,
// and what they picked for everybody to wear.

// Not every outfit has everybody, which the JSON's own type can't say in Outfit's terms.
export const LOOKS = outfits as object as Record<string, Looks>;
export const GROUP_ORDER = ['nijigasaki', 'aqours', 'liella', 'muse'];
const NO_LOOKS: Looks = { sets: [], pictures: {} };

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

// ─── What playing has won ───────────────────────────────────────────
const CLEARED_KEY = 'play-cleared';

function keptCleared(): string[] {
  try {
    const kept: unknown = JSON.parse(getStorage(CLEARED_KEY) ?? '[]');
    return Array.isArray(kept) ? kept as string[] : [];
  } catch { return []; }
}

/** The longest Endless run saved for each group, whatever its clip length and units. */
function endlessBests(): Record<string, number> {
  const out: Record<string, number> = {};
  if (!hasLocalStorage()) return out;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    const group = /^songguess-best-(?:intro|place)-([a-z]+)/.exec(key)?.[1];
    if (group) out[group] = Math.max(out[group] ?? 0, Number(localStorage.getItem(key)) || 0);
  }
  return out;
}

/** Everything the achievements look at, from what's saved. */
export function gatherEvidence(songs: MenuSong[]): Evidence {
  const byId = new Map(songs.map((s) => [s.id, { group: homeGroup(s.group), subunit: s.subunit }]));
  const hist = loadHistory();
  const resolve = playResolver(songs);
  const kept = keptCleared();
  const cleared = clearedSongs(hist, resolve, kept);
  // The history drops its oldest plays once it's full, so what they cleared is kept apart.
  if (cleared.size > kept.length) setStorage(CLEARED_KEY, JSON.stringify([...cleared].sort()));

  const plays: Play[] = [];
  const lines: Record<string, Set<string>> = {};
  const order = localeDateOrder();
  for (const rec of hist) {
    const song = resolve(rec);
    if (!song || song.hidden) continue;
    if (rec.line === undefined && rec.slots.length > 1) {
      plays.push({ song: song.id, group: homeGroup(song.group), date: parseStoredDate(rec.date, order) ?? '', slots: rec.slots, shown: rec.shown });
    }
    rec.slots.forEach(([picks, ans], n) => {
      const at = linePosition(rec, n);
      if (at < 0 || rec.shown?.includes(n) || !isLineRight(picks, ans)) return;
      for (const id of ans) {
        const who = canonicalMember(song.group, id);
        (lines[`${who.group}/${who.id}`] ??= new Set()).add(`${song.id}:${at}`);
      }
    });
  }

  const marks = [...loadMarks()].map((m) => {
    const [what, of] = m.split(':');
    return `${what}:${homeGroup(of)}`;
  });
  const named = (['intro', 'place'] as const).flatMap(finishedRounds).filter((r) => r.result.correct).map((r) => byId.get(r.result.songId)?.group);
  return {
    plays, cleared, songs: byId,
    dailies: Object.fromEntries(GROUP_ORDER.map((group) => [group, loadScopeResults({ kind: 'group', group })
      .filter((d) => !d.result.archive).sort((a, b) => a.date.localeCompare(b.date)).map((d) => d.result.correct)])),
    named: new Set([...named, ...marks.map((m) => /^utadle:(.+)/.exec(m)?.[1])].filter((g): g is string => !!g)),
    endless: endlessBests(),
    marks: new Set(marks),
    lines: Object.fromEntries(Object.entries(lines).map(([who, at]) => [who, at.size])),
  };
}

const outfitOf = (group: string, id: string): Outfit => LOOKS[group].sets.find((o) => o.id === id)!;

/** A girl's pictures that belong to no outfit, in album order. */
const loose = new Map(Object.entries(LOOKS).flatMap(([group, { sets, pictures }]) => {
  const worn = new Set(sets.flatMap((o) => Object.values(o.wear)));
  return Object.entries(pictures).map(([id, pics]) => [`${group}/${id}`, pics.filter((p) => !worn.has(p))] as const);
}));

/** How many of her lines a picture in no outfit takes. */
function linesNeeded(pic: string, group: string, id: number): number {
  const pics = loose.get(`${group}/${id}`)!;
  return linesFor(group, id, pics.indexOf(pic), pics.length);
}

/** What was just won: whole outfits, and pictures in none. */
export interface Won { outfits: { group: string; outfit: Outfit }[]; pics: string[] }

/** Puts everything the achievements have earned in the album, and says what was new. */
export function claimWins(evidence: Evidence): Won {
  loadAlbum();
  const feats = FEATS.filter((f) => f.done(evidence)).map((f) => ({ group: f.group, outfit: outfitOf(f.group, f.outfit) }));
  const earned = [...loose].flatMap(([who, pics]) => {
    const [group, id] = who.split('/');
    return pics.filter((_, i) => (evidence.lines[who] ?? 0) >= linesFor(group, Number(id), i, pics.length));
  });
  const owed = (a: AlbumSave): Won => {
    const had = new Set([...start, ...a.won]);
    return {
      outfits: feats.filter(({ outfit }) => Object.values(outfit.wear).some((p) => !had.has(p))),
      pics: earned.filter((p) => !had.has(p)),
    };
  };
  let got = owed(album);
  if (!got.outfits.length && !got.pics.length) return got;
  change((a) => {
    got = owed(a);
    a.won = [...new Set([...a.won, ...got.outfits.flatMap(({ outfit }) => Object.values(outfit.wear)), ...got.pics])];
  });
  return got;
}

const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);

/** What was won, in a line: outfits by name, up to three of them. */
export function wonText({ outfits, pics }: Won): string {
  const names = outfits.map(({ outfit }) => outfit.name);
  const more = names.length > 3 ? names.splice(2).length : 0;
  const girls = [...new Set(pics.map((p) => { const { group, id } = about(p); return singerName(group, id); }))];
  const count = pics.length === 1 ? 'a picture' : `${pics.length} pictures`;
  return listed([...names, ...(more ? [`${more} more outfits`] : []), ...(pics.length ? [girls.length < 4 ? `${count} of ${listed(girls)}` : count] : [])]);
}

/** `left`: lines still to go. */
export interface HowTo { text: string; link: string; label: string; left?: number }

/** How to win a picture that's still missing. */
export function howToWin(pic: string, evidence: Evidence): HowTo | undefined {
  const { group, id, outfit } = about(pic);
  if (outfit) {
    const feat = FEATS.find((f) => f.group === group && f.outfit === outfit.id);
    return feat && { text: feat.how, link: feat.link, label: feat.label };
  }
  const [need, have] = [linesNeeded(pic, group, id), evidence.lines[`${group}/${id}`] ?? 0];
  return { left: need - have, text: `Get ${need} of ${singerName(group, id)}’s lines right.${have ? ` You have ${have}.` : ''}`, link: 'play.html', label: 'Open Play' };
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

/** One thing a song can be dressed in. No `id` leaves it to what was picked in the album. */
export interface SongChoice { id?: string; name: string; pic?: string; on: boolean }

/** What a song's singers can wear: as picked in the album, the song's usual, or an outfit they have that fits them all. */
export function songChoices(song: { id: string; group: string; singers: number[] }): SongChoice[] {
  const looks = looksOf(song.group);
  const group = homeGroup(song.group);
  const singers = song.singers.filter((id) => looks.pictures[id]);
  if (!singers.length) return [];
  const { songs, ...rest } = album.wear;
  const lead = (pick?: string): string | undefined =>
    dress(looks, { ...song, group }, [singers[0]], { ...rest, songs: pick ? { [`${group}/${song.id}`]: pick } : {} }, unitsOf(group))[0];
  const picked = songs[`${group}/${song.id}`];
  const fits = looks.sets.filter((o) => singers.every((id) => o.wear[id] && has(o.wear[id])));
  return [{ name: 'My Album picks' }, { id: AS_USUAL, name: 'Song’s default' }, ...fits.map(({ id, name }) => ({ id, name }))]
    .map((c: { id?: string; name: string }) => {
      const pic = lead(c.id);
      return { ...c, pic: pic && pictureUrl(group, pic), on: c.id === picked };
    });
}
export const wearSong = (song: { id: string; group: string }, pick?: string): void => set('songs', `${homeGroup(song.group)}/${song.id}`, pick);

/** One thing picked: `who` is a singer, whose songs an outfit is for, or a song. */
export interface Pick { kind: keyof Wear; who: string; name: string; what: string; pic?: string; link?: string }

/** Everything picked in a group: singers, then outfits, then songs. */
export function picksIn(group: string, songName: (id: string) => string | undefined): Pick[] {
  const { sets, pictures } = looksOf(group);
  const at = (who: string): string => who.slice(group.length + 1);
  const mine = (kind: keyof Wear): [string, string][] => Object.entries(album.wear[kind]).filter(([who]) => inGroup(group)(who));
  const outfit = (id: string): Outfit | undefined => sets.find((o) => o.id === id);
  const front = (o?: Outfit, ids?: number[]): string | undefined => o && (ids?.map((id) => o.wear[id]).find(Boolean) ?? Object.values(o.wear)[0]);
  return [
    ...mine('girls').map(([who, pic]): Pick => ({ kind: 'girls', who, name: singerName(group, Number(at(who))), link: `#${who}`,
      what: sets.find((o) => o.wear[at(who)] === pic)?.name ?? '', pic: pictures[at(who)]?.includes(pic) ? pic : undefined })),
    ...mine('outfits').map(([who, id]): Pick => ({ kind: 'outfits', who, name: `${at(who) || groupLabel(group)} songs`, what: outfit(id)?.name ?? '',
      pic: front(outfit(id), unitsOf(group).find((u) => u.name === at(who))?.memberIds) })),
    ...mine('songs').map(([who, id]): Pick => ({ kind: 'songs', who, name: songName(at(who)) ?? at(who), link: `play.html#${at(who)}`,
      what: id === AS_USUAL ? 'Song’s default' : outfit(id)?.name ?? '', pic: front(outfit(id)) })),
  ];
}
export const unpick = ({ kind, who }: Pick): void => set(kind, who);

const inGroup = (group: string) => (who: string): boolean => who === group || who.startsWith(`${group}/`);
export function undress(group: string): void {
  change(({ wear }) => {
    for (const picks of [wear.girls, wear.outfits, wear.songs]) for (const who of Object.keys(picks).filter(inGroup(group))) delete picks[who];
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
