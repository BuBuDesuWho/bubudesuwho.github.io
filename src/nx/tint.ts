import { prefs } from '../prefs';
import { themeValue, whenThemesReady } from '../song-theme';

// The new look has two colours that change, both from the song's palette: the
// accent (buttons, lamps; always readable under white text) and the paper tint.

export interface SongColours { ac: string; ti: string }

export const PLAIN: SongColours = { ac: '#7a5cc0', ti: '#d9d3ee' };
const AA = 4.5;
const cache = new Map<string, SongColours>();

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Darken a hex colour until white text on it reaches 4.5:1. */
export function readableAccent(hex: string): string {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  if (rgb.some(Number.isNaN)) return PLAIN.ac;
  while (1.05 / (luminance(rgb) + 0.05) < AA) rgb = rgb.map((v) => Math.floor(v * 0.95));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** The plain colours until palettes load; redraw from whenThemesReady. */
export function songColours(id: string): SongColours {
  const known = cache.get(id);
  if (known) return known;
  const check = themeValue(id, '--t-check-bg');
  const paper = themeValue(id, '--t-navbar-bg');
  if (!check || !paper) return PLAIN;
  const colours = { ac: readableAccent(check), ti: paper };
  cache.set(id, colours);
  return colours;
}

/** Inline style value that gives one element its own song's colours. */
export function colourVars(id: string): string {
  const { ac, ti } = songColours(id);
  return `--ac:${ac};--ti:${ti}`;
}

let wanted: string | null = null;

/** Colour the whole page for a song; null, or the Themed setting being off, goes plain. */
export function tintPage(id: string | null): void {
  wanted = id;
  whenThemesReady(() => {
    if (wanted !== id) return;
    const { ac, ti } = id && prefs.themed.get() ? songColours(id) : PLAIN;
    const root = document.documentElement.style;
    root.setProperty('--ac', ac);
    root.setProperty('--ti', ti);
  });
}
