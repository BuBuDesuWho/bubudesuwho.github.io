import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { castFor, contrast, paint, PEOPLE, SLOTS } from './menu-cast';

const json = (path: string) => JSON.parse(readFileSync(resolve(__dirname, '../..', path), 'utf8'));
const outfits = json('src/outfits.json') as Record<string, { sets: { start?: boolean; wear: Record<string, string> }[] }>;

describe.each(Object.keys(PEOPLE))('the %s cast', (group) => {
  // Yu manages the club and has no pictures.
  const members = (json(`songs/${group}/group.json`) as { members: { id: number; name: string; color: string }[] })
    .members.filter((m) => m.name !== 'Yu');

  it('has every member in her own colour', () => {
    expect(Object.fromEntries(Object.entries(PEOPLE[group]).map(([id, [, colour]]) => [id, colour])))
      .toEqual(Object.fromEntries(members.map((m) => [m.id, m.color])));
  });

  it('only wears outfits everyone starts with', () => {
    const start = outfits[group].sets.filter((s) => s.start);
    for (const [id, [pic]] of Object.entries(PEOPLE[group])) expect(start.map((s) => s.wear[id])).toContain(pic);
  });

  it('puts the favorite first and nobody in it twice', () => {
    for (const { id } of members) {
      const cast = castFor(group, { group, id })!;
      const ids = SLOTS.flatMap((slot) => cast[slot].map((h) => h.id));
      expect(cast.songs[0].id).toBe(id);
      expect(new Set(ids).size).toBe(7);
    }
  });

  it('can be read in light and dark', () => {
    for (const { color } of members) for (const dark of [false, true]) {
      const { back, text } = paint(color, dark);
      expect(contrast(back, text)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('castFor', () => {
  it("leaves another group's favorite, or one who's gone, out of it", () => {
    const usual = castFor('muse', null);
    expect(castFor('muse', { group: 'aqours', id: 5 })).toEqual(usual);
    expect(castFor('muse', { group: 'muse', id: 99 })).toEqual(usual);
  });

  it('has nobody for a group without pictures', () => {
    expect(castFor('twice', null)).toBeNull();
    expect(castFor('wug', null)).toBeNull();
  });
});
