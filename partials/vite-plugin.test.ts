import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extraPage, keepGroupButtons } from './vite-plugin';

const nav = readFileSync(resolve(__dirname, 'sidebar-nav.html'), 'utf8');
const groups = (mode: string): string[] =>
  JSON.parse(readFileSync(resolve(__dirname, `../songs/groups.${mode}.json`), 'utf8')).groups;
const icons = (html: string) => [...html.matchAll(/css\/images\/([a-z0-9-]+)\.(?:png|svg)/g)].map((m) => m[1]);

describe('keepGroupButtons', () => {
  it.each([
    ['anime', ['muse', 'aqours', 'wug', 'nijigasaki', 'liella']],
    ['kpop', ['seventeen', 'twice', 'stray-kids', 'bts']],
    ['extra', ['yuruyuri']],
  ])('leaves only the %s group icons', (mode, expected) => {
    expect(icons(keepGroupButtons(nav, groups(mode)))).toEqual(expected);
  });

  it('keeps the rest of the sidebar, including the All button', () => {
    const out = keepGroupButtons(nav, []);
    expect(icons(out)).toEqual([]);
    for (const id of ['bubudle-all-group-button', 'menu-search', 'group-toggle', 'menu-discovery']) {
      expect(out).toContain(`id="${id}"`);
    }
  });
});

describe('extraPage', () => {
  const play = readFileSync(resolve(__dirname, '../play.html'), 'utf8');
  const out = extraPage(play);

  it('asks search engines to leave it out and has no link card', () => {
    expect(out).toContain('<meta name="robots" content="noindex">');
    expect(out).not.toMatch(/canonical|og:|twitter:|name="description"/);
  });

  it('is otherwise the play page', () => {
    expect(out.slice(out.indexOf('<body'))).toBe(play.slice(play.indexOf('<body')));
  });
});
