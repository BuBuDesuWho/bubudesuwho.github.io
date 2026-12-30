import { ACCOUNT_LINK } from '../account-link';
import { ICON } from './icons';

// The new look's top bar, one per page. A page's own controls (group tabs, a
// back button) go in the middle through setBarContent.

const KPOP = import.meta.env.VITE_APP_MODE === 'kpop';
const LINKS: [label: string, href: string][] = [
  ['Songs', 'play.html'],
  ['Bubudle', 'bubudle.html?mode=daily'],
  ...(KPOP ? [] : [['Utadle', 'utadle.html'], ['Versus', 'versus.html']] as [string, string][]),
  ...(KPOP ? [] : [['Album', 'album.html'] as [string, string]]),
  ...(ACCOUNT_LINK ? [['Account', ACCOUNT_LINK] as [string, string]] : []),
  ['Stats', 'stats.html'],
  ...(KPOP ? [] : [['Voice guide', 'guide.html'] as [string, string]]),
  ['Changelog', 'changelog.html'],
  ['Submit lyrics', 'submission.html'],
  ['About', 'index.html#about'],
];
/** Links with room in the bar itself on a wide screen; the menu lists all of them. */
const IN_BAR = KPOP ? 2 : 4;

let middle: HTMLElement | null = null;

export function mountBar(toClassic: () => void): void {
  const here = location.pathname.split('/').pop() || 'index.html';
  const link = ([label, href]: [string, string]) =>
    `<a href="${href}"${href.split(/[?#]/)[0] === here && here !== 'index.html' ? ' aria-current="page"' : ''}>${label}</a>`;
  const bar = document.createElement('header');
  bar.id = 'nx-bar';
  bar.innerHTML = `
    <a class="nx-mark" href="index.html">${KPOP ? 'Whoranghae' : 'BubuDesuWho'}</a>
    <div class="nx-mid"></div>
    <nav class="nx-links" aria-label="Pages">${LINKS.slice(0, IN_BAR).map(link).join('')}</nav>
    <button id="nx-to-classic" type="button" class="nx-pill" title="Switch to the classic view">Classic</button>
    <button type="button" class="nx-round nx-theme" aria-label="Light or dark">${ICON.moon}${ICON.sun}</button>
    <button type="button" class="nx-round" popovertarget="nx-menu" aria-label="Menu">${ICON.menu}</button>
    <nav id="nx-menu" popover aria-label="All pages">${LINKS.map(link).join('')}
      <button type="button" class="nx-theme">Light or dark</button></nav>`;
  middle = bar.querySelector('.nx-mid');
  bar.querySelector('#nx-to-classic')!.addEventListener('click', toClassic);
  // The classic button owns the preference and is on every page.
  bar.querySelectorAll('.nx-theme').forEach((b) =>
    b.addEventListener('click', () => document.getElementById('theme-toggle')?.click()));
  bar.querySelector('#nx-menu')!.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) (e.currentTarget as HTMLElement).hidePopover?.();
  });
  document.body.prepend(bar);
}

/** Replace the bar's middle section with a page's own controls (none clears it). */
export function setBarContent(...nodes: Node[]): void {
  middle?.replaceChildren(...nodes);
}
