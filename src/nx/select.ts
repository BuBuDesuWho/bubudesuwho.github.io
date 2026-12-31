import './select.css';
import type { MenuSong, Song } from '../types';
import { getSongTitle, state } from '../game-state';
import { groupLabel } from '../groups';
import { loadSongById } from '../config';
import { EASE, reducedMotion } from '../motion';
import { prefs, SELECT_LAYOUTS, type SelectLayout } from '../prefs';
import { getStorage, loadHistory, setStorage } from '../storage';
import { setCoverSrc } from '../thumbs';
import { whenThemesReady } from '../song-theme';
import { pickRandom, recentSongIds, type MenuFilter } from '../menu-discovery';
import {
  EMPTY_FILTER_TEXT, getMenuFilter, getMenuItems, getMenuQuery, isFavorite, MENU_FILTERS, menuFilterCounts, menuHitsElsewhere,
  menuGroups, menuSearchCounts, onMenuChange, refreshMenuProgress, searchesEveryGroup, searchEveryGroup, setMenuFilter, setMenuGroup, setMenuQuery, setMenuSort,
  songProgressOf, songStatusOf, toggleFavorite, toggleMenuGrouping, type MenuItem,
} from '../ui-menu';
import { setBarContent } from './bar';
import { ICON } from './icons';
import { isDocked } from './menu-mode';
import { jacketBox, ROLLERS, type Layout, type Shape } from './select-layouts';
import {
  diffLevels, dragKind, effectiveDiff, emptyList, levelNote, nextSort, roll, rowStep, tickFor,
} from './select-logic';
import { playPreview, stopPreview } from './select-preview';
import { makeRail } from './select-rail';
import { colourVars, tintPage } from './tint';

export interface SelectView {
  show(focusId?: string): void;
  hide(): void;
  /** List another group's songs, as its tab does. */
  pickGroup(slug: string): void;
  /** The song in focus, so classic can open on it. */
  focused(): string | null;
}

