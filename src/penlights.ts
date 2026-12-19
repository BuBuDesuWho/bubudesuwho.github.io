// A win's penlights: the front row of the crowd holds them up along the bottom
// edge, waves, and puts them down. Decoration only: it takes no clicks, sits
// outside the page's flow and removes itself.

import './penlights.css';
import { EASE, reducedMotion, shade } from './motion';

const NO_COLOR = '#076CC4';
const SINK_AT = 1850;
const SINK_MS = 240;
// The stats dialog's buttons would sit right behind them on a short screen.
const MIN_HEIGHT = 700;

let running: { strip: HTMLElement; timer: number } | null = null;

export function clearPenlights(): void {
  if (!running) return;
  clearTimeout(running.timer);
  running.strip.remove();
  running = null;
}

export function penlightWave(colors: string[], opts: { firstTry?: boolean } = {}): void {
  clearPenlights();
  if (reducedMotion() || window.innerHeight < MIN_HEIGHT) return;

  const base = colors.length > 0 ? colors : [NO_COLOR];
  const palette = base.length === 1 ? [base[0], shade(base[0], 0.35)] : base;
  const crowd = Math.min(16, Math.max(8, Math.round(window.innerWidth / 90)));
  const count = opts.firstTry ? Math.round(crowd * 1.3) : crowd;
  const cycles = opts.firstTry ? 4 : 3;

  const strip = document.createElement('div');
  strip.className = 'penlights';
  strip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(strip);

  const mid = (count - 1) / 2;
  const period = (SINK_AT + SINK_MS) / cycles;
  for (let i = 0; i < count; i++) {
    const holder = document.createElement('div');
    holder.className = 'penlight';
    holder.style.left = `${((i + 0.5) / count) * 100}%`;
    // Nobody in a crowd holds theirs at quite the same height.
    holder.style.bottom = `${-12 - ((i * 7) % 5) * 3}px`;
    holder.style.setProperty('--pl', palette[i % palette.length]);
    const stick = document.createElement('div');
    stick.className = 'penlight-stick';
    holder.appendChild(stick);
    strip.appendChild(holder);

    const rise = 25 * Math.abs(i - mid);
    holder.animate([{ transform: 'translateY(100px)' }, { transform: 'none' }],
      { delay: rise, duration: 260, easing: EASE.pop, fill: 'backwards' });
    holder.animate([{ transform: 'none' }, { transform: 'translateY(100px)' }],
      { delay: SINK_AT, duration: SINK_MS, easing: EASE.in, fill: 'forwards' });
    stick.animate([{ transform: 'rotate(-14deg)' }, { transform: 'rotate(14deg)' }],
      { delay: -40 * i, duration: period / 2, easing: 'ease-in-out', direction: 'alternate', iterations: Infinity });
  }
  running = { strip, timer: window.setTimeout(clearPenlights, SINK_AT + SINK_MS + 20) };
}
