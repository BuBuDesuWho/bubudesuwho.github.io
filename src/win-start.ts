import { IS_EXTRA } from './extra';

// The way to win.ts from the games' pages. Pictures are for the Love Live groups'
// own songs, so the K-pop site and the extra page never load it.

interface Asked { round: unknown; right: number; section: Promise<HTMLElement | null> }
let latest: Asked | null = null;

/** Fetch what the end of a round needs, just before it's shown. */
export function warmWin(): void {
  if (import.meta.env.VITE_APP_MODE !== 'kpop' && !IS_EXTRA) import('./win').catch(() => {});
}

/** What a finished round won, or null. `round` is whatever tells it from the next one, and `right` how far it got:
 *  asking again about the same gives the same section back. */
export function startWin(round: unknown, right = 0): Promise<HTMLElement | null> {
  if (import.meta.env.VITE_APP_MODE === 'kpop' || IS_EXTRA) return Promise.resolve(null);
  if (latest && latest.round === round && latest.right === right) return latest.section;
  const section = import('./win').then((m) => m.winSection()).catch((err) => { console.error(err); return null; });
  latest = { round, right, section };
  return section;
}
