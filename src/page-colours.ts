import { INK, type PageColours } from '../partials/page-colours';

// A page's own script (partials/page-colours.ts) has already put its colours on
// before this loads. Pages with a song of their own, and the K-pop site, have none.

declare global {
  interface Window { pageColours?: PageColours }
}

export type { Who } from '../partials/page-colours';

export const pageColours = (): PageColours | undefined => window.pageColours;

/** Give one element someone's band colours. */
export function paintBand(el: HTMLElement, group: string, id: number): void {
  const c = pageColours()?.of(group, id);
  if (!c) return;
  el.style.setProperty('--band', c[2]);
  el.style.setProperty('--on-band', c[3] ? INK : '#fff');
  el.style.setProperty('--sig', c[3] ? 'brightness(0)' : 'brightness(0) invert(1)');
}
