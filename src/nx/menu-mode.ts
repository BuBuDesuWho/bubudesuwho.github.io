import { prefs } from '../prefs';

// Which of the two menus is in use, and whether the sidebar stands beside the
// page. Both are attributes on <html>, so nx.css and menu.css can lay the page
// out before any of this has run: MENU_BOOT in partials/vite-plugin.ts sets the
// same ones ahead of the first paint.

export type MenuKind = 'side' | 'cast';

/** Where the sidebar is the menu until someone picks one. Below it, the cast. */
export const SIDE_QUERY = '(min-width: 1000px)';
/** Where the page still has room with the sidebar beside it. menu.css has the same query. */
export const DOCK_QUERY = '(min-width: 1384px) and (min-height: 600px)';

const flags = (): DOMStringMap => document.documentElement.dataset;

export const menuKind = (): MenuKind => (flags().menu === 'side' ? 'side' : 'cast');
/** The sidebar could stand beside the page here, open or not. */
export const canDock = (): boolean => menuKind() === 'side' && matchMedia(DOCK_QUERY).matches;
export const isDocked = (): boolean => canDock() && flags().rail !== 'shut' && document.documentElement.classList.contains('nx');

function apply(): void {
  const picked = prefs.menu.get();
  flags().menu = picked === 'auto' ? (matchMedia(SIDE_QUERY).matches ? 'side' : 'cast') : picked;
  flags().rail = prefs.sidebar.get() ? 'open' : 'shut';
}

/** Pages measure themselves on resize, and the sidebar changes their width without one. */
function settle(change: () => void): void {
  const was = isDocked();
  change();
  apply();
  if (was !== isDocked()) window.dispatchEvent(new Event('resize'));
}

export function pickMenu(kind: MenuKind): void {
  settle(() => {
    prefs.menu.set(kind);
    if (kind === 'side') prefs.sidebar.set(true);
  });
}

export function setSidebar(open: boolean): void {
  settle(() => prefs.sidebar.set(open));
}

/** Run `fn` when the window crosses a width that changes the menu. */
export function onMenuWidth(fn: () => void): void {
  apply();
  for (const query of [SIDE_QUERY, DOCK_QUERY]) matchMedia(query).addEventListener('change', () => { apply(); fn(); });
}
