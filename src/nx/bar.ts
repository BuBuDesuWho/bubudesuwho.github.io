import { ICON, PAGE_ICON } from './icons';
import { GAMES, mountMenus } from './menu';

// The new look's top bar, one per page, with the menus (menu.ts) inside it. A
// page's own controls (group tabs, a back button) go in the middle through
// setBarContent.

const KPOP = import.meta.env.VITE_APP_MODE === 'kpop';
/** Games with room in the bar itself on a wide screen; the menus list every page. */
const IN_BAR = 4;
const page = (href: string) => href.split('?')[0].replace('.html', '');

let middle: HTMLElement | null = null;

export function mountBar(toClassic: () => void): void {
  const here = page(location.pathname.split('/').pop() || 'index');
  const bar = document.createElement('header');
  bar.id = 'nx-bar';
  bar.innerHTML = `
    <a class="nx-mark" href="index.html">${KPOP ? 'Whoranghae' : 'BubuDesuWho'}</a>
    <div class="nx-mid"></div>
    <nav class="nx-links" aria-label="Games">${GAMES.slice(0, IN_BAR).map(([key, label, href]) =>
      `<a href="${href}"${page(href) === here ? ' aria-current="page"' : ''}>${PAGE_ICON[key]}${label}</a>`).join('')}</nav>
    ${GAMES.filter(([key]) => key === 'bubudle' || key === 'utadle').map(([key, , href]) =>
      `<a class="nx-round nxm-quick" data-key="${key}" href="${href}"></a>`).join('')}
    <button type="button" class="nx-round nx-theme" aria-label="Light or dark">${ICON.moon}${ICON.sun}</button>
    <button type="button" class="nx-pill nxm-open" aria-label="Menu"><span class="nxm-face" hidden><img alt=""></span>${ICON.menu}</button>
    <nav id="nx-side" popover aria-label="All pages"></nav>
    <nav id="nx-cast" popover aria-label="All pages"></nav>`;
  middle = bar.querySelector('.nx-mid');
  // The classic button owns the preference and is on every page.
  bar.querySelector('.nx-theme')!.addEventListener('click', () => document.getElementById('theme-toggle')?.click());
  document.body.prepend(bar);
  mountMenus(bar, toClassic);
}

/** Replace the bar's middle section with a page's own controls (none clears it). */
export function setBarContent(...nodes: Node[]): void {
  middle?.replaceChildren(...nodes);
}
