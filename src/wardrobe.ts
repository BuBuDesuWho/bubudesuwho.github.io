import type { Wear } from './album-save';

// Which outfit everybody is in. The outfits and pictures come from
// twitter/curate_outfits.py.

/** wear: member id to the picture of her in it. casual: not for the stage. apart: everyone dressed differently. */
export interface Outfit {
  id: string; name: string; start?: boolean; casual?: boolean; apart?: boolean; songs?: string[]; wear: Record<string, string>;
}
export interface Looks { sets: Outfit[]; pictures: Record<string, string[]> }
export interface Song { id: string; group: string; singers: number[] }
export interface Unit { name: string; memberIds: number[] }

export const hash = (text: string): number => {
  let n = 0x811c9dc5;
  for (const c of text) n = Math.imul(n ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return n;
};

/** The unit a song belongs to, by who sings it. A solo belongs to none. */
export const unitOf = (units: Unit[], singers: number[]): Unit | undefined =>
  singers.length < 2 ? undefined : units.find((u) => singers.every((s) => u.memberIds.includes(s)));

const covers = (o: Outfit, ids: number[]): boolean => ids.every((id) => o.wear[id]);

/** Picked for a song: whatever it wears when nobody has picked anything. Otherwise an outfit's id. */
export const AS_USUAL = 'usual';

/** A song's outfits, the one it always wears first. The rest are for lines with someone that one has no picture of. */
export function songOutfits(looks: Looks, song: Song): Outfit[] {
  const singers = song.singers.filter((id) => looks.pictures[id]);
  const own = looks.sets.find((o) => o.songs?.includes(song.id));
  const most = looks.sets.filter((o) => !o.casual && !o.apart && singers.filter((id) => o.wear[id]).length >= singers.length * 0.8);
  const at = most.length ? hash(song.id) % most.length : 0;
  const order = [...most.slice(at), ...most.slice(0, at), ...looks.sets.filter((o) => !o.apart)];
  return [...new Set(own ? [own, ...order] : order)];
}

/** The outfits picked for a group's songs, a unit's own before the whole group's. */
const pickedOutfits = (looks: Looks, group: string, wear: Wear, unit?: Unit): Outfit[] =>
  [unit && wear.outfits[`${group}/${unit.name}`], wear.outfits[group]].map((id) => looks.sets.find((o) => o.id === id)).filter((o): o is Outfit => !!o);

/** Only what was picked: the song's outfit where it has one, else her own picture, else the picked outfit if it fits everyone left on the line. */
export function dressPicked(looks: Looks, song: Song, ids: number[], wear: Wear, units: Unit[] = []): (string | undefined)[] {
  const forSong = wear.songs[`${song.group}/${song.id}`];
  if (forSong) {
    const outfit = looks.sets.find((o) => o.id === forSong);
    const fits = outfit && covers(outfit, ids.filter((id) => looks.pictures[id]));
    return ids.map((id) => (fits ? outfit.wear[id] : undefined));
  }
  const own = (id: number): string | undefined => wear.girls[`${song.group}/${id}`];
  const rest = ids.filter((id) => looks.pictures[id] && !own(id));
  const set = pickedOutfits(looks, song.group, wear, unitOf(units, song.singers)).find((o) => covers(o, rest));
  return ids.map((id) => own(id) ?? set?.wear[id]);
}

/** Everybody on a line, dressed. An outfit picked for the song comes first, then her own picked picture, then the
 *  outfit picked for the unit or the group, then the song's own. An outfit missing one of them is passed over for the
 *  whole line, so they still match. */
export function dress(looks: Looks, song: Song, ids: number[], wear: Wear, units: Unit[] = []): (string | undefined)[] {
  const picked = dressPicked(looks, song, ids, wear, units);
  const rest = ids.filter((id, i) => looks.pictures[id] && !picked[i]);
  const set = songOutfits(looks, song).find((o) => covers(o, rest));
  return picked.map((pic, i) => pic ?? set?.wear[ids[i]]);
}

/** The pictures everybody has from the start. */
export const starting = (looks: Looks): Set<string> => new Set(looks.sets.filter((o) => o.start).flatMap((o) => Object.values(o.wear)));
