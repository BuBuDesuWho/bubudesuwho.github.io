import { seedFromString } from './bubudle-daily';
import { contentUrl } from './config';

// The clip strip: a row of bars filled in as the clip plays, with the bars at the
// playhead bouncing. The bars are the clip's real loudness, from the song's
// envelope (scripts/make-envelopes.mjs: ten readings a second). Until it loads,
// or for a song without one, they're a made-up shape seeded from the board,
// never the song. The strip is also a slider: press or drag on it, or use the
// arrow keys, to play from that point of the clip.

export const STRIP_BARS = 44;

/** Bar heights from 0.18 to 1: a few overlapping waves, so neighbours look related. */
export function barHeights(seed: string, n = STRIP_BARS): number[] {
  const s = seedFromString(seed);
  const p = [(s % 997) / 997, ((s >>> 10) % 991) / 991, ((s >>> 20) % 983) / 983].map((v) => v * Math.PI * 2);
  return Array.from({ length: n }, (_, i) => {
    const x = i / n;
    const wave = 0.5 * Math.sin(x * 9 + p[0]) + 0.3 * Math.sin(x * 23 + p[1]) + 0.2 * Math.sin(x * 51 + p[2]);
    const jitter = (seedFromString(`${seed}|${i}`) % 1000) / 1000;
    return Math.round((0.18 + 0.82 * Math.min(1, Math.max(0, 0.55 + 0.4 * wave + 0.25 * (jitter - 0.5)))) * 100) / 100;
  });
}

const PER_SECOND = 10;
/** Shortest bar, so silence still shows as a row of stubs. */
const FLOOR = 0.08;

/** Bar heights for the clip from `start` for `seconds`: each bar the loudest reading in its slice, past the song's end flat. */
export function clipLevels(envelope: Uint8Array, start: number, seconds: number, n = STRIP_BARS): number[] {
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((start + (i * seconds) / n) * PER_SECOND);
    const to = Math.max(from + 1, Math.floor((start + ((i + 1) * seconds) / n) * PER_SECOND));
    let peak = 0;
    for (let j = from; j < to && j < envelope.length; j++) peak = Math.max(peak, envelope[j]);
    // A gentle curve lifts the quiet parts, as the ear hears them.
    return Math.round((FLOOR + (1 - FLOOR) * Math.sqrt(peak / 255)) * 100) / 100;
  });
}

const envelopes = new Map<string, Promise<Uint8Array | null>>();

/** A song's envelope, or null when it has none (a new song, or offline). */
export function loadEnvelope(id: string): Promise<Uint8Array | null> {
  let p = envelopes.get(id);
  if (!p) {
    p = fetch(contentUrl(`songs/envelopes/${id}.txt`))
      .then((r) => (r.ok ? r.text() : null))
      .then((b64) => (b64 ? Uint8Array.from(atob(b64.trim()), (c) => c.charCodeAt(0)) : null))
      .catch(() => null);
    envelopes.set(id, p);
  }
  return p;
}

export interface Strip {
  draw(seed: string): void;
  levels(heights: number[]): void;
  progress(fraction: number): void;
  playing(on: boolean): void;
}

/** `onSeek` gets the fraction of the clip (0–1) the player pressed, dragged or stepped to; `clipSeconds` is the current clip's length. */
export function mountStrip(host: HTMLElement, onSeek: (fraction: number) => void, clipSeconds: () => number): Strip {
  const bars = Array.from({ length: STRIP_BARS }, () => {
    const b = document.createElement('span');
    b.className = 'sg-wbar';
    return b;
  });
  host.replaceChildren(...bars);
  host.setAttribute('role', 'slider');
  host.setAttribute('aria-label', 'Clip position');
  host.setAttribute('aria-valuemin', '0');
  host.tabIndex = 0;
  let lit = -1;
  let at = 0;

  const show = (fraction: number) => {
    const seconds = clipSeconds();
    at = Math.min(1, Math.max(0, fraction));
    host.setAttribute('aria-valuemax', String(seconds));
    host.setAttribute('aria-valuenow', String(Math.round(at * seconds)));
    host.setAttribute('aria-valuetext', `${Math.round(at * seconds)} of ${seconds} seconds`);
    const upTo = Math.round(at * STRIP_BARS) - 1;
    if (upTo === lit) return;
    lit = upTo;
    bars.forEach((b, i) => {
      b.classList.toggle('sg-wbar-on', i <= upTo);
      b.classList.toggle('sg-wbar-head', i > upTo - 3 && i <= upTo);
    });
  };
  const fractionAt = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    return (e.clientX - r.left) / r.width;
  };

  // Dragging shows where it'll play from; letting go plays from there.
  let dragging = false;
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    host.setPointerCapture(e.pointerId);
    host.classList.add('sg-scrubbing');
    show(fractionAt(e));
    e.preventDefault();
  });
  host.addEventListener('pointermove', (e) => { if (dragging) show(fractionAt(e)); });
  const release = (e: PointerEvent, seek: boolean) => {
    if (!dragging) return;
    dragging = false;
    host.classList.remove('sg-scrubbing');
    if (seek) onSeek(Math.min(0.99, Math.max(0, fractionAt(e))));
  };
  host.addEventListener('pointerup', (e) => release(e, true));
  host.addEventListener('pointercancel', (e) => release(e, false));
  host.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (e.key === 'Home') onSeek(0);
    else if (step) onSeek(Math.min(0.99, Math.max(0, at + step / clipSeconds())));
    else return;
    e.preventDefault();
  });

  const set = (heights: number[]) => heights.forEach((h, i) => bars[i].style.setProperty('--h', String(h)));
  return {
    draw(seed) { set(barHeights(seed)); },
    levels(heights) { set(heights); },
    progress(fraction) { if (!dragging) show(fraction); },
    playing(on) { host.classList.toggle('sg-wave-live', on); },
  };
}
