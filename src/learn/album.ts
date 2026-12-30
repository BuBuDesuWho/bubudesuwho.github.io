import { about, addFresh, has, homeGroup, loadAlbum, LOOKS, looksOf, pictureUrl, singerName, takeFresh, unitsOf, wearing, type HowTo } from '../album';
import { loadIndex } from '../config';
import { EASE, reducedMotion } from '../motion';
import { dress, type Song } from '../wardrobe';
import { h } from './dom';
import { goalsOf, prizes, reached, type Goal } from './prizes';
import { json, loadSaved, progress, store, studyData, titleOf } from './store';

// What learning wins for the album (album.ts), and who stands on a song's lines.

/** What wins a picture. */
interface Prize { song: string; goal: Goal; pics: string[]; done: boolean }

let prizeOf = new Map<string, string[][]>();

const songOf = (id: string): Song | undefined => {
  const s = store.list.find((x) => x.id === id);
  return s && { ...s, group: homeGroup(s.group) };
};

export function loadPrizes(): void {
  loadAlbum();
  prizeOf = prizes(LOOKS, store.list.map((s) => songOf(s.id)!));
}

function prizesOf(song: string): Prize[] {
  const { known, of } = progress(song);
  const goals = prizeOf.get(song) ?? [];
  return goalsOf(of).map((goal, i) => ({ song, goal, pics: goals[i] ?? [], done: reached(goal, known, store.best[song] ?? 0) })).filter((p) => p.pics.length);
}

/** Adds every picture that what they know has won and they don't have yet. */
export const claim = (): void => addFresh(store.list.flatMap((s) => prizesOf(s.id)).filter((p) => p.done).flatMap((p) => p.pics));

/** The picture of each of a song's singers, as they stand on one of its lines. */
export function dressed(song: string, ids: number[]): (string | undefined)[] {
  const s = songOf(song);
  if (!s) return ids.map(() => undefined);
  return dress(looksOf(s.group), s, ids, wearing(), unitsOf(s.group)).map((pic) => pic && pictureUrl(s.group, pic));
}

const nameOf = (pic: string): string => { const { group, id } = about(pic); return singerName(group, id); };

/** Pictures just won, shown the once. Nothing when there are none. */
export function wonPictures(): HTMLElement | null {
  const pics = takeFresh();
  if (!pics.length) return null;
  const shown = pics.slice(0, 6);
  const tiles = shown.map((pic) => {
    const { group, id } = about(pic);
    const img = h('img', { width: 260, height: 420, alt: '', src: pictureUrl(group, pic) });
    return h('li', {}, h('a', { class: 'lr-pic', href: `album.html#${group}/${id}/${pic}` }, img, h('b', {}, nameOf(pic))));
  });
  if (!reducedMotion()) {
    tiles.forEach((t, i) => t.animate([{ transform: 'perspective(900px) translateY(24px) rotateY(80deg)', opacity: 0 }, { transform: 'perspective(900px)', opacity: 1 }],
      { duration: 480, delay: 150 + i * 90, easing: EASE.out, fill: 'backwards' }));
  }
  return h('section', { class: 'lr-won' }, h('h2', {}, pics.length > 1 ? `You won ${pics.length} pictures` : 'You won a picture'), h('ul', { class: 'lr-pics' }, ...tiles),
    pics.length > shown.length && h('a', { class: 'lr-link', href: `album.html#${about(pics[0]).group}` }, 'See them all in your album'));
}

/** What still wins a picture in this song, nearest first; null once it's all won. */
export function nextPicture(song: string, known: number): string | null {
  const next = prizesOf(song).find((p) => !p.done && p.pics.some((pic) => !has(pic)));
  if (!next) return null;
  const names = [...new Set(next.pics.filter((pic) => !has(pic)).map(nameOf))];
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const more = next.goal.need - known;
  return next.goal.kind === 'round' ? `Get ${next.goal.need} of 10 to win ${names.length > 1 ? 'pictures' : 'a picture'} of ${who}.`
    : `Know ${more} more ${more === 1 ? 'word' : 'words'} from this song to win ${names.length > 1 ? 'pictures' : 'a picture'} of ${who}.`;
}

// ─── On the album page ──────────────────────────────────────────────
/** For someone who learns here: counts what they know, then says how each picture left to learning is won. */
export async function lessons(): Promise<(pic: string) => HowTo | undefined> {
  loadSaved();
  const [menu, list] = await Promise.all([loadIndex(), json<typeof store.list>('songs.json'), studyData()]);
  store.index = new Map(menu.map((s) => [s.id, s]));
  store.list = list;
  loadPrizes();
  claim();
  const songOfPic = new Map([...prizeOf].flatMap(([song, goals]) => goals.flat().map((pic) => [pic, song] as const)));
  return (pic) => {
    const song = songOfPic.get(pic);
    const prize = song && prizesOf(song).find((p) => p.pics.includes(pic));
    if (!prize) return undefined;
    const { goal } = prize;
    const title = titleOf(prize.song);
    return {
      text: goal.kind === 'words' ? `Know ${goal.need} words from ${title}. You know ${progress(prize.song).known}.` : `Get ${goal.need} of 10 in Fill the gap for ${title}.`,
      link: `learn.html#${prize.song}${goal.kind === 'round' ? '/gap' : ''}`, label: 'Open the song',
    };
  };
}
