import { describe, expect, it } from 'vitest';
import { registerGroup } from './groups';
import { aggregateMembers, aggregateWhosingsTotals } from './stats';
import type { WhosingsResults, WhosingsRun } from './storage';

function run(over: Partial<WhosingsRun>): WhosingsRun {
  return { correct: 0, attempted: 0, total: 0, partial: false, diff: 0, date: '2026-01-01T00:00:00.000Z', ...over };
}

describe('aggregateWhosingsTotals', () => {
  it('is zeroed with no results', () => {
    expect(aggregateWhosingsTotals({})).toEqual({ songsPlayed: 0, linesCorrect: 0, linesAttempted: 0 });
  });

  it('sums each song\'s last run only, ignoring best', () => {
    const results: WhosingsResults = {
      songA: { last: run({ correct: 3, attempted: 4 }), best: run({ correct: 5, attempted: 5 }) },
      songB: { last: run({ correct: 1, attempted: 2 }) },
    };
    expect(aggregateWhosingsTotals(results)).toEqual({ songsPlayed: 2, linesCorrect: 4, linesAttempted: 6 });
  });
});

describe('mastery', () => {
  registerGroup({ slug: 'duo', name: 'Duo', members: [{ id: 1, name: 'One', color: '#111' }, { id: 2, name: 'Two', color: '#222' }] } as never);
  const mastered = (...slots: [number[], number[]][]) => {
    const entry = { date: '2026-12-31', songName: 'S', songId: 's', slots };
    const play = { entry, song: { id: 's', name: 'S', group: 'duo' } as never, group: 'duo', attempted: 0, correctAttempted: 0, totalSlots: 0, allCorrect: false };
    const all = aggregateMembers([play], { slotCountByGroup: {}, byMember: { duo: { 1: 2, 2: 2 } } } as never);
    return Object.fromEntries(all.map((m) => [m.id, m.correctAttempted]));
  };
  it('goes to the singers of a line that is right', () => { expect(mastered([[1], [1]], [[1, 2], [1, 2]])).toEqual({ 1: 2, 2: 1 }); });
  it('picking everyone on every line gets nothing', () => { expect(mastered([[1, 2], [1]], [[1, 2], [2]])).toEqual({ 1: 0, 2: 0 }); });
  it('nor does naming half a duet', () => { expect(mastered([[1], [1, 2]])).toEqual({ 1: 0, 2: 0 }); });
});
