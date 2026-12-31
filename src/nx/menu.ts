import './menu.css';
import { ACCOUNT_LINK } from '../account-link';
import { ALBUM_KEY, parseAlbum } from '../album-save';
import { favoriteIn, getFavorite } from '../favorite';
import { faceClass } from '../front-girls';
import { getStorage, onSaved, setOnLeaving, setStorage } from '../storage';
import { setCoverSrc } from '../thumbs';
import { PAGE_ICON } from './icons';
import { castFor, contrast, paint, type Host, type Slot } from './menu-cast';
import { canDock, isDocked, menuKind, onMenuWidth, pickMenu, setSidebar, type MenuKind } from './menu-mode';
import { MENU_KEYS, menuStatus, type Status, type StatusOf } from './menu-status';
import { GROUP_HEX } from './tint';

// The new look's two menus. The sidebar slides over the page, or stands beside
// it where there's room; the cast is a panel of the games, each hosted by one of
// the group's members. Either works at any width, and each has a button for the
// other. A menu is only filled in, and its pictures loaded, once it's seen.

const KPOP = import.meta.env.VITE_APP_MODE === 'kpop';
const BASE = (import.meta.env.VITE_CONTENT_BASE || import.meta.env.BASE_URL) as string;

type Page = [key: Slot | 'account' | 'learn' | 'stats' | 'guide' | 'changelog' | 'submission' | 'about', label: string, href: string];
const ANIME_ONLY = new Set<Page[0]>(['utadle', 'versus', 'album', 'learn', 'guide']);
const onSite = ([key]: Page): boolean => !(KPOP && ANIME_ONLY.has(key));

export const GAMES = ([
  ['songs', 'Songs', 'play.html'],
  ['bubudle', 'Bubudle', 'bubudle.html?mode=daily'],
  ['utadle', 'Utadle', 'utadle.html'],
  ['versus', 'Versus', 'versus.html'],
  ['album', 'Album', 'album.html'],
] as Page[]).filter(onSite);
const OTHERS = ([
  ...(ACCOUNT_LINK ? [['account', 'Account', ACCOUNT_LINK]] : []),
  ['learn', 'Learn', 'learn.html'],
  ['stats', 'Stats', 'stats.html'],
  ['guide', 'Voice guide', 'guide.html'],
  ['changelog', 'Changelog', 'changelog.html'],
  ['submission', 'Submit lyrics', 'submission.html'],
  ['about', 'About', 'index.html#about'],
] as Page[]).filter(onSite);

/** The cover at the foot of the sidebar. */
const GROUP_COVER: Record<string, string> = {
  muse: 'natsuiro-egao-de-12jump.png', aqours: 'aozora.png', nijigasaki: 'tokimeki-runners.jpg', liella: 'start-true-dreams.jpg',
  seventeen: 'very-nice.jpg', twice: 'breakthrough.jpg', 'stray-kids': 'gods-menu.jpg', bts: 'butter.jpg',
};

interface Group { slug: string; name: string; icon: string }

/** Lyric submission is the one page without classic's sidebar to read the groups from. */
const NO_SIDEBAR: Group[] = KPOP ? [
  { slug: 'seventeen', name: 'SEVENTEEN', icon: 'css/images/seventeen.png' }, { slug: 'twice', name: 'TWICE', icon: 'css/images/twice.png' },
  { slug: 'stray-kids', name: 'Stray Kids', icon: 'css/images/stray-kids.png' }, { slug: 'bts', name: 'BTS', icon: 'css/images/bts.png' },
] : [
  { slug: 'muse', name: "μ's", icon: 'css/images/muse.png' }, { slug: 'aqours', name: 'Aqours', icon: 'css/images/aqours.png' },
  { slug: 'nijigasaki', name: 'Nijigasaki', icon: 'css/images/nijigasaki.png' }, { slug: 'liella', name: 'Liella!', icon: 'css/images/liella.svg' },
];

