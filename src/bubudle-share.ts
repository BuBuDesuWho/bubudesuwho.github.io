// Wordle-style guess feedback + share text for Bubudle dailies.
//
// A guess is a set of member ids checked against the line's `ans`. Each
// guessed member gets a mark: hit (sings this line), near (sings in the
// song but not this line), miss (not in the song at all). The same marks
// drive the colored history chips and the emoji share grid, so they can
// never disagree.

import type { DailyScope } from './bubudle-daily';

export type GuessMark = 'hit' | 'near' | 'miss';
export type BubudleMode = 'infinite' | 'daily';

export const MAX_ATTEMPTS = 4;

const MARK_EMOJI: Record<GuessMark, string> = {
  hit: '\u{1F7E9}',   // 🟩
  near: '\u{1F7E8}',  // 🟨
  miss: '⬜',     // ⬜
};

/** "1,3,5" (sorted member-id guess key) → [1, 3, 5] */
export function parseGuessKey(key: string): number[] {
  return key.split(',').map(Number);
}

export function classifyGuess(
  members: number[],
  ans: number[],
  songSingers: number[],
): GuessMark[] {
  return members.map((m) => {
    if (ans.includes(m)) return 'hit';
    if (songSingers.includes(m)) return 'near';
    return 'miss';
  });
}

const MARK_TEXT: Record<GuessMark, string> = {
  hit: 'sings this line',
  near: 'sings in the song but not here',
  miss: 'is not in the song',
};

/** The guess chips' colours in words, for screen readers. */
export function describeMarks(names: string[], marks: GuessMark[]): string {
  return names.map((name, i) => `${name} ${MARK_TEXT[marks[i]]}`).join(', ');
}

export interface ShareInfo {
  /** Scope label, e.g. "Aqours" or "K-pop". */
  label: string;
  /** Daily date as YYYY-MM-DD (EST). */
  date: string;
  /** Guesses in order, each as member ids. */
  guesses: number[][];
  ans: number[];
  songSingers: number[];
  correct: boolean;
  /** Omitted for archive plays, which don't move the streak. */
  streak?: number;
  /** Daily link, e.g. "https://bubudesuwho.vercel.app/bubudle.html?mode=daily&daily=aqours". */
  url: string;
}

export function buildShareText(info: ShareInfo): string {
  const result = info.correct ? `${info.guesses.length}/${MAX_ATTEMPTS}` : `X/${MAX_ATTEMPTS}`;
  const rows = info.guesses.map((g) =>
    classifyGuess(g, info.ans, info.songSingers).map((m) => MARK_EMOJI[m]).join(''));
  return [
    `Bubudle (${info.label}) ${info.date} · ${result}`,
    '',
    ...rows,
    '',
    ...(info.streak === undefined ? [] : [`Streak: ${info.streak}`]),
    info.url,
  ].join('\n');
}

/**
 * The link a share carries. It names the mode and scope explicitly so a friend
 * with no saved state lands on the same daily, and keeps the scheme so chat
 * apps that only autolink full URLs make it clickable.
 */
export function dailyShareUrl(
  origin: string,
  pathname: string,
  scope: DailyScope,
  archiveDate?: string,
): string {
  const params = new URLSearchParams({ mode: 'daily' });
  params.set('daily', scope.kind === 'group' ? scope.group : 'all');
  if (archiveDate) params.set('date', archiveDate);
  return `${origin}${pathname}?${params.toString()}`;
}

/**
 * Which tab a page load opens. An explicit ?mode wins; a ?daily or ?date link
 * means a daily even without it (older shares carried only ?daily=); otherwise
 * the visitor's saved choice.
 */
export function modeFromUrl(search: string, stored: string | null): BubudleMode {
  const params = new URLSearchParams(search);
  const mode = params.get('mode');
  if (mode === 'daily' || mode === 'infinite') return mode;
  if (params.has('daily') || params.has('date')) return 'daily';
  return stored === 'daily' ? 'daily' : 'infinite';
}
