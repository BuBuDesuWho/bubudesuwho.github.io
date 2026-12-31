import './nx/nx.css';
import { prefs } from './prefs';
import { mountBar } from './nx/bar';
import { focusMenu } from './nx/menu';
import { followBar } from './nx/status-bar';

// The site has two views of every page: the new look (html.nx) and classic.
// Both stay in the document over the same game state, so switching only changes
// which one is visible and never reloads, pauses or loses a pick. The class is
// first set by the inline script in partials/vite-plugin.ts.

export type UiMode = 'new' | 'classic';
type Listener = (mode: UiMode) => void;

const FONTS = 'https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap';
const listeners = new Set<Listener>();

export function uiMode(): UiMode {
  return document.documentElement.classList.contains('nx') ? 'new' : 'classic';
}

/** Run `fn` after every switch. Returns a function that stops it. */
export function onUiMode(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setUiMode(mode: UiMode): void {
  if (mode === uiMode()) return;
  const from = document.activeElement;
  const byKeyboard = !!from?.matches('.nx-to-classic:focus-visible, #ui-to-new:focus-visible');
  if (from instanceof HTMLElement) from.blur();
  document.documentElement.classList.toggle('nx', mode === 'new');
  prefs.ui.set(mode);
  if (mode === 'new') loadFonts();
  listeners.forEach((fn) => fn(mode));
  // Layout code on both sides already measures on resize; while hidden it measured nothing.
  window.dispatchEvent(new Event('resize'));
  // A keyboard user lands on the button that switches back. After a click, focus
  // stays off it: the next Space should play or pause, not switch again.
  if (byKeyboard) {
    if (mode === 'new') focusMenu();
    else document.getElementById('ui-to-new')?.focus({ preventScroll: true });
  }
}

function loadFonts(): void {
  if (document.getElementById('nx-fonts')) return;
  const link = document.createElement('link');
  link.id = 'nx-fonts';
  link.rel = 'stylesheet';
  link.href = FONTS;
  document.head.append(link);
}

export function initUiMode(): void {
  if (uiMode() === 'new') loadFonts();
  mountBar(() => setUiMode('classic'));

  // Classic's half of the switch sits by the theme button, which every page has.
  const btn = document.createElement('button');
  btn.id = 'ui-to-new';
  btn.type = 'button';
  btn.className = 'btn btn-default';
  btn.textContent = 'New look';
  btn.title = 'Switch to the new look';
  btn.addEventListener('click', () => setUiMode('new'));
  document.getElementById('theme-toggle')?.before(btn);
  followBar();
}
