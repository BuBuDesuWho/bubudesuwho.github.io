import './learn.css';
import { hasFresh, loadAlbum, singerName } from '../album';
import { loadIndex } from '../config';
import { setBarContent } from '../nx/bar';
import { setPageGroup } from '../nx/page-base';
import { tintPage } from '../nx/tint';
import { initThemeToggle } from '../ui-about';
import type { MenuSong } from '../types';
import { claim, loadPrizes } from './album';
import { cardsPage } from './cards';
import { h } from './dom';
import { domeOpened, domePage } from './dome';
import { gapTab } from './gap';
import { coverArt, home } from './home';
import { linesTab, type Keys } from './lines';
import { dueCards } from './logic';
import { singerFace, warmPictures } from './singers';
import { initSound, quiet, setDeck } from './sound';
import { getSong, json, loadSaved, onCards, onProgress, openedSong, store, studyData, titleOf, today } from './store';
import { closeWord, setColumn } from './word';
import { wordsTab } from './words';

// learn.html: a few songs with every line explained, for learning Japanese from
// them. Unlisted: no page links here. Its data comes from scripts/learn-build.py.

type Tab = 'lines' | 'words' | 'gap';
const TABS: [Tab, string][] = [['lines', 'Lines'], ['words', 'Words'], ['gap', 'Fill the gap']];

const main = document.getElementById('learn')!;
const sheet = document.getElementById('learn-word')!;
let keys: Keys | null = null;

function drawBar(): void {
  const due = dueCards(store.cards, today()).length;
  const here = location.hash;
  setBarContent(
    h('a', { class: 'nx-pill', href: '#', 'aria-current': here.length < 2 || here.startsWith('#songs') ? 'page' : undefined }, 'Learn'),
    h('a', { class: 'nx-pill', href: '#cards', 'aria-current': here === '#cards' ? 'page' : undefined }, due ? `Cards (${due})` : 'Cards'),
    h('a', { class: 'nx-pill', href: 'album.html' }, 'Album'),
    ...(domeOpened() ? [h('a', { class: 'nx-pill', href: '#dome', 'aria-current': here.startsWith('#dome') ? 'page' : undefined }, 'Dome')] : []),
  );
}

async function songPage(id: string, tab: Tab, wanted?: string): Promise<void> {
  const [song] = await Promise.all([getSong(id), studyData()]);
  if (route().id !== id || route().tab !== tab) return;
  tintPage(id);
  const singers = store.list.find((s) => s.id === id)!.singers;
  openedSong(id);
  warmPictures(id, singers);
  const crew = singers.map((s) => h('li', { 'data-singer': s }, singerFace(song.group, s), h('span', {}, singerName(song.group, s))));
  /** Dim everyone but whoever is singing; null brings them all back. */
  const cast = (ids: number[] | null): void => crew.forEach((el, i) => el.classList.toggle('rest', !!ids?.length && !ids.includes(singers[i])));
  const stage = h('section', { class: 'lr-stage' });
  const column = h('aside', { class: 'lr-col', 'aria-label': 'Words' });
  const dock = h('div', { class: 'lr-dock' });
  main.replaceChildren(h('div', { class: `lr-app ${tab}` },
    h('header', { class: 'lr-side' }, coverArt(id), h('h1', {}, titleOf(id)),
      h('nav', { class: 'lr-seg', 'aria-label': 'Ways to study' }, ...TABS.map(([t, label]) =>
        h('a', { href: t === 'lines' ? `#${id}` : `#${id}/${t}`, 'aria-current': t === tab ? 'page' : undefined }, label))),
      h('ul', { class: 'lr-crew' }, ...crew),
      // A solo has no singers to guess, so the quiz doesn't have it.
      !store.index.get(id)?.hidden && h('a', { class: 'lr-link', href: `play.html#${id}` }, 'Play the singer quiz')),
    stage, tab !== 'gap' && column, tab === 'lines' && dock));
  if (tab === 'words') wordsTab(stage, column, song, wanted);
  else if (tab === 'gap') keys = gapTab(stage, song);
  else keys = linesTab(stage, column, dock, cast, song);
}

function failed(err: unknown): void {
  console.error(err);
  main.replaceChildren(h('p', { class: 'lr-lead' }, "Couldn't load this. Check your connection and reload the page."));
}

function route(): { id: string; tab: Tab; word?: string } {
  const [id, tab, word] = location.hash.slice(1).split('/');
  return { id, tab: tab === 'words' || tab === 'gap' ? tab : 'lines', word: word && decodeURIComponent(word) };
}

function show(): void {
  closeWord(false);
  quiet();
  setDeck(null);
  setColumn(null);
  keys = null;
  drawBar();
  const { id, tab, word } = route();
  window.scrollTo(0, 0);
  setPageGroup(null);
  const group = location.hash.split('/')[1] ?? '';
  if (id === 'cards') studyData().then(() => { if (location.hash === '#cards') keys = cardsPage(failed); }).catch(failed);
  else if (id === 'dome') { domePage(main, group); drawBar(); }
  else if (id === 'album') location.replace(`album.html#${location.hash.slice(7)}`);
  else if (store.list.some((s) => s.id === id)) songPage(id, tab, word).catch(failed);
  else home(main, id === 'songs' ? group : '');
}

function onKey(e: KeyboardEvent): void {
  if (!keys || e.metaKey || e.ctrlKey || e.altKey || e.repeat && e.key === ' ') return;
  const control = (e.target as Element | null)?.closest?.('button, a, input');
  if (control?.matches('input') && e.key.startsWith('Arrow')) return;
  if (control && (e.key === 'Enter' || (e.key === ' ' && control.matches(':focus-visible')))) return;
  if (keys(e.key.toLowerCase())) e.preventDefault();
}

export async function initLearnPage(): Promise<void> {
  initThemeToggle();
  loadSaved();
  onCards(drawBar);
  initSound();
  try {
    let menu: MenuSong[];
    // Asked for now so they're on their way, but the song list shows without them.
    studyData().catch(() => {});
    [menu, store.list] = await Promise.all([loadIndex(), json<typeof store.list>('songs.json')]);
    store.index = new Map(menu.map((s) => [s.id, s]));
  } catch (err) { failed(err); return; }
  addEventListener('hashchange', show);
  addEventListener('keydown', onKey);
  // Back from the album, where they may have changed what everybody wears.
  addEventListener('pageshow', (e) => { if (e.persisted) { loadAlbum(); show(); } });
  // A mouse click doesn't move focus to a button: Space would then press it again instead of pausing.
  for (const el of [main, sheet]) el.addEventListener('mousedown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
  loadPrizes();
  onProgress(claim);
  // What they already knew counts too.
  studyData().then(() => { claim(); if (location.hash.length < 2 && hasFresh()) show(); }, () => {});
  show();
}
