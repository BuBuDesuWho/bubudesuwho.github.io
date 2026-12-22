import { describe, expect, it } from 'vitest';
import { singerWarnings } from './song-validate';
import type { Group, SongConfig } from './types';

const roster = {
  members: [
    { id: 1, name: 'Ayumu' }, { id: 2, name: 'Kasumi' }, { id: 6, name: 'Kanata' }, { id: 8, name: 'Emma' }, { id: 9, name: 'Rina' },
  ],
  subunits: [{ name: 'QU4RTZ', memberIds: [2, 6, 8, 9] }, { name: 'A·ZU·NA', memberIds: [1, 2] }],
} as unknown as Group;

const song = (subunit: string | undefined, ...ans: number[][]) =>
  ({ name: 's', id: 's', group: 'nijigasaki', ogg: 's.ogg', subunit, lines: ans.map((a, i) => ({ lyric: 'x', range: [i, i + 1], ans: a })) }) as unknown as SongConfig;

describe('singerWarnings', () => {
  it('names a unit member who is on no line', () => {
    expect(singerWarnings(song('qu4rtz', [2], [6], [9], []), roster)).toEqual([
      'Emma of QU4RTZ never named on a line (1 line says everyone sings)',
    ]);
  });

  it('names a unit member who only sings with others while lines are left to everyone', () => {
    expect(singerWarnings(song('qu4rtz', [2], [6], [9], [6, 8], [], []), roster)).toEqual([
      'Emma of QU4RTZ has no solo line while the others do (2 lines say everyone sings)',
    ]);
    expect(singerWarnings(song('qu4rtz', [2], [6], [9], [6, 8]), roster)).toEqual([]);
  });

  it('matches unit names with dots in them', () => {
    expect(singerWarnings(song('a-zu-na', [1]), roster)).toHaveLength(1);
  });

  it('names a missing member of a whole-group song only when a line could hide them', () => {
    expect(singerWarnings(song(undefined, [1], [2], [6], [9], []), roster)[0]).toMatch(/^Emma never named/);
    expect(singerWarnings(song(undefined, [1], [2], [6], [9]), roster)).toEqual([]);
    expect(singerWarnings(song(undefined, [1], [2], []), roster)).toEqual([]);
  });

  it('says when a song has nothing to guess', () => {
    expect(singerWarnings(song('qu4rtz', [], []), roster)[0]).toMatch(/nothing to guess/);
    expect(singerWarnings(song('qu4rtz'), roster)).toEqual([]);
  });

  it('is quiet when everyone in the unit has a line', () => {
    expect(singerWarnings(song('qu4rtz', [2], [6], [8], [9], []), roster)).toEqual([]);
  });
});
