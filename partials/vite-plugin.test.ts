import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extraPage, keepGroupButtons, MENU_BOOT } from './vite-plugin';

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

describe('MENU_BOOT', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  function page(width: number, saved: Record<string, string>) {
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { documentElement: { dataset, classList: { contains: () => true } } });
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null, setItem: () => {} });
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: width >= Number(/min-width: (\d+)px/.exec(q)![1]), addEventListener: () => {},
    }));
    vi.stubGlobal('window', { dispatchEvent: () => {} });
    return dataset;
  }

  it.each([
    [1440, {}, 'side', 'open'],
    [390, {}, 'cast', 'open'],
    [390, { 'nx-menu': 'side' }, 'side', 'open'],
    [1440, { 'nx-menu': 'cast' }, 'cast', 'open'],
    [1440, { 'nx-sidebar': 'false' }, 'side', 'shut'],
    [1440, { 'nx-menu': 'junk', 'nx-sidebar': 'junk' }, 'side', undefined],
  ])('lays out %i px with %o as the page will', async (width, saved, menu, rail) => {
    const dataset = page(width, saved);
    new Function(MENU_BOOT)();
    const boot = { ...dataset };
    expect(boot.menu).toBe(menu);
    if (rail) expect(boot.rail).toBe(rail);
    const { onMenuWidth } = await import('../src/nx/menu-mode');
    onMenuWidth(() => {});
    expect(dataset).toEqual(boot);
  });

  it('puts the sidebar beside the page at the width the stylesheet does', async () => {
    page(1440, {});
    const { DOCK_QUERY } = await import('../src/nx/menu-mode');
    expect(readFileSync(resolve(__dirname, '../src/nx/menu.css'), 'utf8')).toContain(`@media ${DOCK_QUERY} {`);
  });
});
