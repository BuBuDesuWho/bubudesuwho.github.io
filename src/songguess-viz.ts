import { seedFromString } from './bubudle-daily';

// The clip strip: a row of bars shaped like a waveform, filled in as the clip
// plays, with the bars at the playhead bouncing. The shape comes from a seed,
// not the audio: Howler's html5 element has no crossOrigin, and wiring it to
// an analyser without CORS plays silence. Seed it from the day, never the
// song, so the shape gives nothing away.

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

export interface Strip {
  draw(seed: string): void;
  progress(fraction: number): void;
  playing(on: boolean): void;
}

export function mountStrip(host: HTMLElement): Strip {
  const bars = Array.from({ length: STRIP_BARS }, () => {
    const b = document.createElement('span');
    b.className = 'sg-wbar';
    return b;
  });
  host.replaceChildren(...bars);
  host.setAttribute('aria-hidden', 'true');
  let lit = -1;
  return {
    draw(seed) {
      barHeights(seed).forEach((h, i) => bars[i].style.setProperty('--h', String(h)));
    },
    progress(fraction) {
      const upTo = Math.round(Math.min(1, Math.max(0, fraction)) * STRIP_BARS) - 1;
      if (upTo === lit) return;
      lit = upTo;
      bars.forEach((b, i) => {
        b.classList.toggle('sg-wbar-on', i <= upTo);
        b.classList.toggle('sg-wbar-head', i > upTo - 3 && i <= upTo);
      });
    },
    playing(on) {
      host.classList.toggle('sg-wave-live', on);
    },
  };
}
