import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DAYS, daysUntil, roof, SHOW, songOn } from './dome-days';
import { dayAfter } from './logic';

const index = JSON.parse(readFileSync(new URL('../../songs/index.anime.json', import.meta.url), 'utf8')) as { id: string }[] | { songs: { id: string }[] };
const ids = new Set((Array.isArray(index) ? index : index.songs).map((s) => s.id));

describe('Road to Tokyo Dome', () => {
  it('has a different song for every day up to the show', () => {
    expect(new Set(DAYS.map((d) => d.id)).size).toBe(DAYS.length);
    expect(dayAfter(DAYS[DAYS.length - 1].date, 1)).toBe(SHOW);
  });
  it('has only songs the site has', () => {
    expect(DAYS.filter((d) => !ids.has(d.id))).toEqual([]);
  });
  it('can be learned from day one: the first three weeks are all on the Learn page', () => {
    expect(DAYS.slice(0, 21).filter((d) => !existsSync(new URL(`../../learn-data/${d.id}.json`, import.meta.url)))).toEqual([]);
  });
  it('picks the day\'s song, and stays in range outside the road', () => {
    expect(songOn('2027-01-01').id).toBe('snow-halation');
    expect(songOn('2027-02-13').id).toBe('thank-you-friends');
    expect(songOn('2026-12-01').id).toBe('snow-halation');
    expect(songOn('2027-03-01').id).toBe('thank-you-friends');
  });
  it('counts the days', () => {
    expect(daysUntil('2027-01-01')).toBe(44);
    expect(daysUntil('2027-02-14')).toBe(0);
    expect(daysUntil('2027-02-15')).toBe(-1);
  });
  it('has one roof panel per song', () => {
    expect(roof()).toHaveLength(DAYS.length);
  });
});
