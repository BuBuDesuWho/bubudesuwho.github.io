import type { GuessKind } from './songguess-config';
import { GAME_NAME, KINDS, MAX_ATTEMPTS } from './songguess-config';
import { getStorage, setStorage } from './storage';
import { shiftDate } from './bubudle-daily';

// One round: up to MAX_ATTEMPTS guesses at the song. A guess is a song id from
// the pool; "give up" ends the round as a loss without spending the tries.

export type Mark = 'hit' | 'miss';

export interface RoundState {
  songId: string;
  /** Song ids guessed so far, in order. */
  guesses: string[];
  gaveUp: boolean;
}

export type RoundStatus = 'playing' | 'won' | 'lost';

export function gradeGuess(answerId: string, guessId: string): Mark {
  return guessId === answerId ? 'hit' : 'miss';
}

export function roundStatus(round: RoundState): RoundStatus {
  if (round.guesses.some((g) => g === round.songId)) return 'won';
  return round.gaveUp || round.guesses.length >= MAX_ATTEMPTS ? 'lost' : 'playing';
}

/** The round after another guess; unchanged once it's over or the guess repeats one already made. */
export function withGuess(round: RoundState, guessId: string): RoundState {
  if (roundStatus(round) !== 'playing' || round.guesses.includes(guessId)) return round;
  return { ...round, guesses: [...round.guesses, guessId] };
}

const EMOJI = { hit: '\u{1F7E9}', miss: '\u{1F7E5}', unused: '⬛' }; // 🟩 🟥 ⬛

export interface ShareInfo {
  kind: GuessKind;
  date: string;
  round: RoundState;
  streak?: number;
  url: string;
}

export function buildShareText(info: ShareInfo): string {
  const status = roundStatus(info.round);
  const result = status === 'won' ? `${info.round.guesses.length}/${MAX_ATTEMPTS}` : `X/${MAX_ATTEMPTS}`;
  const marks = info.round.guesses.map((g) => EMOJI[gradeGuess(info.round.songId, g)]);
  while (marks.length < MAX_ATTEMPTS) marks.push(EMOJI.unused);
  const label = KINDS.find((k) => k.kind === info.kind)!.label;
  return [
    `${GAME_NAME} (${label}) ${info.date} · ${result}`,
    '',
    marks.join(''),
    '',
    ...(info.streak ? [`Streak: ${info.streak}`] : []),
    info.url,
  ].join('\n');
}

// ─── Saved rounds ───────────────────────────────────────────────

const key = (kind: GuessKind, date: string) => `songguess-${kind}-${date}`;

export function loadRound(kind: GuessKind, date: string, songId: string): RoundState {
  const fresh: RoundState = { songId, guesses: [], gaveUp: false };
  const raw = getStorage(key(kind, date));
  if (!raw) return fresh;
  try {
    const saved = JSON.parse(raw) as RoundState;
    if (saved.songId !== songId || !Array.isArray(saved.guesses)) return fresh;
    return { songId, guesses: saved.guesses.filter((g) => typeof g === 'string'), gaveUp: saved.gaveUp === true };
  } catch { return fresh; }
}

export function saveRound(kind: GuessKind, date: string, round: RoundState): void {
  setStorage(key(kind, date), JSON.stringify(round));
}

/** Days in a row, ending today or yesterday, that this daily was won. */
export function streak(kind: GuessKind, today: string, load: (date: string) => RoundState | null = (d) => {
  const raw = getStorage(key(kind, d));
  try { return raw ? JSON.parse(raw) as RoundState : null; } catch { return null; }
}): number {
  const won = (d: string) => { const r = load(d); return !!r && roundStatus(r) === 'won'; };
  let day = won(today) ? today : shiftDate(today, -1);
  let n = 0;
  while (won(day)) { n++; day = shiftDate(day, -1); }
  return n;
}
