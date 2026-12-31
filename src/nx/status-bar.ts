import { onUiMode, uiMode } from '../ui-mode';

// The strip behind a phone's clock takes the top bar's colour. Each page's
// is saved, so VIEW_BOOT (partials/vite-plugin.ts) has it before the page draws;
// one not seen yet starts from the last page's.

const KEY = 'strip-colours';
const KEPT = 80;

/** VIEW_BOOT builds the same name. */
const pageName = (): string => location.pathname + location.hash + (document.documentElement.classList.contains('dark-mode') ? ' dark' : '');

function save(colour: string): void {
  try {
    let all: [string, string][] = [];
    try { all = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { /* unreadable: start over */ }
    const name = pageName();
    localStorage.setItem(KEY, JSON.stringify([[name, colour], ...all.filter(([n]) => n !== name)].slice(0, KEPT)));
  } catch { /* storage blocked: the next page starts on its own */ }
}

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
    if (colour !== last) {
      last = colour;
      strip.content = hexOf(colour);
    }
    // The bar fades to a new colour, and the strip with it.
    if (bar.getAnimations().some((a) => a.playState === 'running')) soon();
    else save(strip.content);
  };
  const soon = (): void => { frame ||= requestAnimationFrame(paint); };
  // Page, song, group and light or dark all land on one of these two elements.
  const watch = new MutationObserver(soon);
  watch.observe(document.documentElement, { attributes: true });
  watch.observe(bar, { attributes: true, attributeFilter: ['style'] });
  bar.addEventListener('transitionrun', (e) => { if (e.target === bar) soon(); });
  // A stylesheet that arrives after this.
  addEventListener('load', soon);
  addEventListener('hashchange', soon);
  onUiMode(soon);
  soon();
}
