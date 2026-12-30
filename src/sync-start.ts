import { showNotice } from './notice';
import { isProgress } from './save-merge';
import { onSaved } from './storage';
import { sync } from './sync';

// Syncing while the site is in use: once as a page opens, shortly after
// something is saved, and on coming back to a tab left open.

const AFTER_SAVE_MS = 4000;
const AWAY_MS = 60_000;
/** Later than this the page is in use, and reloading would pull it from under them. */
const JUST_OPENED_MS = 5000;
const RELOADED = 'account-reloaded';

let touched = false;
let timer: number | undefined;
let last = 0;

function news(): void {
  const again = Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < 30_000;
  // Pages read their saves as they open, so only a fresh one shows what came in.
  if (!touched && !again && performance.now() < JUST_OPENED_MS && !location.pathname.endsWith('versus.html')) {
    sessionStorage.setItem(RELOADED, String(Date.now()));
    location.reload();
  } else showNotice('Progress from another device came in. Reload the page to see it.');
}

function go(): void {
  clearTimeout(timer);
  last = Date.now();
  // Offline or a server hiccup: the next page or save tries again, and the account page says when it last worked.
  sync().then(({ changed }) => { if (changed) news(); }).catch((err) => console.warn('sync', err));
}

export function startSync(): void {
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { once: true, capture: true });
  onSaved((key) => {
    if (!isProgress(key)) return;
    clearTimeout(timer);
    timer = window.setTimeout(go, AFTER_SAVE_MS);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > AWAY_MS) go();
  });
  go();
}
