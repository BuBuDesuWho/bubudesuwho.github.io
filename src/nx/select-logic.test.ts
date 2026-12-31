import { describe, expect, it } from 'vitest';
import type { SlotBase } from '../types';
import type { MenuItem } from '../ui-menu';
import {
  diffLevels, dragKind, effectiveDiff, emptyList, levelNote, nextSort, previewStart, roll, rowStep, tickFor,
} from './select-logic';

const item = (name: string, released?: string, section = ''): MenuItem =>
  ({ song: { id: name, name, group: 'g', released }, section, foreign: false });
const song = (...lines: [start: number, diff?: number][]) => ({
  slotsBase: lines.map(([s, diff], id): SlotBase => ({ id, mapping: { id, range: [s, s + 2], ans: [1], diff } })),
});

describe('tickFor', () => {
  it('marks years, letters, or the section when grouped', () => {
    expect(tickFor(item('Snow', '2016-03'), 'date', false)).toBe('2016');
    expect(tickFor(item('Snow'), 'date', false)).toBe('Undated');
    expect(tickFor(item('snow'), 'alpha', false)).toBe('S');
    expect(tickFor(item('1star'), 'alpha', false)).toBe('#');
    expect(tickFor(item('Snow', '2016', 'CYaRon!'), 'date', false)).toBe('CYaRon!');
  });
  it('has nothing to mark in search results or index order', () => {
    expect(tickFor(item('Snow', '2016'), 'date', true)).toBe('');
    expect(tickFor(item('Snow', '2016'), 'index', false)).toBe('');
  });
});

describe('difficulty', () => {
  it('counts lines up to each level and skips levels that add none', () => {
    expect(diffLevels(song([0], [5, 3], [9]))).toEqual([
      { diff: 1, lines: 2, available: true },
      { diff: 2, lines: 2, available: false },
      { diff: 3, lines: 3, available: true },
    ]);
  });
  it('says none for a level with no lines and same for one that adds nothing', () => {
    expect(diffLevels(song([0, 2])).map(levelNote)).toEqual(['none', '1 line', 'same']);
    expect(diffLevels(song([0], [5], [9, 3])).map(levelNote)).toEqual(['2 lines', 'same', '3 lines']);
    expect(diffLevels(song()).map(levelNote)).toEqual(['none', 'none', 'none']);
  });
  it('lands a saved level on the nearest one at or below it, else the lowest', () => {
    expect(effectiveDiff(diffLevels(song([0], [5, 3])), 2)).toBe(1);
    expect(effectiveDiff(diffLevels(song([0, 2])), 1)).toBe(2);
    expect(effectiveDiff(diffLevels(song()), 3)).toBe(1);
  });
});

describe('emptyList', () => {
  it('offers the matches a filter is hiding', () => {
    expect(emptyList('favorites', 'snow', 3, 'None yet')).toEqual(
      { text: 'No favorites match “snow”', button: 'Show the 3 songs that do', keepSearch: true });
    expect(emptyList('mastered', 'snow', 1, 'None yet').button).toBe('Show the 1 song that does');
  });
  it('drops the search when nothing anywhere matches', () => {
    expect(emptyList('favorites', 'zzz', 0, 'None yet')).toEqual(
      { text: 'No songs match “zzz”', button: 'Show all songs', keepSearch: false });
  });
  it('offers the other groups when only they match', () => {
    expect(emptyList('favorites', 'snow', 0, 'None yet', 2)).toEqual(
      { text: 'No songs match “snow” in this group', button: 'Show 2 from other groups', keepSearch: true, elsewhere: true });
    expect(emptyList('favorites', 'snow', 3, 'None yet', 2).elsewhere).toBeUndefined();
  });
  it('uses the filter’s own words when nothing is typed', () => {
    expect(emptyList('favorites', '', 0, 'None yet').text).toBe('None yet');
    expect(emptyList('all', '', 0, '').text).toBe('No songs here');
  });
});

describe('dragKind', () => {
  it('is a tap until it moves over 6 px in any direction', () => {
    expect(dragKind(0, 6, 'x')).toBe('tap');
    expect(dragKind(5, -5, 'x')).not.toBe('tap');
  });
  it('rolls along the axis and ignores a swipe across it', () => {
    expect(dragKind(40, 12, 'x')).toBe('roll');
    expect(dragKind(12, -40, 'x')).toBe('across');
    expect(dragKind(12, -40, 'y')).toBe('roll');
  });
});

describe('rowStep', () => {
  // Three rows: four covers, a lone one under a heading, then two.
  const at = (col: number, top: number) => ({ left: col * 100, top, width: 90, height: 90 });
  const boxes = [at(0, 0), at(1, 0), at(2, 0), at(3, 0), at(0, 130), at(0, 230), at(1, 230)];
  it('moves to the nearest cover in the next row', () => {
    expect(rowStep(boxes, 2, 1)).toBe(4);
    expect(rowStep(boxes, 4, 1)).toBe(5);
    expect(rowStep(boxes, 6, -1)).toBe(4);
    expect(rowStep(boxes, 4, -1)).toBe(0);
  });
  it('stays put past the first and last row', () => {
    expect(rowStep(boxes, 1, -1)).toBe(1);
    expect(rowStep(boxes, 6, 1)).toBe(6);
  });
});

it('previews from a third of the way in', () => {
  expect(previewStart(song([10], [20], [30]))).toBeCloseTo(19.6);
  expect(previewStart(song([0.1]))).toBe(0);
  expect(previewStart(song())).toBe(30);
});

it('cycles the sort order', () => {
  expect([nextSort('index'), nextSort('date'), nextSort('alpha')]).toEqual(['date', 'alpha', 'index']);
});

describe('roll', () => {
  const run = (hz: number, secs: number) => {
    let r = { pos: 0, vel: 0 };
    for (let i = 0; i < secs * hz; i++) r = roll(r, 1, 1 / hz);
    return r;
  };
  it('settles exactly on the target', () => expect(run(60, 1)).toEqual({ pos: 1, vel: 0 }));
  it('moves the same at 60 and 120 Hz', () => expect(run(60, 0.1).pos).toBeCloseTo(run(120, 0.1).pos, 2));
});
