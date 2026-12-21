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

/** A song's ready-cut preview: the same clip, as its own small file (scripts/make-previews.mjs). */
export const previewFile = (path: string): string => path.replace(/\.(ogg|m4a)$/, '.preview.$1');

export function playPreview(song: Song): void {
  if (!audio) {
    audio = new Audio();
    audio.addEventListener('timeupdate', fade);
  }
  const clip = audio;
  const { ogg, m4a } = audioSources(song);
  const full = clip.canPlayType('audio/ogg; codecs="opus"') ? ogg : m4a;
  // The cut file starts at the preview point; without one, seek into the full song.
  const play = (src: string, at: number) => {
    from = at;
    clip.src = src;
    clip.volume = player.getVolume() * 0.05;
    clip.onloadedmetadata = at ? () => { clip.currentTime = at; } : null;
    // Refused before the first tap, or the file is missing: select works without sound.
    clip.play().catch(() => {});
  };
  clip.onerror = () => {
    clip.onerror = null;
    if (clip.src.endsWith(previewFile(full).split('/').pop()!)) play(full, previewStart(song));
  };
  play(previewFile(full), 0);
}

export function stopPreview(): void {
  if (!audio) return;
  audio.onloadedmetadata = null;
  audio.onerror = null;
  audio.pause();
}
