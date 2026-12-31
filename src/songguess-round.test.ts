import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildShareText, dailyStats, finishedRounds, gradeGuess, loadRound, roundStatus, saveRound, withGuess, RoundState } from './songguess-round';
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
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() { return data.size; },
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

  it('keeps the archive flag of a round played after its day', () => {
    saveRound('intro', '2026-12-18', { songId: 'ans', guesses: ['ans'], gaveUp: false, archive: true });
    expect(loadRound('intro', '2026-12-18', 'ans').archive).toBe(true);
    expect(loadRound('intro', '2026-12-18', 'ans').guesses).toEqual(['ans']);
  });

  it('counts consecutive won days ending today or yesterday', () => {
    const won = (date: string, guesses = ['x']) => saveRound('intro', date, { songId: 'x', guesses, gaveUp: false });
    won('2026-12-18');
    won('2026-12-19');
    saveRound('intro', '2026-12-20', { songId: 'x', guesses: [], gaveUp: false });
    expect(dailyStats('intro', '2026-12-20').currentStreak).toBe(2);
    won('2026-12-20', ['a', 'x']);
    expect(dailyStats('intro', '2026-12-20').currentStreak).toBe(3);
    expect(dailyStats('intro', '2026-12-22').currentStreak).toBe(0);
    expect(dailyStats('place', '2026-12-20').played).toBe(0);
  });

  it('reads only finished rounds of the one daily, and keeps archive days out of the streaks only', () => {
    saveRound('intro', '2026-12-19', { songId: 'x', guesses: ['a', 'b', 'x'], gaveUp: false });
    saveRound('intro', '2026-12-20', { songId: 'x', guesses: ['a'], gaveUp: false });
    saveRound('intro', '2026-12-10', { songId: 'x', guesses: ['a'], gaveUp: true, archive: true });
    saveRound('place', '2026-12-20', { songId: 'x', guesses: ['x'], gaveUp: false });
    localStorage.setItem('songguess-intro-junk', '{}');
    localStorage.setItem('songguess-run', '{}');
    expect(finishedRounds('intro').map((r) => r.date).sort()).toEqual(['2026-12-10', '2026-12-19']);
    const stats = dailyStats('intro', '2026-12-20');
    expect(stats).toMatchObject({ played: 2, wins: 1, losses: 1, winPct: 50, archivePlayed: 1, currentStreak: 1, maxStreak: 1 });
    expect(stats.distribution).toEqual([0, 0, 1, 0]);
  });
});
