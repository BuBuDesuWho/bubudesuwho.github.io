// Generated per-song palettes (scripts/generate-themes.py). Each mode's table
// is a lazy chunk and only the current song's rules are ever in the document.
// The rules use the same selectors the old themes-generated.css did, so they
// rank against css/themes.css (hand-made themes, dark-mode resets) exactly as
// before.

export interface ThemeTable {
  vars: string[];
  bar: string[];
  /** song id -> values for `vars` then `bar`, space-separated */
  themes: Record<string, string>;
  /** song id -> "paper accent", its two colours in the new look. Songs themed by
   *  hand in css/themes.css are here too, read from there by the script. */
  tints: Record<string, string>;
}

export function themeRules(table: ThemeTable, id: string): string {
  const packed = table.themes[id];
  if (!packed) return '';
  const vals = packed.split(' ');
  const decls = (names: string[], from: number) =>
    names.map((n, i) => `${n}: ${vals[from + i]};`).join(' ');
  return `html.theme-${id} { ${decls(table.vars, 0)} }\n`
    + `#player-bar.theme-${id} { ${decls(table.bar, table.vars.length)} }`;
}

let table: ThemeTable | null = null;
let pending: (() => void) | null = null;
const waiting: (() => void)[] = [];
let styleEl: HTMLStyleElement | null = null;

// Kicked off when ui.ts loads (play + bubudle only) so it races the song
// fetch instead of queueing behind it.
(import.meta.env.VITE_APP_MODE === 'kpop'
  ? import('./themes.kpop.json')
  : import('./themes.anime.json')
).then((m) => {
  table = m.default as ThemeTable;
  pending?.();
  waiting.splice(0).forEach((fn) => fn());
}, (err) => {
  console.warn('song themes failed to load', err);
});

function write(id: string | null): void {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'song-theme';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = id && table ? themeRules(table, id) : '';
}

/** Put `id`'s generated palette in the document (null clears it), then call
 *  `applied`. Synchronous once the table has loaded; before that only the
 *  latest request runs, when the table arrives. */
export function applyThemePalette(id: string | null, applied: () => void): void {
  pending = null;
  if (table || id == null) {
    write(id);
    applied();
    return;
  }
  pending = () => {
    pending = null;
    write(id);
    applied();
  };
}

/** A song's paper and accent for the new look, as they come from its cover or
 *  its theme. Undefined for a song with neither and until the table has loaded. */
export function songTint(id: string): [paper: string, accent: string] | undefined {
  return table?.tints[id]?.split(' ') as [string, string] | undefined;
}

/** Run `fn` once palettes can be read: now, or when the table arrives. */
export function whenThemesReady(fn: () => void): void {
  if (table) fn();
  else waiting.push(fn);
}
