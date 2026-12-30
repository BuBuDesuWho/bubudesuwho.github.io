import { contentUrl } from '../config';
import { getStorage, setStorage } from '../storage';
import type { MenuSong } from '../types';
import { parseCards, wordsBySong, type Cards, type LearnSong, type Word } from './logic';

// What the Learn page knows: its built data, and what this browser remembers.

export type Kanji = Record<string, [meaning: string, parts: [string, string][], note: string]>;
export interface SongEntry { id: string; group: string; singers: number[] }
/** recent: the songs opened, newest first. */
interface View { romaji: boolean; english: boolean; rate: number; song: string; line: number; recent: string[] }

export const RATES = [1, 0.75, 0.5];

export const store = {
  index: new Map<string, MenuSong>(),
  list: [] as SongEntry[],
  words: {} as Record<string, Word>,
  kanji: {} as Kanji,
  cards: {} as Cards,
  /** Words answered right the last time they came up. */
  known: new Set<string>(),
  /** Best full round of Fill the gap, by song. */
  best: {} as Record<string, number>,
  view: { romaji: true, english: true, rate: 1, song: '', line: 0, recent: [] } as View,
};

export const json = async <T>(file: string): Promise<T> => {
  const r = await fetch(contentUrl(`learn-data/${file}`));
  if (!r.ok) throw new Error(`${file} (${r.status})`);
  return r.json() as Promise<T>;
};

const songs = new Map<string, Promise<LearnSong>>();
export function getSong(id: string): Promise<LearnSong> {
  const known = songs.get(id);
  if (known) return known;
  const p = json<LearnSong>(`${id}.json`);
  p.catch(() => songs.delete(id));
  songs.set(id, p);
  return p;
}

/** Resolves once the words and kanji are in. The song list doesn't wait for them: they are by far the biggest files. */
let studying: Promise<void> | undefined;
let bySong = new Map<string, string[]>();
export function studyData(): Promise<void> {
  studying ??= Promise.all([json<typeof store.words>('words.json'), json<Kanji>('kanji.json')]).then(([words, kanji]) => {
    store.words = words;
    store.kanji = kanji;
    bySong = wordsBySong(words);
  });
  studying.catch(() => { studying = undefined; });
  return studying;
}

export const titleOf = (id: string): string => store.index.get(id)?.name ?? id;

export const today = (): string => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

let cardsChanged = (): void => {};
export const onCards = (fn: () => void): void => { cardsChanged = fn; };
// Each save starts from what is stored now and changes only its own word or song, so two open tabs keep both's.
/** Keep one word's card as it now is, or its absence. */
export function saveCard(word: string): void {
  const raw = getStorage('learn-cards');
  const all = raw === null ? store.cards : parseCards(raw);
  if (store.cards[word]) all[word] = store.cards[word];
  else delete all[word];
  store.cards = all;
  setStorage('learn-cards', JSON.stringify(all));
  cardsChanged();
}
export const saveView = (): void => { setStorage('learn-view', JSON.stringify(store.view)); };

let progressed = (): void => {};
/** Called whenever a word is learned or a best round is beaten. */
export const onProgress = (fn: () => void): void => { progressed = fn; };

const savedBest = (): Record<string, number> =>
  Object.fromEntries(Object.entries(saved<Record<string, number>>('learn-best', {})).filter(([, n]) => Number.isInteger(n)));

export function beatBest(song: string, right: number): void {
  store.best = { ...store.best, ...savedBest() };
  store.best[song] = Math.max(right, store.best[song] ?? 0);
  setStorage('learn-best', JSON.stringify(store.best));
  progressed();
}

function savedKnown(): Set<string> {
  const known = saved<unknown>('learn-known', []);
  return new Set(Array.isArray(known) ? known : []);
}

export function setKnown(word: string, right: boolean): void {
  if (getStorage('learn-known') !== null) store.known = savedKnown();
  if (right) store.known.add(word);
  else store.known.delete(word);
  setStorage('learn-known', JSON.stringify([...store.known]));
  if (right) progressed();
}

export function progress(id: string): { known: number; of: number } {
  const all = bySong.get(id) ?? [];
  return { known: all.filter((w) => store.known.has(w)).length, of: all.length };
}

/** Songs opened or studied, the latest first. */
export function started(): string[] {
  const all = [store.view.song, ...store.view.recent, ...Object.keys(store.best), ...Object.values(store.cards).map((c) => c.song)];
  return [...new Set(all)].filter((id) => store.list.some((s) => s.id === id));
}

export function openedSong(id: string): void {
  store.view.recent = [id, ...store.view.recent.filter((r) => r !== id)].slice(0, 200);
  saveView();
}

export function saved<T>(key: string, fallback: T): T {
  try { return (JSON.parse(getStorage(key) ?? 'null') as T | null) ?? fallback; } catch { return fallback; }
}

export function loadSaved(): void {
  store.cards = parseCards(getStorage('learn-cards'));
  const v = saved<Partial<View>>('learn-view', {});
  store.view = {
    romaji: v.romaji !== false, english: v.english !== false, rate: RATES.includes(v.rate!) ? v.rate! : 1,
    song: typeof v.song === 'string' ? v.song : '', line: Number.isInteger(v.line) ? v.line! : 0,
    recent: Array.isArray(v.recent) ? v.recent.filter((id) => typeof id === 'string') : [],
  };
  store.known = savedKnown();
  store.best = savedBest();
}
