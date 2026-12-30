import './home.css';
import type { MenuSong } from '../types';
import { buildProgress, recentSongIds, type SongProgress } from '../menu-discovery';
import { getSongTitle } from '../game-state';
import { loadHistory, setStorage } from '../storage';
import { whenThemesReady } from '../song-theme';
import { menuGroups } from '../ui-menu';
import { setCoverSrc } from '../thumbs';
import { getFavorite } from '../favorite';
import { faceClass } from '../front-girls';
import { colourVars, tintPage } from './tint';

// The new look's front page: a few CDs to carry on with, the groups and
// today's Bubudle. The about text stays in index.html, below this.

const KPOP = import.meta.env.VITE_APP_MODE === 'kpop';
/** One row of covers. Every other song is a press away on song select. */
const SHELF = 4;
/** At most this many unfinished songs, so there's always something new beside them. */
const CARRY_ON = 3;
/** Well known, with lyrics, and mostly one voice at a time: one from each group. */
const STARTERS = ['natsuiro-egao-de-12jump', 'koiaqua', 'tokimeki-runners', 'start-true-dreams'];

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** What goes on the shelf. A new player gets the starters; after that it's
 *  unfinished songs, latest first (ones only met in Bubudle don't count), then songs not played yet, a mix that changes
 *  daily and takes turns between groups. */
export function shelfSongs(
  songs: MenuSong[], progress: Map<string, SongProgress>, recent: string[], day: string, starters: string[] = STARTERS,
): { carryOn: MenuSong[]; fresh: MenuSong[] } {
  const byId = new Map(songs.map((s) => [s.id, s]));
  const known = (ids: string[]) => ids.map((id) => byId.get(id)).filter((s): s is MenuSong => !!s);
  const carryOn = known(recent).filter((s) => progress.get(s.id)?.mastered === false).slice(0, CARRY_ON);
  const turns = new Map<string, number>();
  const mix = songs
    .filter((s) => !progress.has(s.id) && s.hasLyrics)
    .sort((a, b) => hash(a.id + day) - hash(b.id + day))
    .map((song) => {
      const group = song.menu ?? song.group;
      const turn = turns.get(group) ?? 0;
      turns.set(group, turn + 1);
      return { song, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .map((x) => x.song);
  const first = progress.size ? [] : known(starters);
  const fresh = [...first, ...mix.filter((s) => !first.includes(s))].slice(0, SHELF - carryOn.length);
  return { carryOn, fresh };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

function lamp(p: SongProgress | undefined): HTMLElement {
  const l = el('span', `nx-lamp${p?.mastered ? ' full' : ''}`);
  l.style.setProperty('--p', String(p?.best ?? 0));
  return l;
}

function cover(song: MenuSong, cls: string): HTMLImageElement {
  const img = el('img', cls);
  img.alt = '';
  img.decoding = 'async';
  if (song.cover) setCoverSrc(img, song.cover);
  return img;
}

function disc(song: MenuSong, p: SongProgress | undefined): HTMLAnchorElement {
  const a = el('a', 'cd');
  a.href = `play.html#${song.id}`;
  a.dataset.id = song.id;
  const title = getSongTitle(song);
  const box = el('span', 'nx-case');
  box.append(cover(song, 'nx-jk'));
  const note = el('span', 'note');
  if (p) note.append(lamp(p), `Mastery ${p.best}%`);
  else note.textContent = groupName(song);
  a.append(box, el('span', 't', title), note);
  return a;
}

const groupName = (song: MenuSong) => menuGroups().find((g) => g.slug === (song.menu ?? song.group))?.name ?? '';

function row(heading: string, songs: MenuSong[], progress: Map<string, SongProgress>): HTMLElement {
  const box = el('section', 'row-of');
  box.style.setProperty('--n', String(songs.length));
  const cds = el('div', 'cds');
  cds.append(...songs.map((s) => disc(s, progress.get(s.id))));
  box.append(el('h2', 'shelf-h', heading), cds);
  return box;
}

function groupCard(slug: string, name: string, icon: string, songs: MenuSong[], progress: Map<string, SongProgress>): HTMLAnchorElement {
  const a = el('a', 'gcard');
  a.href = 'play.html';
  a.classList.add(`g-${slug}`);
  a.dataset.group = slug;
  a.addEventListener('click', () => setStorage('group', slug));
  const logo = el('img');
  logo.alt = name;
  logo.onerror = () => logo.replaceWith(el('b', 'gname', name));
  logo.src = icon;
  const bars = el('span', 'mini');
  bars.setAttribute('aria-hidden', 'true');
  bars.append(...songs.map((s) => {
    const best = progress.get(s.id)?.best ?? 0;
    const i = el('i', best ? '' : 'un');
    i.style.height = `${best ? 20 + best * 0.8 : 10}%`;
    return i;
  }));
  const done = songs.filter((s) => progress.get(s.id)?.mastered).length;
  const count = el('span', '', done ? `${done} of ${songs.length} mastered` : `${songs.length} songs`);
  if (KPOP) {
    a.append(logo, ...(progress.size ? [bars] : []), count);
    return a;
  }
  const top = el('span', 'top');
  const band = el('span', 'band');
  top.append(logo, el('span', 'crowd'));
  band.append(count, ...(progress.size ? [bars] : []));
  a.classList.add('girls');
  a.append(top, band);
  return a;
}

/** Stand each group's girls on its card, in pictures this person already has. */
async function fillCards(cards: HTMLElement): Promise<void> {
  const { groupFront, loadAlbum, ownPicture, pictureUrl } = await import('../album');
  loadAlbum();
  const fav = getFavorite();
  for (const card of cards.querySelectorAll<HTMLElement>('.girls')) {
    const group = card.dataset.group!;
    card.querySelector('.crowd')!.append(...groupFront(group, fav?.group === group ? fav.id : undefined).map((id) => {
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      const pic = ownPicture(group, id)!;
      img.className = faceClass(pic);
      img.src = pictureUrl(group, pic);
      return img;
    }));
  }
}

export function mountHome(all: MenuSong[]): void {
  // Only groups with a button: WUG is an easter egg until it's been found.
  const menu = menuGroups();
  const slugs = new Set<string>(menu.map((g) => g.slug));
  const songs = all.filter((s) => !s.hidden && slugs.has(s.menu ?? s.group));
  const hist = loadHistory();
  const progress = buildProgress(hist, all);
  // More than fit, since the mastered ones among them drop out.
  const { carryOn, fresh } = shelfSongs(songs.filter((s) => s.cover), progress, recentSongIds(hist, all, 40), new Date().toDateString());

  const root = el('div', 'nx-home nx-only');
  const hero = el('div', 'hero');
  const words = el('div');
  words.append(el('h1', '', KPOP ? 'Whoranghae' : 'BubuDesuWho'),
    el('p', '', `Play a ${KPOP ? 'K-pop' : 'Love Live!'} song. Name who sings each line.`));
  const acts = el('div', 'acts');
  const pick = el('a', 'nx-go', 'Pick a song');
  pick.href = 'play.html';
  const daily = el('a', 'nx-pill', "Today's Bubudle");
  daily.href = 'bubudle.html?mode=daily';
  acts.append(pick, daily);
  if (!KPOP) {
    const songGuess = el('a', 'nx-pill', "Today's Utadle");
    songGuess.href = 'utadle.html';
    const versus = el('a', 'nx-pill', 'Play a friend');
    versus.href = 'versus.html';
    acts.append(songGuess, versus);
  }
  hero.append(words, acts);

  const shelf = el('div', 'shelf');
  if (carryOn.length) shelf.append(row('Pick up where you left off', carryOn, progress));
  if (fresh.length) shelf.append(row(progress.size ? 'Something new' : 'Good songs to start with', fresh, progress));
  const light = (a: HTMLElement | null) => { if (a) tintPage(a.dataset.id!); };
  shelf.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'mouse') light((e.target as Element).closest('a'));
  });
  shelf.addEventListener('focusin', (e) => light((e.target as Element).closest('a')));

  const groups = el('div', 'groups');
  for (const g of menu) {
    const own = songs.filter((s) => (s.menu ?? s.group) === g.slug);
    if (own.length) groups.append(groupCard(g.slug, g.name, g.icon, own, progress));
  }

  if (!KPOP) fillCards(groups).catch(console.error);

  root.append(hero, shelf, groups);
  document.getElementById('nx-bar')!.after(root);
  light(shelf.querySelector('a'));
  whenThemesReady(() => shelf.querySelectorAll<HTMLElement>('a').forEach((a) => {
    a.style.cssText = colourVars(a.dataset.id!);
  }));

  // The page above the about text has only just appeared, so the browser's own
  // jump to #about landed short.
  if (location.hash === '#about') document.getElementById('about')?.scrollIntoView();
}
