import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { coloursOf, colourTable, contrast, INK, pageColoursBoot, type PageColours } from './page-colours';

vi.mock('../src/song-theme', () => ({ themeValue: () => undefined, whenThemesReady: () => {} }));
import { GROUP_HEX, groupColours } from '../src/nx/tint';

const json = (file: string) => JSON.parse(readFileSync(resolve(__dirname, '../songs', file), 'utf8'));
const rosters = json('groups.anime.json').groups.map((g: string) => json(`${g}/group.json`)) as { slug: string; members: { id: number; name: string; color: string }[] }[];
const table = colourTable(rosters);

/** Runs a page's script on a made-up page, and says what it painted. */
function open(page: string, saved: Record<string, string> = {}, hash = '') {
  const style = new Map<string, string>();
  const classes = new Set<string>();
  const window: { pageColours?: PageColours } = {};
  const document = { documentElement: { style: { setProperty: (k: string, v: string) => style.set(k, v), removeProperty: (k: string) => style.delete(k) }, classList: { add: (c: string) => classes.add(c) } } };
  const code = pageColoursBoot(page, table).replace(/^<script>|<\/script>$/g, '');
  new Function('window', 'document', 'localStorage', 'location', code)(window, document, { getItem: (k: string) => saved[k] ?? null }, { hash });
  return { style, classes, colours: window.pageColours };
}
const fav = (group: string, id: number) => ({ 'favorite-member': JSON.stringify({ group, id }) });

describe('coloursOf', () => {
  it('reads on every singer’s band and button', () => {
    for (const { members } of rosters) for (const { name, color } of members) {
      const [ac, , band, ink] = coloursOf(color);
      expect(contrast(band, ink ? INK : '#ffffff'), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ac, '#ffffff'), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps a yellow yellow', () => {
    expect(coloursOf('#F6C62A').slice(2)).toEqual(['#f6c62a', 1]);
  });

  it('agrees with the song pages’ colours', () => {
    for (const { members } of rosters) for (const { color } of members) {
      const { ac, ti } = groupColours(color);
      expect(coloursOf(color).slice(0, 2)).toEqual(color === '#1D1D1D' ? ['#3d3d3d', '#e8e8e8'] : [ac, ti]);
    }
    for (const [group, hex] of Object.entries(GROUP_HEX)) expect(table[group][0]).toEqual(coloursOf(hex));
  });
});

describe('the script in the page', () => {
  it('has every singer once, under their own group', () => {
    expect(Object.keys(table.aqours)).toHaveLength(10);
    expect(Object.keys(table['saint-aqours-snow'])).toEqual(['10', '11']);
  });

  it('paints the favorite over the last group', () => {
    const { style, colours } = open('stats.html', { ...fav('aqours', 7), group: 'muse' });
    expect(style.get('--ac')).toBe(table.aqours[7][0]);
    expect(colours!.who()).toEqual({ group: 'aqours', id: 7 });
  });

  it('uses the last group with no favorite, or one it can’t read', () => {
    for (const bad of [{}, { 'favorite-member': '{not' }, fav('gone', 3), fav('muse', 99), fav('toString', 1)]) {
      expect(open('stats.html', { ...bad, group: 'muse' }).style.get('--band')).toBe('#e4007f');
    }
  });

  it('gives an empty Stats page to Dia, with no band on the title', () => {
    for (const saved of [{}, { hist: '[]' }]) {
      const { style, classes } = open('stats.html', saved);
      expect([style.get('--ac'), classes.has('titled')]).toEqual([table.aqours[7][0], false]);
    }
    expect(open('stats.html', fav('muse', 5)).style.get('--ac')).toBe(table.muse[5][0]);
    const played = open('stats.html', { hist: '[["2026-12-01","x",[]]]' });
    expect([played.style.size, played.classes.has('titled')]).toEqual([0, true]);
  });

  it('stays plain with nothing saved, an unknown group, or Themed off', () => {
    for (const saved of [{}, { group: 'all' }, { ...fav('aqours', 7), themed: 'false' }]) expect(open('account.html', saved).style.size).toBe(0);
  });

  it('opens the album in its own group, whoever the favorite is', () => {
    const band = (saved: Record<string, string>, hash = '') => open('album.html', saved, hash).style.get('--band');
    expect(band({ ...fav('aqours', 7), group: 'liella' }, '#muse/3')).toBe(table.muse[0][2]);
    expect(band({ ...fav('aqours', 7), group: 'liella' })).toBe(table.liella[0][2]);
    expect(band({})).toBe(table.nijigasaki[0][2]);
  });

  it('opens Versus in the group it starts on', () => {
    const ac = (saved: Record<string, string>) => open('versus.html', { ...fav('muse', 5), ...saved }).style.get('--ac');
    expect(ac({})).toBe(table.aqours[0][0]);
    expect(ac({ group: 'liella' })).toBe(table.liella[0][0]);
    expect(ac({ group: 'all' })).toBe(table.muse[5][0]);
  });

  it('leaves out pages that bring their own colours, and gives a band only to titled ones', () => {
    for (const page of ['index.html', 'play.html', 'bubudle.html', 'extra.html']) expect(pageColoursBoot(page, table)).toBe('');
    expect(open('guide.html').classes.has('titled')).toBe(true);
    expect(open('utadle.html').classes.has('titled')).toBe(false);
  });
});