const pageOf = (path: string): string => path.split(/[?#]/)[0].split('/').pop()!.replace(/\.html$/, '') || 'index';
const here = (): string => pageOf(location.pathname);
const current = (href: string): string => (pageOf(href) === here() && here() !== 'index' ? ' aria-current="page"' : '');

function groups(): Group[] {
  const buttons = [...document.querySelectorAll<HTMLElement>('.group-button[data-value]')];
  if (!buttons.length) return NO_SIDEBAR;
  // WUG's stays hidden until one of their songs is found.
  return buttons.filter((b) => getComputedStyle(b).display !== 'none').map((b) => {
    const img = b.querySelector('img');
    return { slug: b.dataset.value!, name: img?.alt ?? b.dataset.value!, icon: img?.getAttribute('src') ?? '' };
  });
}

let press: ((slug: string) => void) | null = null;
/** What a group's logo does on a page that has groups of its own. Elsewhere it only changes the menu. */
export function setGroupPress(fn: ((slug: string) => void) | null): void { press = fn; redraw(); }

/** A page showing something other than the saved group: '' for every group at once. */
let showing: string | null = null;
export function showMenuGroup(slug: string): void {
  if (showing === slug) return;
  showing = slug;
  redraw();
}

function savedGroup(list: Group[]): string {
  const slug = getStorage('group') ?? getFavorite()?.group;
  return (list.find((g) => g.slug === slug) ?? list.find((g) => g.slug === 'aqours') ?? list[0])?.slug ?? '';
}

/** Whether anyone chose the group. Until then the menu takes the page's own colour, and no logo is marked. */
const isChosen = (): boolean => !!(getStorage('group') ?? getFavorite()) || !!press || !!showing || here() === 'play';

const lamp = ({ done }: Status): string =>
  (done ? `<span class="nx-lamp${done === 100 ? ' full' : ''}" style="--p:${done}" aria-hidden="true"></span>` : '');
const status = (s: Status | undefined): string =>
  (s ? ` <span class="nxm-st${s.done ? '' : ' plain'}">${s.text}${lamp(s)}</span>` : '');

function logos(list: Group[], on: string): string {
  return `<div class="nxm-logos" role="group" aria-label="Group">${list.map(({ slug, name, icon }) =>
    `<a href="${here() === 'album' ? `#${slug}` : 'play.html'}" data-group="${slug}" aria-label="${name}"${slug === on ? ' aria-current="true"' : ''}><img src="${icon}" alt=""></a>`).join('')}</div>`;
}

function small(kind: MenuKind): string {
  const other = kind === 'side' ? 'cast' : 'side';
  return `<div class="nxm-small">${OTHERS.map(([key, label, href]) => `<a href="${href}"${current(href)}>${PAGE_ICON[key]}${label}</a>`).join('')}
    <button type="button" class="nx-theme-row" data-do="theme">${PAGE_ICON.theme}Light or dark</button>
    <button type="button" class="nx-to-classic" data-do="classic">${PAGE_ICON.classic}Classic look</button>
    <button type="button" data-do="${other}">${PAGE_ICON[other]}${other === 'cast' ? 'Picture menu' : 'Sidebar'}</button></div>`;
}

function sidebar(list: Group[], group: string, now: StatusOf): string {
  return `<div class="nxm-head"><a class="nxm-name" href="index.html">${KPOP ? 'Whoranghae' : 'BubuDesuWho'}</a>
      <button type="button" data-do="close" aria-label="Close menu">${PAGE_ICON.close}</button></div>
    ${logos(list, showing ?? (isChosen() ? group : ''))}
    <div class="nxm-games">${GAMES.map(([key, label, href]) =>
      `<a href="${href}"${current(href)}>${PAGE_ICON[key]}<b>${label}</b>${status(now[key as keyof StatusOf])}</a>`).join('')}</div>
    ${small('side')}
    <div class="nxm-foot"></div>`;
}

const member = (group: string, file: string): string => `${BASE}css/images/members/${group}/${file}.webp`;

function tile([key, label, href]: Page, group: string, hosts: Host[] | undefined, now: StatusOf): string {
  const day = hosts && paint(hosts[0].colour);
  const night = hosts && paint(hosts[0].colour, true);
  const style = day && night ? ` style="--day:${day.back};--day-ink:${day.text};--night:${night.back};--night-ink:${night.text};--mask:url(${member(group, `${hosts[0].id}-mask`)})"` : '';
  return `<a class="nxm-tile ${key}${hosts ? '' : ' bare'}" href="${href}"${current(href)}${style}><i class="print">${hosts ? '' : PAGE_ICON[key as Slot]}</i>
    ${PAGE_ICON[key]}<b>${label}</b>${status(now[key as keyof StatusOf])}${(hosts ?? []).map(({ pic }) =>
      `<img class="${faceClass(pic)}" src="${BASE}css/images/thumbs/cutouts/${group}/${pic}.webp" alt="" decoding="async">`).join('')}</a>`;
}

function castPanel(list: Group[], group: string, now: StatusOf): string {
  const cast = castFor(group, favoriteIn(group), parseAlbum(getStorage(ALBUM_KEY)).wear.girls);
  return `<div class="nxm-cast">${GAMES.map((page) => tile(page, group, cast?.[page[0] as Slot], now)).join('')}</div>
    ${logos(list, showing ?? (isChosen() ? group : ''))}${small('cast')}`;
}

let bar: HTMLElement;
let menus: Record<MenuKind, HTMLElement>;
/** What each menu was last drawn from, so one that hasn't changed keeps its focus and pictures. */
const drawn: Partial<Record<MenuKind, string>> = {};

const isOpen = (kind: MenuKind): boolean => menus[kind].matches(':popover-open');
const inView = (kind: MenuKind): boolean => isOpen(kind) || (kind === 'side' && isDocked());

function fill(kind: MenuKind): void {
  const list = groups();
  const group = savedGroup(list);
  const now = menuStatus(group);
  const html = kind === 'side' ? sidebar(list, group, now) : castPanel(list, group, now);
  // The picture at the foot is the group's too, and isn't in the text.
  if (drawn[kind] === group + html) return;
  drawn[kind] = group + html;
  const menu = menus[kind];
  const had = menu.contains(document.activeElement) ? document.activeElement : null;
  const at = had && had !== menu ? [...menu.querySelectorAll('a, button')].indexOf(had) : -1;
  menu.innerHTML = html;
  // A deploy ships only its own groups' logos and pictures, so any of these can be missing.
  menu.querySelectorAll<HTMLImageElement>('.nxm-logos img').forEach((img) => {
    img.onerror = () => img.replaceWith(img.parentElement!.getAttribute('aria-label')!);
  });
  menu.querySelectorAll<HTMLImageElement>('.nxm-tile img').forEach((img) => { img.onerror = () => img.remove(); });
  const foot = menu.querySelector('.nxm-foot');
  if (foot && GROUP_COVER[group]) {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.fetchPriority = 'low';
    setCoverSrc(img, `css/images/covers/${GROUP_COVER[group]}`);
    foot.append(img);
  }
  if (at >= 0) menu.querySelectorAll<HTMLElement>('a, button')[at]?.focus();
}

/** The parts of the bar that follow the group and the day. */
function paintBar(): void {
  const list = groups();
  const group = savedGroup(list);
  const hex = isChosen() ? GROUP_HEX[group] : undefined;
  bar.style.setProperty('--mg', hex ?? 'var(--ac)');
  bar.style.setProperty('--mg-ink', !hex || contrast(hex, '#ffffff') >= contrast(hex, '#24193f') ? '#fff' : '#24193f');
  const now = menuStatus(group);
  bar.querySelectorAll<HTMLElement>('.nxm-quick').forEach((a) => {
    const s = now[a.dataset.key as 'bubudle' | 'utadle'];
    const [key, label] = GAMES.find(([k]) => k === a.dataset.key)!;
    a.innerHTML = PAGE_ICON[key] + (s ? lamp(s) : '');
    a.setAttribute('aria-label', s ? `${label}, ${s.text}` : label);
  });
  const lead = castFor(group, favoriteIn(group))?.songs[0];
  const face = bar.querySelector<HTMLElement>('.nxm-face')!;
  face.hidden = !lead;
  if (lead) {
    face.style.setProperty('--face', lead.colour);
    const src = member(group, String(lead.id));
    const img = face.querySelector('img')!;
    // Nobody sees it with the sidebar in use.
    if (menuKind() === 'cast' && img.getAttribute('src') !== src) img.src = src;
  }
}

/** Everything that can change without the page reloading. */
function redraw(): void {
  if (!bar) return;
  paintBar();
  for (const kind of ['side', 'cast'] as const) if (inView(kind)) fill(kind);
}

function syncButton(): void {
  const button = bar.querySelector<HTMLElement>('.nxm-open')!;
  // The browser runs a popover's own button. Beside the page the sidebar isn't one.
  if (canDock()) button.removeAttribute('popovertarget');
  else button.setAttribute('popovertarget', menus[menuKind()].id);
}

function relayout(): void {
  for (const kind of ['side', 'cast'] as const) if (isOpen(kind)) menus[kind].hidePopover();
  syncButton();
  redraw();
}

/** Focus for someone on the keyboard whose button has just gone. */
export function focusMenu(): void {
  const target = isDocked() ? menus.side.querySelector<HTMLElement>('.nx-to-classic') : bar.querySelector<HTMLElement>('.nxm-open');
  target?.focus({ preventScroll: true });
}

function goToGroup(e: Event, slug: string): void {
  if (!press) {
    // The album's logos are links within it, and the songs page has no press until its list is in.
    if (here() === 'album' || here() === 'play') setOnLeaving('group', slug);
    // The menu redraws for the saved group and stays open. With storage blocked the link still goes to the songs.
    else if (setStorage('group', slug)) e.preventDefault();
    return;
  }
  e.preventDefault();
  press(slug);
  setStorage('group', slug);
  for (const kind of ['side', 'cast'] as const) if (isOpen(kind)) menus[kind].hidePopover();
}

/** The menu button, the phone's two dailies, and both menus. The bar decides where the buttons go. */
export function mountMenus(host: HTMLElement, toClassic: () => void): void {
  bar = host;
  menus = { side: bar.querySelector('#nx-side')!, cast: bar.querySelector('#nx-cast')! };
  const byKey = (e: Event): boolean => (e as MouseEvent).detail === 0;

  bar.querySelector('.nxm-open')!.addEventListener('click', (e) => {
    if (!canDock()) return;
    setSidebar(true);
    redraw();
    if (byKey(e)) menus.side.querySelector<HTMLElement>('[data-do=close]')?.focus();
  });
  for (const kind of ['side', 'cast'] as const) {
    const menu = menus[kind];
    menu.addEventListener('beforetoggle', (e) => { if ((e as ToggleEvent).newState === 'open') fill(kind); });
    menu.addEventListener('click', (e) => {
      const on = (e.target as Element).closest<HTMLElement>('a, button');
      if (!on) return;
      const { group, do: act } = on.dataset;
      if (group) { goToGroup(e, group); return; }
      if (act === 'theme') { document.getElementById('theme-toggle')?.click(); return; }
      if (act === 'side' || act === 'cast') {
        pickMenu(act);
        relayout();
        if (!inView(act)) menus[act].showPopover();
        if (byKey(e)) menus[act].querySelector<HTMLElement>('a, button')?.focus();
        return;
      }
      if (act === 'close' && canDock()) {
        setSidebar(false);
        if (byKey(e)) focusMenu();
        return;
      }
      if (isOpen(kind)) menu.hidePopover();
      if (act === 'classic') toClassic();
    });
  }

  onMenuWidth(relayout);
  relayout();
  let queued = false;
  const later = (key: string | null): void => {
    if (queued || (key !== null && !MENU_KEYS.test(key))) return;
    queued = true;
    setTimeout(() => { queued = false; redraw(); });
  };
  onSaved(later);
  addEventListener('storage', (e) => later(e.key));
  // A tab left open overnight has yesterday's dailies on it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) later(null); });
  if (here() === 'album') {
    const follow = (): void => showMenuGroup(location.hash.slice(1).split('/')[0] || savedGroup(groups()));
    addEventListener('hashchange', follow);
  }
}
