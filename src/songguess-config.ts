// The guess-the-song game's name and rules. The name reaches the page and the
// share text only through GAME_NAME; the page's file is GAME_PAGE.

export const GAME_NAME = 'Utadle';
export const GAME_PAGE = 'utadle.html';

/** Same four tries as Bubudle, and no hints. */
export { MAX_ATTEMPTS } from './bubudle-share';

/** Seconds of song a clip plays. */
export const CLIP_SECONDS = 10;

export type GuessKind = 'intro' | 'place';

export const KINDS: { kind: GuessKind; label: string; blurb: string }[] = [
  { kind: 'intro', label: 'Intro', blurb: 'The first seconds of the song.' },
  { kind: 'place', label: 'Random place', blurb: 'A clip from somewhere inside the song.' },
];

export function parseKind(raw: string | null): GuessKind {
  return raw === 'place' ? 'place' : 'intro';
}
