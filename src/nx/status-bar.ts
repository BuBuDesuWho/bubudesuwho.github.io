import { onUiMode, uiMode } from '../ui-mode';

// The strip behind a phone's clock takes the top bar's colour. The last one is
// saved, and VIEW_BOOT (partials/vite-plugin.ts) starts the next page from it.

export const STRIP_KEY = 'strip-colour';

/** Any CSS colour as #rrggbb: phones needn't know color-mix() or oklab() here. */
function hexOf(colour: string): string {
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1, 1);
  return `#${[...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function followBar(): void {
  const bar = document.getElementById('nx-bar');
  if (!bar) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  const strip = meta;
  const classic = strip.dataset.classic ?? strip.content;
  let frame = 0;
  let last = '';
  const paint = (): void => {
    frame = 0;
    if (uiMode() === 'classic') { strip.content = classic; last = ''; return; }
    const colour = getComputedStyle(bar).backgroundColor;
    if (colour === last) return;
    last = colour;
    strip.content = hexOf(colour);
    try { localStorage.setItem(STRIP_KEY, strip.content); } catch { /* storage blocked: the next page starts on its own */ }
  };
  const soon = (): void => { frame ||= requestAnimationFrame(paint); };
  // Page, song, group and light or dark all land on one of these two elements.
  const watch = new MutationObserver(soon);
  watch.observe(document.documentElement, { attributes: true });
  watch.observe(bar, { attributes: true, attributeFilter: ['style'] });
  // The bar fades to a new colour, so the one to keep is where it ends.
  bar.addEventListener('transitionend', (e) => { if (e.target === bar) soon(); });
  // A stylesheet that arrives after this.
  addEventListener('load', soon);
  onUiMode(soon);
  soon();
}