const KPOP = import.meta.env.VITE_APP_MODE === 'kpop';
const LAYOUT_NAME: Record<SelectLayout, string> = { wheel: 'Wheel', carousel: 'Carousel', rack: 'Rack', wall: 'Wall' };
const SORT_NAME = { index: 'Site order', date: 'By date', alpha: 'A to Z' };
const DIFF_NAME = ['', 'Normal', 'Hard', 'Insane'];
/** Long enough that rolling past a song doesn't fetch it. */
const SETTLE_MS = 220;
const PREVIEW_MS = 380;
const PX_PER_NOTCH = 40;
/** Seconds of finger speed a release carries on for. */
const THROW_S = 0.17;
/** Classic's wording points at the star in each row; here it sits beside Play. */
const UNFILLED: typeof EMPTY_FILTER_TEXT = {
  ...EMPTY_FILTER_TEXT, favorites: 'No favorites in this group yet. Press the star beside Play to add one.',
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Too short to stack the stage over the details. select.css has the same query. */
const SHORT = matchMedia('(max-height: 560px) and (min-width: 560px)');
const shape = (): Shape => (SHORT.matches ? 'short' : innerWidth <= 760 ? 'tall' : 'wide');
/** Tabs and search go in the top bar when it's wide enough, or when there's no height
 *  for a row of their own (the bar drops its page links then). Beside the sidebar it's
 *  only the search, since the group logos are over there. */
const fitsBar = () => innerWidth >= 1240 || SHORT.matches;
const pageSize = () => `${innerWidth}x${innerHeight}${isDocked() ? ' docked' : ''}`;

function button(cls: string, html: string, onClick: () => void, label?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.innerHTML = html;
  if (label) { b.setAttribute('aria-label', label); b.title = label; }
  b.addEventListener('click', onClick);
  return b;
}

const div = (cls: string) => Object.assign(document.createElement('div'), { className: cls });

const press = (b: Element, on: boolean) => b.setAttribute('aria-pressed', String(on));

const best = (s: MenuSong) => songProgressOf(s.id)?.best ?? 0;

function statusText(s: MenuSong): string {
  const status = songStatusOf(s.id);
  if (status === 'mastered') return 'Mastered';
  if (status === 'unplayed') return 'Not played yet';
  return songProgressOf(s.id) ? `Mastery ${best(s)}%` : 'Started';
}

const lamp = (s: MenuSong) =>
  `<span class="nx-lamp${songStatusOf(s.id) === 'mastered' ? ' full' : ''}" style="--p:${best(s)}" aria-hidden="true"></span>`;

function released(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return m ? new Date(y, m - 1).toLocaleDateString('en', { year: 'numeric', month: 'short' }) : String(y);
}

function coverImg(s: MenuSong, lazy = false): HTMLImageElement {
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  if (lazy) img.loading = 'lazy';
  if (s.cover) setCoverSrc(img, s.cover);
  return img;
}

export function mountSelect(root: HTMLElement, songs: MenuSong[], open: (id: string) => void): SelectView {
  let shown = false;
  let layout = prefs.selectLayout.get();
  let items: MenuItem[] = [];
  let index = -1;
  let focusId: string | null = null;
  /** Last song in focus outside a search: where to come back to from an empty list. */
  let home: string | null = null;
  let song: Song | undefined;
  let settle = 0;
  let sound = 0;

  // ── Controls ──────────────────────────────────────────────────────
  const head = div('nxs-head');
  const tabs = div('nxs-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Group');
  const search = document.createElement('label');
  search.className = 'nxs-search';
  search.innerHTML = `${ICON.search}<input type="search" placeholder="Search songs" aria-label="Search songs" enterkeyhint="search">`;
  const input = search.querySelector('input')!;
  input.addEventListener('input', () => setMenuQuery(input.value));

  const tools = div('nxs-tools');
  const views = div('nxs-views');
  views.setAttribute('role', 'group');
  views.setAttribute('aria-label', 'Layout');
  for (const l of SELECT_LAYOUTS) {
    const b = button('', ICON[l], () => setLayout(l), `${LAYOUT_NAME[l]} layout`);
    b.dataset.layout = l;
    views.append(b);
  }
  const sortBtn = button('nx-chip', '', () => setMenuSort(nextSort(state.sortMode)));
  sortBtn.title = 'Change the order';
  const subunitBtn = button('nx-chip', 'Subunits', () => toggleMenuGrouping('subunit'));
  const albumBtn = button('nx-chip', 'Albums', () => toggleMenuGrouping('album'));
  subunitBtn.hidden = KPOP;
  const filters = MENU_FILTERS.map((f) => {
    const name = f.value === 'favorites' ? 'Favorites' : f.label;
    const b = button('nx-chip', `${name}<span></span>`, () => setMenuFilter(f.value));
    b.dataset.filter = f.value;
    return b;
  });
  const everyBtn = button('nx-chip', 'Other groups<span></span>', () => searchEveryGroup(!searchesEveryGroup()));
  everyBtn.hidden = true;
  const diceBtn = button('nx-round', ICON.dice, random, 'Random song');
  const soundBtn = button('nx-round', ICON.sound, () => {
    prefs.selectPreview.set(!prefs.selectPreview.get());
    press(soundBtn, prefs.selectPreview.get());
    if (prefs.selectPreview.get()) { if (song) playPreview(song); } else stopPreview();
  }, 'Play previews');
  const gap = div('gap');
  tools.append(everyBtn, views, diceBtn, soundBtn, sortBtn, subunitBtn, albumBtn, gap, ...filters);

  // Where the row doesn't fit it scrolls, and an arrow on the side with more says so.
  // The chips themselves take focus, so the arrows stay out of the tab order.
  const toolRow = div('nxs-toolrow');
  const slide = (by: number) => tools.scrollBy({
    left: by * tools.clientWidth * 0.7, behavior: reducedMotion() ? 'auto' : 'smooth',
  });
  const arrows = [-1, 1].map((by) => {
    const b = button(`nx-round more ${by < 0 ? 'l' : 'r'}`, ICON.back, () => slide(by));
    b.tabIndex = -1;
    b.setAttribute('aria-hidden', 'true');
    return b;
  });
  toolRow.append(tools, ...arrows);
  function paintArrows(): void {
    const left = tools.scrollLeft > 4;
    const right = tools.scrollLeft < tools.scrollWidth - tools.clientWidth - 4;
    arrows[0].hidden = !left;
    arrows[1].hidden = !right;
    tools.classList.toggle('more-l', left);
    tools.classList.toggle('more-r', right);
  }
  tools.addEventListener('scroll', paintArrows, { passive: true });
  /** A filter that's on must not sit out of sight off the end of the row. */
  function showFilter(): void {
    const on = filters.find((b) => b.dataset.filter === getMenuFilter());
    if (on && getMenuFilter() !== 'all') tools.scrollLeft = on.offsetLeft + on.offsetWidth / 2 - tools.clientWidth / 2;
  }

  // ── Stage ─────────────────────────────────────────────────────────
  const stage = div('nxs-stage');
  stage.tabIndex = 0;
  stage.setAttribute('role', 'listbox');
  stage.setAttribute('aria-label', 'Songs');
  const jacket = div('nxs-jacket');
  const wall = div('nxs-wall');
  const none = div('nxs-none');
  const noneText = document.createElement('h2');
  let keepSearch = false;
  let elsewhere = false;
  const noneBtn = button('nx-ghost', '', () => {
    if (!keepSearch) { input.value = ''; setMenuQuery(''); }
    if (elsewhere) searchEveryGroup(true);
    setMenuFilter('all');
  });
  none.append(noneText, noneBtn);

  // ── Details ───────────────────────────────────────────────────────
  const det = document.createElement('section');
  det.className = 'nxs-det';
  det.setAttribute('aria-label', 'Selected song');
  const title = document.createElement('h1');
  const meta = div('meta');
  const text = div('text');
  text.append(title, meta);
  const seg = div('nxs-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Difficulty');
  const levels = [1, 2, 3].map((d) => {
    const b = button('', `${DIFF_NAME[d]}<small></small>`, () => { setStorage('diff', String(d)); paintLevels(); });
    seg.append(b);
    return b;
  });
  const favBtn = button('nx-round', ICON.star, () => { if (focusId) toggleFavorite(focusId); }, 'Favorite');
  const acts = div('acts');
  acts.append(favBtn, button('nx-go', 'Play', () => start()));
  det.append(text, seg, acts);

  const rail = makeRail((i) => go(i));
  root.append(head, toolRow, stage, wall, none, det, rail.el);

  // ── Roller ────────────────────────────────────────────────────────
  let pos = 0;
  let vel = 0;
  let target = 0;
  let frame = 0;
  let lastFrame = 0;
  let L: Layout | null = null;
  let drag: {
    x: number; y: number; from: number; px: number; time: number; speed: number;
    kind: ReturnType<typeof dragKind>; el: HTMLElement | null;
  } | null = null;
  const cards = new Map<number, HTMLElement>();

  function measure(): void {
    L = null;
    cards.forEach((el) => el.remove());
    cards.clear();
    if (layout === 'wall') placeWall();
    if (layout === 'wall' || !items.length) return;
    const { width, height } = stage.getBoundingClientRect();
    if (!width || !height) return;
    L = ROLLERS[layout](width, height, shape());
    const box = jacketBox(width, height, shape());
    Object.assign(jacket.style, {
      left: `${box.left}px`, top: `${box.top}px`, width: `${box.size}px`, height: `${box.size}px`,
    });
  }

  function cardAt(i: number): HTMLElement {
    const { song: s, foreign } = items[i];
    const el = div('it');
    el.id = `nxs-${i}`;
    el.dataset.i = String(i);
    el.style.cssText = colourVars(s.id);
    el.setAttribute('role', 'option');
    el.setAttribute('aria-label', `${getSongTitle(s)}, ${statusText(s)}`);
    L!.make({
      title: getSongTitle(s),
      sub: foreign ? groupLabel(s.menu ?? s.group) : s.album && s.album !== s.name ? s.album : '',
      cover: () => coverImg(s),
      lamp: lamp(s),
    }, el);
    stage.append(el);
    cards.set(i, el);
    return el;
  }

  function paint(): void {
    if (!items.length) return;
    const at = clamp(Math.round(pos), 0, items.length - 1);
    if (L) {
      for (let i = Math.max(0, at - L.reach); i <= Math.min(items.length - 1, at + L.reach); i++) {
        const el = cards.get(i) ?? cardAt(i);
        L.put(el, i, pos);
        el.classList.toggle('on', i === at);
        el.setAttribute('aria-selected', String(i === at));
      }
      for (const [i, el] of cards) {
        if (Math.abs(i - at) > L.reach) { el.remove(); cards.delete(i); }
      }
      stage.setAttribute('aria-activedescendant', `nxs-${at}`);
    }
    rail.mark(pos);
    if (at !== index) focus(at);
  }

  function tick(now: number): void {
    frame = 0;
    if (!shown) return;
    const dt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
    lastFrame = now;
    if (drag?.kind === 'roll') { pos = target; vel = 0; } else ({ pos, vel } = roll({ pos, vel }, target, dt));
    paint();
    if (pos !== target || vel) frame = requestAnimationFrame(tick);
    else lastFrame = 0;
  }

  function kick(): void {
    if (reducedMotion() || layout === 'wall') { pos = target; vel = 0; }
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function go(i: number): void {
    if (!items.length) return;
    target = clamp(Math.round(i), 0, items.length - 1);
    // A long jump starts near its end: rolling through a hundred covers would load them all.
    if (L && Math.abs(target - pos) > L.reach * 2) pos = target - Math.sign(target - pos) * L.reach;
    kick();
  }

  function random(): void {
    if (items.length < 2) return;
    let i = Math.floor(Math.random() * (items.length - 1));
    if (i >= index) i++;
    go(i);
  }

  function start(i = target): void {
    const at = items[clamp(Math.round(i), 0, items.length - 1)];
    if (at) open(at.song.id);
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.button || !L) return;
    stage.setPointerCapture(e.pointerId);
    drag = {
      x: e.clientX, y: e.clientY, from: pos, px: 0, time: performance.now(), speed: 0, kind: 'tap',
      el: (e.target as Element).closest<HTMLElement>('.it, .nxs-jacket'),
    };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || !L) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const px = L.axis === 'x' ? dx : dy;
    const now = performance.now();
    drag.speed = 0.6 * drag.speed + 0.4 * ((px - drag.px) / Math.max(1, now - drag.time)) * 1000;
    drag.time = now;
    drag.px = px;
    // Settled once, where it first leaves the tap: a finger that wanders back hasn't tapped.
    if (drag.kind === 'tap') drag.kind = dragKind(dx, dy, L.axis);
    if (drag.kind !== 'roll') return;
    const to = drag.from - px / L.step;
    // Past either end it gives a little instead of stopping dead.
    const end = clamp(to, 0, items.length - 1);
    target = end + clamp((to - end) * 0.25, -0.4, 0.4);
    kick();
  });
  const release = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (!d || !L) return;
    if (d.kind === 'roll') {
      const speed = performance.now() - d.time > 90 ? 0 : -d.speed / L.step;
      vel = clamp(speed, -40, 40);
      go(target + speed * THROW_S);
    } else if (d.kind === 'tap' && e.type === 'pointerup' && d.el) {
      const i = d.el === jacket ? index : Number(d.el.dataset.i);
      if (i === index) start(i);
      else go(i);
    }
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  let turned = 0;
  let turnedAt = 0;
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = performance.now();
    if (now - turnedAt > 200) turned = 0;
    turnedAt = now;
    turned += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 30 : 1);
    const n = Math.trunc(turned / PX_PER_NOTCH);
    if (!n) return;
    turned -= n * PX_PER_NOTCH;
    go(Math.round(target) + n);
  }, { passive: false });

  // ── Focused song ──────────────────────────────────────────────────
  function paintLevels(): void {
    const saved = Number(getStorage('diff')) || 1;
    const known = song ? diffLevels(song) : null;
    const on = known ? effectiveDiff(known, saved) : 0;
    levels.forEach((b, i) => {
      const l = known?.[i];
      b.disabled = !l?.available;
      press(b, l?.diff === on);
      b.querySelector('small')!.textContent = l ? levelNote(l) : ' ';
    });
  }

  function paintFavorite(): void {
    const on = !!focusId && isFavorite(focusId);
    press(favBtn, on);
    favBtn.classList.toggle('lit', on);
  }

  let lastQuery = '';
  let swappedAt = 0;
  function swapJacket(s: MenuSong, dir: number): void {
    const cover = coverImg(s);
    cover.className = 'nx-jk';
    jacket.replaceChildren(cover);
    const now = performance.now();
    // Rolling fast, the covers flick past; only a song you stop on gets the turn.
    if (dir && now - swappedAt > 140 && !reducedMotion()) {
      jacket.animate([
        { transform: `perspective(1400px) rotate(${-3 + dir * 4}deg) rotateY(${dir * -58}deg)` },
        {},
      ], { duration: 300, easing: EASE.pop });
    }
    swappedAt = now;
  }

  function focus(i: number): void {
    const dir = Math.sign(i - index);
    const was = index;
    index = i;
    const s = items[i].song;
    if (layout === 'wheel') swapJacket(s, was < 0 ? 0 : dir);
    if (!getMenuQuery()) home = s.id;
    const known = s.id === focusId && song;
    if (!known) load(s);
    // After the details: a longer title takes height from the wall.
    if (layout === 'wall') pickCell(i, was < 0);
  }

  function load(s: MenuSong): void {
    focusId = s.id;
    song = undefined;
    tintPage(s.id);
    paintDetails(s);
    stopPreview();
    clearTimeout(settle);
    clearTimeout(sound);
    settle = window.setTimeout(async () => {
      const loaded = await loadSongById(s.id);
      if (focusId !== s.id) return;
      song = loaded;
      paintLevels();
    }, SETTLE_MS);
    sound = window.setTimeout(async () => {
      if (!prefs.selectPreview.get()) return;
      const loaded = await loadSongById(s.id);
      if (loaded && shown && focusId === s.id && prefs.selectPreview.get()) playPreview(loaded);
    }, PREVIEW_MS);
  }

  function paintDetails(s: MenuSong): void {
    title.textContent = getSongTitle(s);
    const facts = [
      (s.menu ?? s.group) !== state.group && groupLabel(s.menu ?? s.group),
      s.album && s.album !== s.name && s.album,
      s.releaseType,
      s.released && released(s.released),
      statusText(s),
      s.note === 'unsynced' && '≈ Timing approximate',
      !s.hasLyrics && 'No lyrics, timings only',
    ].filter((x): x is string => !!x);
    meta.replaceChildren(...facts.map((x) => Object.assign(document.createElement('span'), { textContent: x })));
    paintLevels();
    paintFavorite();
  }

  // ── Wall ──────────────────────────────────────────────────────────
  const cellAt = (i: number) => wall.querySelector<HTMLElement>(`.cell[data-i="${i}"]`);

  function pickCell(i: number, opening: boolean): void {
    wall.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    const cell = cellAt(i);
    if (!cell) return;
    press(cell, true);
    cell.scrollIntoView({ block: opening ? 'center' : 'nearest' });
    // Space presses whatever has focus, so that has to be the selected cover.
    if (wall.contains(document.activeElement)) cell.focus({ preventScroll: true });
  }

  /** Big sections each start a row of their own. When most hold a cover or two (albums),
   *  each takes only the columns it needs, so they share rows. */
  function placeWall(): void {
    const { paddingLeft, paddingRight, columnGap } = getComputedStyle(wall);
    const width = wall.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    if (width <= 0) return;
    const gap = parseFloat(columnGap) || 0;
    const min = { wide: 112, tall: 76, short: 84 }[shape()];
    const cols = shape() === 'tall' ? 4 : Math.max(1, Math.floor((width + gap) / (min + gap)));
    wall.style.setProperty('--cols', String(cols));
    const secs = [...wall.children] as HTMLElement[];
    const covers = secs.map((sec) => sec.querySelectorAll('.cell').length);
    // The middle section, not the average: one big "(No album)" mustn't speak for the rest.
    const usual = [...covers].sort((a, b) => a - b)[covers.length >> 1];
    const packed = secs.length > 1 && usual < cols / 2;
    wall.classList.toggle('packed', packed);
    secs.forEach((sec, i) => sec.style.setProperty('--span', String(packed ? Math.min(cols, covers[i]) : cols)));
  }

  /** The song a row up or down on the wall. */
  function rowFrom(i: number, dir: 1 | -1): number {
    const cells = [...wall.querySelectorAll<HTMLElement>('.cell')];
    return rowStep(cells.map((c) => c.getBoundingClientRect()), i, dir);
  }

  // ── List ──────────────────────────────────────────────────────────
  function buildWall(): void {
    const searching = !!getMenuQuery();
    const out: HTMLElement[] = [];
    let heading: string | null = null;
    let grid: HTMLElement | null = null;
    items.forEach((it, i) => {
      const tick = tickFor(it, state.sortMode, searching);
      if (!grid || tick !== heading) {
        heading = tick;
        const sec = div('sec');
        if (tick) sec.append(Object.assign(document.createElement('h2'), { textContent: tick, title: tick }));
        grid = div('grid');
        sec.append(grid);
        out.push(sec);
      }
      const s = it.song;
      const cell = button('cell', songStatusOf(s.id) === 'unplayed' ? '' : lamp(s), () => {
        if (index === i) start();
        else go(i);
      }, `${getSongTitle(s)}, ${statusText(s)}`);
      cell.dataset.i = String(i);
      cell.style.cssText = colourVars(s.id);
      cell.classList.toggle('un', songStatusOf(s.id) === 'unplayed');
      cell.prepend(coverImg(s, true));
      grid.append(cell);
    });
    wall.replaceChildren(...out);
  }

  function paintControls(): void {
    const searching = !!getMenuQuery();
    tabs.querySelectorAll<HTMLElement>('button').forEach((b) => press(b, b.dataset.group === state.group && !searchesEveryGroup()));
    search.classList.toggle('has', !!input.value);
    views.querySelectorAll<HTMLElement>('button').forEach((b) => press(b, b.dataset.layout === layout));
    sortBtn.textContent = SORT_NAME[state.sortMode];
    press(subunitBtn, state.groupBy.subunit);
    press(albumBtn, state.groupBy.album);
    const others = searching ? menuHitsElsewhere() : 0;
    everyBtn.hidden = !others;
    everyBtn.querySelector('span')!.textContent = String(others);
    press(everyBtn, searchesEveryGroup());
    input.placeholder = `Search ${groupLabel(state.group)}`;
    const counts = searching ? menuSearchCounts() : menuFilterCounts();
    for (const b of filters) {
      const f = b.dataset.filter as MenuFilter;
      press(b, f === getMenuFilter());
      b.querySelector('span')!.textContent = String(counts[f]);
    }
    paintArrows();
    if (!items.length) {
      const empty = emptyList(getMenuFilter(), getMenuQuery(), searching ? counts.all : 0, UNFILLED[getMenuFilter()], others);
      noneText.textContent = empty.text;
      noneBtn.textContent = empty.button;
      keepSearch = empty.keepSearch;
      elsewhere = !!empty.elsewhere;
    }
  }

  /** Rebuild from the menu's list, staying on the focused song if it's still there. */
  function rebuild(): void {
    const searching = !!getMenuQuery();
    items = getMenuItems();
    const find = (id: string | null) => items.findIndex((it) => it.song.id === id);
    const kept = find(focusId) >= 0 ? find(focusId) : find(home);
    // Search puts its best match first, so a new query starts there.
    const query = getMenuQuery();
    const at = searching && query !== lastQuery ? 0 : kept >= 0 ? kept : clamp(index, 0, items.length - 1);
    lastQuery = query;
    pos = target = Math.max(0, at);
    vel = 0;
    index = -1;
    paintControls();

    const empty = items.length === 0;
    stage.hidden = empty || layout === 'wall';
    wall.hidden = empty || layout !== 'wall';
    none.hidden = !empty;
    det.hidden = empty;
    jacket.hidden = layout !== 'wheel';
    stage.replaceChildren(jacket);
    stage.dataset.layout = layout;
    wall.replaceChildren();
    if (!empty && layout === 'wall') buildWall();

    rail.set(items.map((it) => ({
      id: it.song.id, title: getSongTitle(it.song), best: best(it.song),
      tick: tickFor(it, state.sortMode, searching),
    })));
    measure();
    paint();
    if (empty) { focusId = null; song = undefined; stopPreview(); }
  }

  function setLayout(next: SelectLayout): void {
    layout = next;
    prefs.selectLayout.set(next);
    rebuild();
  }

  onMenuChange(() => {
    if (!shown) return;
    const next = getMenuItems();
    const same = next.length === items.length && next.every((it, i) =>
      it.song.id === items[i].song.id && it.section === items[i].section);
    if (!same) { rebuild(); return; }
    items = next;
    paintControls();
    paintFavorite();
  });

  // ── Page ──────────────────────────────────────────────────────────
  function placeHead(): void {
    if (isDocked()) setBarContent(search);
    else if (fitsBar()) setBarContent(tabs, search);
    else { setBarContent(); head.replaceChildren(tabs, search); }
    head.hidden = fitsBar();
  }

  let size = '';
  function onResize(): void {
    const now = pageSize();
    if (now !== size && search.contains(document.activeElement) && innerWidth === Number(size.split('x')[0])) {
      // A phone keyboard opening only changes the height; moving the field would close it again.
      size = now;
    } else if (now !== size) {
      size = now;
      placeHead();
      showFilter();
    }
    measure();
    rail.draw();
    paintArrows();
    paint();
    if (layout === 'wall') cellAt(index)?.scrollIntoView({ block: 'nearest' });
  }

  const MOVES: Record<string, number> = {
    ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -Infinity, End: Infinity,
  };

  function onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const on = e.target as HTMLElement;
    const inSearch = on === input;
    if (inSearch && e.key === 'Escape') {
      e.preventDefault();
      if (input.value) { input.value = ''; setMenuQuery(''); } else input.blur();
      return;
    }
    // The text cursor needs these.
    if (inSearch && !['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Enter'].includes(e.key)) return;
    if (e.key in MOVES) {
      e.preventDefault();
      const at = Math.round(target);
      const byRow = layout === 'wall' && (e.key === 'ArrowDown' || e.key === 'ArrowUp');
      go(byRow ? rowFrom(at, e.key === 'ArrowDown' ? 1 : -1) : clamp(at + MOVES[e.key], 0, items.length - 1));
    } else if (e.key === 'Enter' && (on.closest('.cell') || !on.closest('button, a'))) {
      e.preventDefault();
      start();
    } else if (e.key === '/') {
      e.preventDefault();
      input.focus();
      input.select();
    } else if (e.key === 'r') random();
    else if (e.key === 'f' && focusId) toggleFavorite(focusId);
  }

  const dark = new MutationObserver(() => rail.draw());
  whenThemesReady(() => { if (shown) rebuild(); });

  function show(id?: string): void {
    // First, so the list changes it makes don't each redraw the stage.
    refreshMenuProgress();
    if (!shown) {
      shown = true;
      root.hidden = false;
      size = pageSize();
      window.addEventListener('keydown', onKey);
      window.addEventListener('resize', onResize);
      dark.observe(document.documentElement, { attributeFilter: ['class'] });
    }
    tabs.replaceChildren(...menuGroups().map((g) => {
      const b = button('', '', () => pickGroup(g.slug), g.name);
      b.dataset.group = g.slug;
      const logo = document.createElement('img');
      logo.src = g.icon;
      logo.alt = '';
      b.append(logo);
      return b;
    }));
    input.value = getMenuQuery();
    press(soundBtn, prefs.selectPreview.get());
    placeHead();

    focusId = id ?? focusId ?? openingSong();
    song = undefined;
    const s = id ? songs.find((x) => x.id === id) : undefined;
    if (s && !getMenuQuery() && (s.menu ?? s.group) !== state.group) setMenuGroup(s.menu ?? s.group);
    rebuild();
    void document.fonts?.ready.then(() => { if (shown) { rail.draw(); paintArrows(); } });
    showFilter();
  }

  /** What's typed stays, and is looked for in the group picked. */
  function pickGroup(slug: string): void {
    const other = slug !== state.group;
    searchEveryGroup(false);
    setMenuGroup(slug);
    if (other && !reducedMotion()) {
      for (const el of [stage, wall]) el.animate([{ opacity: 0, transform: 'translateY(10px)' }, {}], { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }

  /** Where a fresh visit starts: the last song played here, else anywhere but the
   *  fixed first song, so a newcomer usually sees covers on both sides. */
  function openingSong(): string | null {
    const ids = getMenuItems().map((it) => it.song.id);
    const recent = recentSongIds(loadHistory(), songs, songs.length).find((x) => ids.includes(x));
    return recent ?? pickRandom(ids) ?? null;
  }

  function hide(): void {
    if (!shown) return;
    shown = false;
    root.hidden = true;
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    dark.disconnect();
    clearTimeout(settle);
    clearTimeout(sound);
    cancelAnimationFrame(frame);
    frame = lastFrame = 0;
    drag = null;
    stopPreview();
    syncLoadedDifficulty();
  }

  /** A song that's already loaded read its difficulty then; step it to a level picked since. */
  function syncLoadedDifficulty(): void {
    if (!state.song || state.song.id !== focusId) return;
    const want = effectiveDiff(diffLevels(state.song), Number(getStorage('diff')) || 1);
    for (let i = 0; i < 3 && state.diff !== want; i++) document.getElementById('diff')?.click();
  }

  return { show, hide, pickGroup, focused: () => focusId ?? home };
}
