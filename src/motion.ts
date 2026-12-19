// Shared helpers for the site's small animations. Callers apply the end state
// first and animate on top of it, so nothing here is ever worth waiting for.

export const EASE = {
  pop: 'cubic-bezier(.2,.9,.3,1.3)',
  out: 'cubic-bezier(.2,.7,.3,1)',
  in: 'cubic-bezier(.6,0,.9,.4)',
};

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const running = new WeakMap<HTMLElement, number>();

/** Count an element's text up from 0 to a whole number. */
export function countUp(el: HTMLElement, to: number, ms: number, suffix = ''): void {
  const pending = running.get(el);
  if (pending !== undefined) cancelAnimationFrame(pending);
  running.delete(el);
  const done = () => { el.textContent = `${to}${suffix}`; };
  if (ms <= 0 || reducedMotion()) { done(); return; }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / ms));
    if (t >= 1 || !el.isConnected) { running.delete(el); done(); return; }
    el.textContent = `${Math.round(to * (1 - (1 - t) ** 3))}${suffix}`;
    running.set(el, requestAnimationFrame(step));
  };
  el.textContent = `0${suffix}`;
  running.set(el, requestAnimationFrame(step));
}

function channels(hex: string): number[] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** White text where it reads on the colour, dark ink where it wouldn't. */
export function inkOn(hex: string): string {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // 3:1 is the contrast floor for bold names.
  return 1.05 / (lum + 0.05) >= 3 ? '#fff' : '#22303f';
}

/** Mix a colour toward white (amt > 0) or black (amt < 0), as the videos' kit does. */
export function shade(hex: string, amt: number): string {
  const to = amt > 0 ? 255 : 0;
  const a = Math.abs(amt);
  return `rgb(${channels(hex).map((c) => Math.round(c + (to - c) * a)).join(',')})`;
}
