// The guess-the-song game's name and rules. The name reaches the page and the
// share text only through GAME_NAME; the page's file is GAME_PAGE.

export const GAME_NAME = 'Utadle';
export const GAME_PAGE = 'utadle.html';

/** Same four tries as Bubudle, and no hints. */
export { MAX_ATTEMPTS } from './bubudle-share';

/** Seconds of song a clip plays: the dailies', and Endless's unless a shorter one is picked. */
export const CLIP_SECONDS = 10;

/** Endless's clip lengths, like Bubudle's clip difficulty. */
export type ClipLength = 10 | 5 | 2;
export const CLIP_LENGTHS: { seconds: ClipLength; label: string; blurb: string }[] = [
  { seconds: 10, label: '10 s', blurb: 'Normal: ten seconds.' },
  { seconds: 5, label: '5 s', blurb: 'Hard: five seconds.' },
  { seconds: 2, label: '2 s', blurb: 'Insane: two seconds.' },
];

export function parseLength(raw: unknown): ClipLength {
  return raw === 5 || raw === 2 ? raw : 10;
}

export type GuessKind = 'intro' | 'place';

export const KINDS: { kind: GuessKind; label: string; blurb: string }[] = [
  { kind: 'intro', label: 'Intro', blurb: 'The first seconds of the song.' },
  { kind: 'place', label: 'Random place', blurb: 'A clip from somewhere inside the song.' },
];

export function parseKind(raw: string | null): GuessKind {
  return raw === 'place' ? 'place' : 'intro';
}

/** The page's tabs: the two dailies, and the endless run. */
export type Tab = GuessKind | 'endless';

export const TABS: { tab: Tab; label: string; sub: string }[] = [
  { tab: 'intro', label: 'Intro', sub: 'Daily' },
  { tab: 'place', label: 'Random place', sub: 'Daily' },
  { tab: 'endless', label: 'Endless', sub: 'No limit' },
];

export function parseTab(raw: string | null): Tab {
  return raw === 'endless' ? 'endless' : parseKind(raw);
}
