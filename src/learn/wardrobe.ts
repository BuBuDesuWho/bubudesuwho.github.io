// Which outfit everybody is in, and which pictures learning a song wins.
// The outfits and pictures come from twitter/curate_outfits.py.

/** wear: member id to the picture of her in it. casual: not for the stage. apart: everyone dressed differently. */
export interface Outfit {
  id: string; name: string; start?: boolean; casual?: boolean; apart?: boolean; songs?: string[]; wear: Record<string, string>;
}
export interface Looks { sets: Outfit[]; pictures: Record<string, string[]> }
export interface Song { id: string; group: string; singers: number[] }
export interface Unit { name: string; memberIds: number[] }

/** What the person picked: a picture by `group/member`, an outfit by `group` or `group/unit`. */
export interface Wear { girls: Record<string, string>; outfits: Record<string, string> }

const hash = (text: string): number => {
  let n = 0x811c9dc5;
  for (const c of text) n = Math.imul(n ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return n;
};

/** The unit a song belongs to, by who sings it. A solo belongs to none. */
export const unitOf = (units: Unit[], singers: number[]): Unit | undefined =>
  singers.length < 2 ? undefined : units.find((u) => singers.every((s) => u.memberIds.includes(s)));

const covers = (o: Outfit, ids: number[]): boolean => ids.every((id) => o.wear[id]);

/** A song's outfits, the one it always wears first. The rest are for lines with someone that one has no picture of. */
export function songOutfits(looks: Looks, song: Song): Outfit[] {
  const singers = song.singers.filter((id) => looks.pictures[id]);
  const own = looks.sets.find((o) => o.songs?.includes(song.id));
  const most = looks.sets.filter((o) => !o.casual && !o.apart && singers.filter((id) => o.wear[id]).length >= singers.length * 0.8);
  const at = most.length ? hash(song.id) % most.length : 0;
  const order = [...most.slice(at), ...most.slice(0, at), ...looks.sets.filter((o) => !o.apart)];
  return [...new Set(own ? [own, ...order] : order)];
}

/** Everybody on a line, dressed. Her own picked picture comes first, then the outfit picked for the unit or the
 *  group, then the song's. An outfit missing one of them is passed over for the whole line, so they still match. */
export function dress(looks: Looks, song: Song, ids: number[], wear: Wear, units: Unit[] = []): (string | undefined)[] {
  const own = (id: number): string | undefined => wear.girls[`${song.group}/${id}`];
  const rest = ids.filter((id) => looks.pictures[id] && !own(id));
  const unit = unitOf(units, song.singers);
  const picked = [unit && wear.outfits[`${song.group}/${unit.name}`], wear.outfits[song.group]]
    .map((id) => looks.sets.find((o) => o.id === id)).filter((o): o is Outfit => !!o);
  const set = [...picked, ...songOutfits(looks, song)].find((o) => covers(o, rest));
  return ids.map((id) => own(id) ?? set?.wear[id]);
}

// ─── Winning pictures ───────────────────────────────────────────────
/** Words of the song known, or the best round of Fill the gap. */
export interface Goal { kind: 'words' | 'round'; need: number }

export const goalsOf = (words: number): Goal[] => [
  { kind: 'words', need: Math.min(10, words) },
  { kind: 'round', need: 8 },
  { kind: 'words', need: Math.max(Math.min(10, words), Math.ceil(words * 0.8)) },
];
export const GOALS = goalsOf(0).length;

export const reached = (g: Goal, known: number, best: number): boolean => (g.kind === 'words' ? g.need > 0 && known >= g.need : best >= g.need);

export const starting = (looks: Looks): Set<string> => new Set(looks.sets.filter((o) => o.start).flatMap((o) => Object.values(o.wear)));

/** How many pictures one goal wins: more in a group with few songs for its pictures, so its album can still fill. */
const perGoal = (pictures: number, songs: number): number => Math.max(1, Math.min(3, Math.ceil(pictures / (songs * GOALS || 1))));

/** The pictures each goal of each song wins; none once its singers have no more to give. Every song gets its
 *  first before any gets a second. A song's own outfit comes first, then whoever has won least, in album order. */
export function prizes(all: Record<string, Looks>, songs: Song[]): Map<string, string[][]> {
  const out = new Map(songs.map((s) => [s.id, Array.from({ length: GOALS }, () => [] as string[])]));
  for (const [group, looks] of Object.entries(all)) {
    const start = starting(looks);
    const left = new Map(Object.entries(looks.pictures).map(([id, pics]) => [Number(id), pics.filter((p) => !start.has(p))]));
    const won = new Map<number, number>();
    const mine = songs.filter((s) => s.group === group);
    const each = perGoal([...left.values()].flat().length, mine.length);
    for (let turn = 0; turn < GOALS * each; turn++) {
      for (const song of mine) {
        const got = out.get(song.id)!;
        const own = looks.sets.find((o) => o.songs?.includes(song.id))?.wear;
        const best = song.singers.flatMap((id, i) => {
          const pics = left.get(id) ?? [];
          if (!pics.length) return [];
          const hers = own && pics.includes(own[id]);
          const before = got.flat().filter((p) => looks.pictures[id].includes(p)).length;
          return [{ id, pic: hers ? own[id] : pics[0], rank: [before, hers ? 0 : 1, won.get(id) ?? 0, (i + hash(song.id)) % song.singers.length] }];
        }).sort((a, b) => a.rank.map((n, k) => n - b.rank[k]).find((n) => n) ?? 0)[0];
        if (!best) continue;
        got[Math.floor(turn / each)].push(best.pic);
        left.set(best.id, left.get(best.id)!.filter((p) => p !== best.pic));
        won.set(best.id, (won.get(best.id) ?? 0) + 1);
      }
    }
  }
  return out;
}
