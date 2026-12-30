import type { MenuSong, Song } from '../types';
import * as player from '../player';
import { songPageTitle, state } from '../game-state';
import { onUiMode, uiMode } from '../ui-mode';
import { setMenuGroup } from '../ui-menu';
import { setBarContent } from './bar';
import { setGroupPress } from './menu';
import { mountPlay, type KeyResult, type PlayHooks, type PlayView } from './play';
import { mountSelect, type SelectView } from './select';

// play.html in the new look is two screens over one page: song select while the
// address has no song, the lyric sheet once it has one. Classic always has a
// song, so it's loaded on the way over if select hadn't opened one yet.

export interface PlayPageHooks extends PlayHooks {
  /** Load a song into the shared game state and classic's board. */
  load: (id: string) => Promise<void>;
}

let select: SelectView | null = null;
let play: PlayView | null = null;
let hooks: PlayPageHooks;
let catalog: MenuSong[] = [];
/** A song put in the address only because classic needs one. Until it's played,
 *  coming back means going back to song select. */
let lent: string | null = null;
const selectTitle = document.title;

const songInAddress = () => location.hash.slice(1).split('?')[0];

/** Which new-look screen is up; null in classic. Page shortcuts check this. */
export function nxScreen(): 'select' | 'play' | null {
  if (uiMode() === 'classic') return null;
  return songInAddress() ? 'play' : 'select';
}

function screenRoot(id: string): HTMLElement {
  const el = document.createElement('div');
  el.id = id;
  el.className = 'nx-app nx-only';
  el.hidden = true;
  document.getElementById('nx-bar')!.after(el);
  return el;
}

/** A group picked from the menu over an open song. Its list mustn't open on that song, which would bring the old group back. */
let picking = false;
function toGroup(slug: string): void {
  setMenuGroup(slug);
  picking = true;
  location.hash = '';
}

/** Show the screen the address asks for, song select opening on `focus`. */
export function route(focus = state.song?.id): void {
  const screen = nxScreen();
  if (screen !== 'select') select?.hide();
  if (screen !== 'play') play?.hide();
  setBarContent();
  setGroupPress(screen === 'play' ? toGroup : select?.pickGroup ?? null);
  if (screen === 'select') {
    if (player.isPlaying()) player.pause();
    hooks.syncPlayPause();
    select?.show(picking ? undefined : focus);
    picking = false;
  } else if (screen === 'play') {
    const id = songInAddress();
    play?.awaitSong(state.song?.id === id ? null : catalog.find((s) => s.id === id) ?? null);
    play?.show();
  }
  if (screen === 'select') document.title = selectTitle;
  else if (state.song) document.title = songPageTitle(state.song);
}

export function initNxPlayPage(songs: MenuSong[], h: PlayPageHooks): void {
  hooks = h;
  catalog = songs;
  select = mountSelect(screenRoot('nx-select'), songs, (id) => { location.hash = id; });
  play = mountPlay(screenRoot('nx-play'), h);
  onUiMode((mode) => {
    if (mode === 'classic' && !songInAddress()) {
      const id = select?.focused() ?? state.song?.id ?? songs[0].id;
      history.replaceState(null, '', `#${id}`);
      lent = id;
      if (state.song?.id !== id) void h.load(id);
    } else if (mode === 'new' && lent) {
      const back = songInAddress() === lent && !player.isPlaying() && player.getCurrentTime() === 0 ? lent : null;
      lent = null;
      if (back) {
        history.replaceState(null, '', location.pathname + location.search);
        route(back);
        return;
      }
    }
    route();
  });
  route();
}

export const nxKey = (e: KeyboardEvent): KeyResult => play?.onKey(e) ?? 'no';
export const nxSongLoaded = (song: Song): void => play?.onSong(song);
export const nxTick = (time: number, duration: number): void => {
  if (nxScreen() === 'play') play?.onTick(time, duration);
};
/** True when the new look handled the end of the song itself. */
export const nxSongEnd = (): boolean => nxScreen() === 'play' && !!play?.onEnd();
