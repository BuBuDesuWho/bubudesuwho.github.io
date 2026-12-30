import { hash, starting, type Looks, type Song } from '../wardrobe';

// Which pictures learning a song wins. The rest are won in the games (rewards.ts).

/** Words of the song known, or the best round of Fill the gap. */
export interface Goal { kind: 'words' | 'round'; need: number }

export const goalsOf = (words: number): Goal[] => [
  { kind: 'words', need: Math.min(10, words) },
  { kind: 'round', need: 8 },
  { kind: 'words', need: Math.max(Math.min(10, words), Math.ceil(words * 0.8)) },
];
export const GOALS = goalsOf(0).length;

export const reached = (g: Goal, known: number, best: number): boolean => (g.kind === 'words' ? g.need > 0 && known >= g.need : best >= g.need);

/** How many pictures one goal wins: more in a group with few songs for its pictures, so its album can still fill. */
const perGoal = (pictures: number, songs: number): number => Math.max(1, Math.min(3, Math.ceil(pictures / (songs * GOALS || 1))));

/** The pictures each goal of each song wins; none once its singers have no more to give. Every song gets its
 *  first before any gets a second. A song's own outfit comes first, then whoever has won least, in album order.
 *  What the games win is left to them, whatever songs there are. */
export function prizes(all: Record<string, Looks>, songs: Song[]): Map<string, string[][]> {
  const out = new Map(songs.map((s) => [s.id, Array.from({ length: GOALS }, () => [] as string[])]));
  for (const [group, looks] of Object.entries(all)) {
    const taken = new Set([...starting(looks), ...Object.values(looks.games).flat()]);
    const left = new Map(Object.entries(looks.pictures).map(([id, pics]) => [Number(id), pics.filter((p) => !taken.has(p))]));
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
    // Someone who sings in few songs can have pictures over. They go to her songs' goals with the fewest, so none is out of reach.
    for (const [id, pics] of left) {
      const goals = mine.filter((s) => s.singers.includes(id)).flatMap((s) => out.get(s.id)!);
      if (goals.length) for (const pic of pics) goals.reduce((a, b) => (b.length < a.length ? b : a)).push(pic);
    }
  }
  return out;
}
