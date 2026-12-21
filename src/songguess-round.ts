import type { GuessKind } from './songguess-config';
import { GAME_NAME, KINDS, MAX_ATTEMPTS } from './songguess-config';
import { getStorage, hasLocalStorage, setStorage } from './storage';
import { DatedResult, DailyStats, computeDailyStats } from './bubudle-stats';

// One round: up to MAX_ATTEMPTS guesses at the song. A guess is a song id from
// the pool; "give up" ends the round as a loss without spending the tries.

export type Mark = 'hit' | 'miss';

export interface RoundState {
  songId: string;
  /** Song ids guessed so far, in order. */
  guesses: string[];
  gaveUp: boolean;
  /** Played from the archive after its day had passed; kept out of streaks and win %. */
  archive?: boolean;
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
    return {
      songId,
      guesses: saved.guesses.filter((g) => typeof g === 'string'),
      gaveUp: saved.gaveUp === true,
      ...(saved.archive === true ? { archive: true } : {}),
    };
  } catch { return fresh; }
}

export function saveRound(kind: GuessKind, date: string, round: RoundState): void {
  setStorage(key(kind, date), JSON.stringify(round));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Every finished round of one daily in storage, in the shape Bubudle's stats read. */
export function finishedRounds(kind: GuessKind): DatedResult[] {
  if (!hasLocalStorage()) return [];
  const prefix = `songguess-${kind}-`;
  const out: DatedResult[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    const date = k?.startsWith(prefix) ? k.slice(prefix.length) : '';
    if (!ISO_DATE.test(date)) continue;
    try {
      const r = JSON.parse(localStorage.getItem(k!) ?? '') as RoundState;
      if (!Array.isArray(r.guesses)) continue;
      const status = roundStatus(r);
      if (status === 'playing') continue;
      out.push({ date, result: {
        guesses: r.guesses, correct: status === 'won', songId: r.songId, range: [0, 0],
        wrongCount: r.guesses.filter((g) => g !== r.songId).length, ...(r.archive ? { archive: true } : {}),
      } });
    } catch { /* a corrupt day just doesn't count */ }
  }
  return out;
}

/** Played, win %, streaks and the guess spread for one daily; archive days are left out of all but a count. */
export function dailyStats(kind: GuessKind, today: string, rounds: DatedResult[] = finishedRounds(kind)): DailyStats {
  return computeDailyStats(rounds, today);
}
