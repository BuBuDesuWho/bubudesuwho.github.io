import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildShareText, gradeGuess, loadRound, roundStatus, saveRound, streak, withGuess, RoundState } from './songguess-round';
import { MAX_ATTEMPTS } from './songguess-config';

const fresh = (): RoundState => ({ songId: 'ans', guesses: [], gaveUp: false });

describe('grading', () => {
  it('marks only the answer as a hit', () => {
    expect(gradeGuess('ans', 'ans')).toBe('hit');
    expect(gradeGuess('ans', 'other')).toBe('miss');
  });

  it('plays until the answer is named, the tries run out, or the player gives up', () => {
    expect(roundStatus(fresh())).toBe('playing');
    expect(roundStatus({ ...fresh(), guesses: ['a', 'b', 'c'] })).toBe('playing');
    expect(roundStatus({ ...fresh(), guesses: ['a', 'ans'] })).toBe('won');
    expect(roundStatus({ ...fresh(), guesses: ['a', 'b', 'c', 'd'] })).toBe('lost');
    expect(roundStatus({ ...fresh(), gaveUp: true })).toBe('lost');
  });

  it('wins on the last try', () => {
    expect(roundStatus({ ...fresh(), guesses: ['a', 'b', 'c', 'ans'] })).toBe('won');
  });

  it('allows four tries and no more', () => {
    let r = fresh();
    for (const g of ['a', 'b', 'c', 'd', 'e']) r = withGuess(r, g);
    expect(r.guesses).toEqual(['a', 'b', 'c', 'd']);
    expect(MAX_ATTEMPTS).toBe(4);
  });

  it('ignores a repeated guess and anything after the round is won', () => {
    const r = withGuess(fresh(), 'a');
    expect(withGuess(r, 'a')).toBe(r);
    const won = withGuess(r, 'ans');
    expect(withGuess(won, 'b')).toBe(won);
  });
});

describe('share text', () => {
  const url = 'https://example.test/utadle.html?daily=intro';

  it('shows a win with the unused tries blacked out', () => {
    const text = buildShareText({ kind: 'intro', date: '2026-12-20', round: { ...fresh(), guesses: ['a', 'ans'] }, streak: 3, url });
    expect(text.split('\n')).toEqual(['Utadle (Intro) 2026-12-20 · 2/4', '', '🟥🟩⬛⬛', '', 'Streak: 3', url]);
  });

  it('shows a loss as X and all tries red', () => {
    const text = buildShareText({ kind: 'place', date: '2026-12-20', round: { ...fresh(), guesses: ['a', 'b', 'c', 'd'] }, url });
    expect(text.split('\n')).toEqual(['Utadle (Random place) 2026-12-20 · X/4', '', '🟥🟥🟥🟥', '', url]);
  });

  it('shows giving up with the tries not used', () => {
    const text = buildShareText({ kind: 'intro', date: '2026-12-20', round: { ...fresh(), guesses: ['a'], gaveUp: true }, url });
    expect(text).toContain('X/4');
    expect(text).toContain('🟥⬛⬛⬛');
  });
});

describe('saved rounds and streak', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('restores a round only for the same song', () => {
    saveRound('intro', '2026-12-20', { songId: 'ans', guesses: ['a'], gaveUp: false });
    expect(loadRound('intro', '2026-12-20', 'ans').guesses).toEqual(['a']);
    expect(loadRound('intro', '2026-12-20', 'different').guesses).toEqual([]);
    expect(loadRound('place', '2026-12-20', 'ans').guesses).toEqual([]);
  });

  it('survives junk in storage', () => {
    localStorage.setItem('songguess-intro-2026-12-20', '{nope');
    expect(loadRound('intro', '2026-12-20', 'ans')).toEqual(fresh());
  });

  it('counts consecutive won days ending today or yesterday', () => {
    const rounds: Record<string, RoundState> = {
      '2026-12-18': { songId: 'x', guesses: ['x'], gaveUp: false },
      '2026-12-19': { songId: 'x', guesses: ['x'], gaveUp: false },
      '2026-12-20': { songId: 'x', guesses: [], gaveUp: false },
    };
    const load = (d: string) => rounds[d] ?? null;
    expect(streak('intro', '2026-12-20', load)).toBe(2);
    rounds['2026-12-20'] = { songId: 'x', guesses: ['a', 'x'], gaveUp: false };
    expect(streak('intro', '2026-12-20', load)).toBe(3);
    expect(streak('intro', '2026-12-22', load)).toBe(0);
  });
});
