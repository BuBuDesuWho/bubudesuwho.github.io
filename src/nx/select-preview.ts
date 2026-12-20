import type { Song } from '../types';
import { audioSources } from '../game';
import * as player from '../player';
import { previewStart } from './select-logic';

// Song select's own clip player. The game's player belongs to the loaded song,
// and loading another into it would drop that song's place.

const LENGTH_S = 14;
const FADE_S = 1.2;

let audio: HTMLAudioElement | null = null;
let from = 0;

function fade(): void {
  if (!audio) return;
  const into = audio.currentTime - from;
  if (into >= LENGTH_S) { audio.pause(); return; }
  const level = Math.min(1, Math.max(0, Math.min(into / FADE_S, (LENGTH_S - into) / FADE_S)));
  audio.volume = player.getVolume() * Math.max(0.05, level);
}

export function playPreview(song: Song): void {
  if (!audio) {
    audio = new Audio();
    audio.addEventListener('timeupdate', fade);
  }
  const clip = audio;
  const { ogg, m4a } = audioSources(song);
  from = previewStart(song);
  clip.src = clip.canPlayType('audio/ogg; codecs="opus"') ? ogg : m4a;
  clip.volume = player.getVolume() * 0.05;
  clip.onloadedmetadata = () => { clip.currentTime = from; };
  // Refused before the first tap, or the file is missing: select works without sound.
  clip.play().catch(() => {});
}

export function stopPreview(): void {
  if (!audio) return;
  audio.onloadedmetadata = null;
  audio.pause();
}
