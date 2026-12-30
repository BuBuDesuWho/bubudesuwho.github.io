import { getAllGroups, groupLabel, parentGroupOf } from '../groups';
import { rankSongs, type SearchFields } from '../menu-discovery';
import { tintPage } from '../nx/tint';
import { setCoverSrc } from '../thumbs';
import { GROUP_ORDER } from './album';
import { wonPictures } from './album-page';
import { button, h } from './dom';
import { dueCards } from './logic';
import { faces } from './singers';
import { progress, started, store, studyData, titleOf, today, type SongEntry } from './store';

/** Up to this many songs show as one plain grid, with nothing to search or filter. */
const FEW = 12;
const PER_GROUP = 10;
const PER_PAGE = 30;

const fields = new Map<string, SearchFields>();
/** Kept while the page is open, so coming back from a song finds the same results. */
let query = '';

export function coverArt(id: string): HTMLElement {
  const img = h('img', { class: 'nx-jk', alt: '', loading: 'lazy' });
  const cover = store.index.get(id)?.cover;
  if (cover) setCoverSrc(img, cover);
  return h('span', { class: 'nx-case' }, img);
}

function grid(songs: SongEntry[]): HTMLElement {
  const counts = songs.map(() => h('span', { class: 'lr-got' }, '\u00a0'));
  // The words are a big file, so the covers don't wait for them.
  studyData().then(() => songs.forEach(({ id }, i) => {
    const { known, of } = progress(id);
    counts[i].textContent = known ? `${known} of ${of} words` : `${of} words`;
  }), () => {});
  return h('div', { class: 'lr-songs', pointerleave: () => tintPage(null) }, ...songs.map(({ id, group, singers }, i) =>
    h('a', { class: 'lr-song', href: `#${id}`, pointerenter: () => tintPage(id) }, coverArt(id), h('b', {}, titleOf(id)), faces(group, singers), counts[i])));
}

/** A grid that grows by the page. */
function paged(songs: SongEntry[], size: number, step = size): HTMLElement {
  const box = h('div', {}, grid(songs.slice(0, size)));
  const rest = songs.length - size;
  if (rest > 0) {
    const more = button('nx-pill lr-more', rest <= step ? `Show the other ${rest}` : `Show ${step} more`, () => {
      const next = paged(songs.slice(size), step);
      more.replaceWith(next);
      next.querySelector('a')?.focus({ preventScroll: true });
    });
    box.append(more);
  }
  return box;
}

const entries = (ids: string[]): SongEntry[] => ids.flatMap((id) => store.list.find((s) => s.id === id) ?? []);

/** A handful to go on with: what they started, else the first in the list. */
export const someSongs = (): HTMLElement => grid(entries([...new Set([...started(), ...store.list.map((s) => s.id)])]).slice(0, 5));

const sectionOf = (s: SongEntry): string => parentGroupOf(s.group) ?? s.group;

function groupsHere(): string[] {
  const rank = [...new Set([...GROUP_ORDER, ...getAllGroups().map((g) => g.slug)])];
  return [...new Set(store.list.map(sectionOf))].sort((a, b) => rank.indexOf(a) - rank.indexOf(b));
}

function list(filter: string): HTMLElement[] {
  if (query.trim()) {
    const menu = store.list.flatMap((s) => store.index.get(s.id) ?? []);
    const found = entries(rankSongs(menu, query, undefined, fields).map((r) => r.song.id));
    return [found.length ? paged(found, PER_PAGE) : h('p', { class: 'lr-lead' }, 'No song here has that title.')];
  }
  if (filter === 'started') {
    const mine = entries(started());
    return [mine.length ? paged(mine, PER_PAGE) : h('p', { class: 'lr-lead' }, 'Songs you open show up here.')];
  }
  if (groupsHere().includes(filter)) return [paged(store.list.filter((s) => sectionOf(s) === filter), PER_PAGE)];
  const mine = entries(started()).slice(0, 5);
  return [
    ...(mine.length ? [h('section', {}, h('h2', {}, 'Started'), grid(mine))] : []),
    ...groupsHere().map((g) => {
      const songs = store.list.filter((s) => sectionOf(s) === g);
      return h('section', {}, h('h2', {}, groupLabel(g)), grid(songs.slice(0, PER_GROUP)),
        songs.length > PER_GROUP && h('a', { class: 'nx-pill lr-more', href: `#songs/${g}` }, `See all ${songs.length}`));
    }),
  ];
}

export function home(main: HTMLElement, filter = ''): void {
  tintPage(null);
  const due = dueCards(store.cards, today()).length;
  const last = started()[0];
  const long = store.list.length > FEW;
  const songs = h('div', { class: 'lr-list' });
  const pick = groupsHere().includes(filter) || filter === 'started' ? filter : '';
  const tabs: [string, string][] = [['', 'All'], ['started', 'Started'], ...groupsHere().map((g): [string, string] => [g, groupLabel(g)])];
  const nav = h('nav', { class: 'lr-filter', 'aria-label': 'Songs' }, ...tabs.map(([key, label]) =>
    h('a', { class: 'nx-pill', href: key ? `#songs/${key}` : '#', 'aria-current': key === pick ? 'page' : undefined, click: () => { query = ''; } }, label)));
  const search = h('input', { type: 'search', class: 'lr-search', placeholder: 'Find a song', 'aria-label': 'Find a song', autocomplete: 'off', value: query,
    input: (e: Event) => { query = (e.target as HTMLInputElement).value; draw(); } });
  const draw = (): void => {
    nav.classList.toggle('off', !!query.trim());
    songs.replaceChildren(...(long ? list(pick) : [grid(store.list)]));
  };
  draw();
  main.replaceChildren(
    h('div', { class: 'lr-hero' }, h('h1', {}, 'Learn from the songs'), h('div', { class: 'lr-tools' },
      due > 0 && h('a', { class: 'nx-go', href: '#cards' }, `Review ${due} ${due === 1 ? 'card' : 'cards'}`),
      last && h('a', { class: due ? 'nx-pill' : 'nx-go', href: `#${last}` }, h('span', {}, `Carry on with ${titleOf(last)}`)))),
    ...[wonPictures()].filter((x) => x !== null),
    ...(long ? [h('div', { class: 'lr-find' }, search, nav)] : []),
    songs,
  );
}
