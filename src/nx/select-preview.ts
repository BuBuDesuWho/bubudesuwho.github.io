import type { Song } from '../types';
import { audioSources } from '../game';
import * as player from '../player';
import { previewStart } from './select-logic';

// Song select's own clip player. The game's player belongs to the loaded song,
// and loading another into it would drop that song's place.

const LENGTH_S = 14;
const FADE_S = 0.6;

let audio: HTMLAudioElement | null = null;
let from = 0;
/** The cut clips carry their own fades; only the full-file fallback is faded here. */
let fadeHere = false;
let frame = 0;

/** A song's ready-cut preview: the same clip as its own small file, faded in and out (scripts/make-previews.mjs). */
export const previewFile = (path: string): string => path.replace(/\.(ogg|m4a)$/, '.pv3.$1');

// Every frame, not on timeupdate (about 4 a second), which steps the volume audibly.
// iOS ignores element volume, which is why the clips have the fade baked in.
function tick(): void {
  frame = 0;
  if (!audio || audio.paused) return;
  const into = audio.currentTime - from;
  if (into >= LENGTH_S) { audio.pause(); return; }
  const level = fadeHere ? Math.min(1, Math.max(0, Math.min(into / FADE_S, (LENGTH_S - into) / FADE_S))) : 1;
  audio.volume = player.getVolume() * level;
  frame = requestAnimationFrame(tick);
}

export function playPreview(song: Song): void {
  if (!audio) {
    audio = new Audio();
    audio.addEventListener('playing', () => { if (!frame) frame = requestAnimationFrame(tick); });
  }
  const clip = audio;
  const { ogg, m4a } = audioSources(song);
  const full = clip.canPlayType('audio/ogg; codecs="opus"') ? ogg : m4a;
  // The cut file starts at the preview point; without one, seek into the full song.
  const play = (src: string, at: number, fade: boolean) => {
    from = at;
    fadeHere = fade;
    clip.src = src;
    clip.volume = fade ? 0 : player.getVolume();
    clip.onloadedmetadata = at ? () => { clip.currentTime = at; } : null;
    // Refused before the first tap, or the file is missing: select works without sound.
    clip.play().catch(() => {});
  };
  clip.onerror = () => {
    clip.onerror = null;
    if (clip.src.endsWith(previewFile(full).split('/').pop()!)) play(full, previewStart(song), true);
  };
  play(previewFile(full), 0, false);
}

export function stopPreview(): void {
  if (!audio) return;
  audio.onloadedmetadata = null;
  audio.onerror = null;
  audio.pause();
  cancelAnimationFrame(frame);
  frame = 0;
}
