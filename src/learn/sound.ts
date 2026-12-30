import { contentUrl, loadSongById } from '../config';
import { audioSources } from '../game';
import { AUDIO_FAILED, showNotice } from '../notice';
import { ICON } from '../nx/icons';
import * as player from '../player';
import { prefs } from '../prefs';
import { button } from './dom';
import type { LearnLine, Word } from './logic';
import { RATES, saveView, store } from './store';

/** Singers run a little over the marked end of a line. */
export const TAIL = 0.15;

/** The Lines tab's player, while that tab is open. */
export interface Deck { tick(time: number): void; settle(): void; resume(): void; ended(): void }

let deck: Deck | null = null;
let loaded: string | null = null;
let clip: { to: number; from: number; button: HTMLElement | null } | null = null;
const voice = new Audio();

export const getDeck = (): Deck | null => deck;
export const setDeck = (d: Deck | null): void => { deck = d; };
export const isLoaded = (id: string): boolean => loaded === id;

function mark(b: HTMLElement | null, on: boolean): void {
  if (!b) return;
  b.classList.toggle('on', on);
  b.innerHTML = on ? ICON.pause : ICON.play;
}

export function quiet(): void {
  mark(clip?.button ?? null, false);
  clip = null;
  if (player.isPlaying()) player.pause();
  voice.pause();
  deck?.settle();
}

export async function ready(id: string): Promise<boolean> {
  if (loaded === id) return true;
  const song = await loadSongById(id);
  if (!song) { showNotice(AUDIO_FAILED); return false; }
  if (loaded === id) return true;
  const src = audioSources(song);
  player.loadSong(src.ogg, src.m4a, src.fallback);
  loaded = id;
  return true;
}

export const hushVoice = (): void => voice.pause();

/** Sing one line. Pressing its button again stops it. */
export async function sing(id: string, line: LearnLine, from: HTMLElement | null): Promise<void> {
  const again = !!from && clip?.button === from;
  quiet();
  if (again) return;
  const mine = clip = { from: line.at[0], to: line.at[1] + TAIL, button: from };
  mark(from, true);
  if (!await ready(id) || clip !== mine) { mark(from, false); return; }
  player.setRate(store.view.rate);
  player.play(mine.from);
}

function onTick(time: number): void {
  if (deck) { deck.tick(time); return; }
  // The first ticks after a seek can still report the old place.
  if (!clip || !player.isPlaying() || time < clip.from - 0.5 || time < clip.to) return;
  quiet();
}

export function say(word: Word): void {
  if (!word.a) return;
  quiet();
  voice.src = contentUrl(`learn-data/audio/${word.a}.mp3`);
  voice.volume = Math.min(1, prefs.volume.get() * 2);
  voice.play().catch(() => {});
}

export function initSound(): void {
  player.initPlayer({
    onTick,
    onEnd: () => { quiet(); deck?.ended(); },
    onError: () => { quiet(); loaded = null; showNotice(AUDIO_FAILED); },
  });
  player.setVolume(prefs.volume.get());
}

export const rateLabel = (): string => (store.view.rate === 1 ? 'Full speed' : store.view.rate === 0.75 ? '¾ speed' : 'Half speed');

export function rateButton(): HTMLButtonElement {
  const b = button('nx-pill lr-rate', rateLabel(), () => {
    store.view.rate = RATES[(RATES.indexOf(store.view.rate) + 1) % RATES.length];
    player.setRate(store.view.rate);
    saveView();
    b.textContent = rateLabel();
  }, { title: 'Playback speed (S)' });
  return b;
}
