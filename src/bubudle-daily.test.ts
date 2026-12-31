import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARCHIVE_START, clampDailyDate, dailyNeighbors, shiftDate, formatDailyDate, loadOpenGuesses, saveOpenGuesses, resultFitsLine, rolloverFor, type DailyResult, type DailyScope } from './bubudle-daily';

const TODAY = '2026-08-25';

describe('clampDailyDate', () => {
  it('accepts a date inside the archive window', () => {
    expect(clampDailyDate('2026-08-24', TODAY)).toBe('2026-08-24');
  });

  it('accepts today itself', () => {
    expect(clampDailyDate(TODAY, TODAY)).toBe(TODAY);
  });

  it('accepts the first archived daily', () => {
    expect(clampDailyDate(ARCHIVE_START, TODAY)).toBe(ARCHIVE_START);
  });

  it('falls back to today for a missing param', () => {
    expect(clampDailyDate(null, TODAY)).toBe(TODAY);
  });

  it('falls back to today for a future date', () => {
    expect(clampDailyDate('2026-08-26', TODAY)).toBe(TODAY);
  });

  it('falls back to today for a date before Daily shipped', () => {
    expect(clampDailyDate('2026-04-24', TODAY)).toBe(TODAY);
  });

  it.each(['nonsense', '2026-8-24', '08-24-2026', '2026-08-24T00:00:00', ''])(
    'falls back to today for malformed input %j',
    (raw) => {
      expect(clampDailyDate(raw, TODAY)).toBe(TODAY);
    },
  );

  it('falls back to today for a shape-valid but impossible date', () => {
    expect(clampDailyDate('2026-02-31', TODAY)).toBe(TODAY);
  });
});

describe('shiftDate', () => {
  it('steps back a day', () => {
    expect(shiftDate('2026-08-25', -1)).toBe('2026-08-24');
  });

  it('steps forward a day', () => {
    expect(shiftDate('2026-08-24', 1)).toBe('2026-08-25');
  });

  it('crosses a month boundary', () => {
    expect(shiftDate('2026-08-01', -1)).toBe('2026-07-31');
  });

  it('crosses a year boundary', () => {
    expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('handles a leap day', () => {
    expect(shiftDate('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('formatDailyDate', () => {
  // Parsed as UTC midnight and formatted in UTC, so it never slips a day for
  // visitors west of Greenwich.
  it('renders the calendar day it was given', () => {
    expect(formatDailyDate('2026-08-24')).toBe('Mon, Aug 24, 2026');
  });
});

describe('dailyNeighbors', () => {
  const aqours: DailyScope = { kind: 'group', group: 'aqours' };
  const muse: DailyScope = { kind: 'group', group: 'muse' };
  const all: DailyScope = { kind: 'mode', mode: 'anime' };
  const scopes = [muse, aqours, all];
  const label = (r: { scope: DailyScope; date: string }) =>
    `${r.scope.kind === 'group' ? r.scope.group : 'all'}@${r.date}`;

  it('orders the same day in other scopes, then this scope either side, then the rest', () => {
    const out = dailyNeighbors({ scope: aqours, date: '2026-08-20' }, scopes, TODAY).map(label);
    expect(out).toEqual([
      'muse@2026-08-20', 'all@2026-08-20',
      'aqours@2026-08-19', 'aqours@2026-08-21',
      'muse@2026-08-19', 'muse@2026-08-21', 'all@2026-08-19', 'all@2026-08-21',
    ]);
  });

  it('never reaches past today', () => {
    const out = dailyNeighbors({ scope: all, date: TODAY }, scopes, TODAY).map(label);
    expect(out).toEqual(['muse@2026-08-25', 'aqours@2026-08-25', 'all@2026-08-24', 'muse@2026-08-24', 'aqours@2026-08-24']);
  });

  it('never reaches before the archive starts', () => {
    const out = dailyNeighbors({ scope: muse, date: ARCHIVE_START }, [muse], TODAY).map(label);
    expect(out).toEqual(['muse@2026-04-26']);
  });
});

describe('rolloverFor', () => {
  const board = { shown: '2026-08-24', today: TODAY, pinned: false, guessed: false };

  it('does nothing before midnight', () => {
    expect(rolloverFor({ ...board, shown: TODAY })).toBe('none');
    expect(rolloverFor({ ...board, shown: TODAY, guessed: true })).toBe('none');
  });

  it('rolls an unanswered board into the new day', () => {
    expect(rolloverFor(board)).toBe('roll');
  });

  it('rolls however long the tab was asleep', () => {
    expect(rolloverFor({ ...board, shown: '2026-08-01' })).toBe('roll');
  });

  it("holds a board the player has guessed on, so they finish it as yesterday's", () => {
    expect(rolloverFor({ ...board, guessed: true })).toBe('hold');
  });

  it('leaves a pinned archive day alone, guessed or not', () => {
    expect(rolloverFor({ ...board, pinned: true })).toBe('none');
    expect(rolloverFor({ ...board, pinned: true, guessed: true })).toBe('none');
  });
});

describe('resultFitsLine', () => {
  const result: DailyResult = { guesses: ['1'], correct: true, songId: 'aozora', range: [1, 2], wrongCount: 0 };

  it('accepts a result for the song on the board', () => {
    expect(resultFitsLine(result, 'aozora', false)).toBe(true);
  });

  it("rejects today's result when it belongs to another song", () => {
    expect(resultFitsLine(result, 'kimikoko', false)).toBe(false);
  });

  it('rejects a mismatched archive play, but keeps a past day that counts toward streaks', () => {
    expect(resultFitsLine({ ...result, archive: true }, 'kimikoko', true)).toBe(false);
    expect(resultFitsLine(result, 'kimikoko', true)).toBe(true);
  });
});

describe('a daily left part way', () => {
  const aqours: DailyScope = { kind: 'group', group: 'aqours' };
  const muse: DailyScope = { kind: 'group', group: 'muse' };
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps guesses per group and day, for the same song only', () => {
    saveOpenGuesses(aqours, TODAY, 'a', ['1', '2,3']);
    saveOpenGuesses(muse, TODAY, 'm', ['4']);
    expect(loadOpenGuesses(aqours, TODAY, 'a')).toEqual(['1', '2,3']);
    expect(loadOpenGuesses(muse, TODAY, 'm')).toEqual(['4']);
    expect(loadOpenGuesses(aqours, TODAY, 'other')).toEqual([]);
    expect(loadOpenGuesses(aqours, '2026-08-24', 'a')).toEqual([]);
  });

  it('forgets one that is finished, and survives damaged storage', () => {
    saveOpenGuesses(aqours, TODAY, 'a', ['1']);
    saveOpenGuesses(aqours, TODAY, 'a', []);
    expect(loadOpenGuesses(aqours, TODAY, 'a')).toEqual([]);
    localStorage.setItem('bubudle-open', '[broken');
    expect(loadOpenGuesses(aqours, TODAY, 'a')).toEqual([]);
  });
});
