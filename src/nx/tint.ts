import { prefs } from '../prefs';
import { songTint, whenThemesReady } from '../song-theme';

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

type Lab = [l: number, a: number, b: number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** OKLab, the space the stylesheets mix in: equal steps look equal, whatever the hue. */
export function toLab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Null for a colour a screen can't show, or the nearest it can with `clip`. */
export function fromLab([L, a, b]: Lab, clip = false): string | null {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  if (!clip && rgb.some((v) => v < -0.0005 || v > 1.0005)) return null;
  return `#${rgb.map((v) => Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

const mix = (a: Lab, b: Lab, part: number) => a.map((v, i) => v * part + b[i] * (1 - part)) as Lab;
const WHITE: Lab = [1, 0, 0];

/** The page's background in light mode, as nx.css mixes it (--ground). */
export const groundOf = ({ ac, ti }: SongColours): Lab => mix(mix(toLab(ti), WHITE, 0.68), toLab(ac), 0.88);
export const chroma = ([, a, b]: Lab): number => Math.hypot(a, b);

/** How colourful a song's page is at least: about what a group's colour gives it. */
export const MIN_CHROMA = 0.06;
const PAPER_L = [0.84, 0.89];
const PAPER_C = [0.09, 0.12];
const clamp = (v: number, [lo, hi]: number[]) => Math.min(hi, Math.max(lo, v));

/** Paper in a cover colour's hue: light enough to read ink on, and strong enough
 *  that the page is still that colour once nx.css has thinned it with white and
 *  the accent. An accent of the opposite hue cancels it out, and light blues only
 *  go so far on a screen, so some songs need deeper paper, or the accent's hue. */
export function vividPaper(hex: string, ac: string): string {
  let best = hex;
  let most = 0;
  for (const source of [hex, ac]) {
    const [l, a, b] = toLab(source);
    const from = Math.hypot(a, b);
    if (from < 0.02) continue;
    for (const L of [clamp(l, PAPER_L), 0.83, 0.82, 0.815]) {
      const wanted = clamp(from, PAPER_C);
      for (let c = 0.05; c < 0.2; c += 0.005) {
        const paper = fromLab([L, (a / from) * c, (b / from) * c]);
        if (!paper) break;
        const strength = chroma(groundOf({ ac, ti: paper }));
        if (strength > most) [best, most] = [paper, strength];
        if (c >= wanted && most >= MIN_CHROMA) break;
      }
      if (most >= MIN_CHROMA) return best;
    }
  }
  return best;
}

/** The near-black under dark mode's page (--night in nx.css), in the accent's
 *  hue: one fixed purple would grey out every yellow, brown and green song. */
export function nightOf(ac: string): string {
  const [, a, b] = toLab(ac);
  const from = Math.hypot(a, b) || 1;
  for (let c = 0.055; c > 0; c -= 0.005) {
    const night = fromLab([0.165, (a / from) * c, (b / from) * c]);
    if (night) return night;
  }
  return '#130d24';
}

/** The plain colours until palettes load; redraw from whenThemesReady. */
export function songColours(id: string): SongColours {
  const known = cache.get(id);
  if (known) return known;
  const tint = songTint(id);
  if (!tint) return PLAIN;
  const ac = readableAccent(tint[1]);
  const colours = { ac, ti: vividPaper(tint[0], ac) };
  cache.set(id, colours);
  return colours;
}

/** Inline style value that gives one element its own song's colours. */
export function colourVars(id: string): string {
  const { ac, ti } = songColours(id);
  return `--ac:${ac};--ti:${ti}`;
}

let wanted: string | null = null;
let base: SongColours | null = null;

/** A group's colours as a page tint: the accent made readable, and a light wash of it for the paper. */
export function groupColours(hex: string): SongColours {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const wash = rgb.map((v) => Math.round(v * 0.3 + 255 * 0.7).toString(16).padStart(2, '0')).join('');
  return { ac: readableAccent(hex), ti: `#${wash}` };
}

/** Each group's own colour, for a page that's filtered to it. */
export const GROUP_HEX: Record<string, string> = { muse: '#e4007f', aqours: '#009fe8', nijigasaki: '#f39800', liella: '#a74fc4', wug: '#e8383d' };

/** The colours the page goes back to between songs (a page's own theme), in place of plain. Takes effect on the next tintPage. */
export function setPageBase(colours: SongColours | null): void {
  base = colours;
}

/** Make a picked group's colours the page's base; null (every group) goes back to plain. */
export function setGroupBase(group: string | null): void {
  const hex = group && GROUP_HEX[group];
  setPageBase(hex ? groupColours(hex) : null);
}

/** Colour the whole page for a song; null goes back to the page's base (else plain), and the Themed setting being off goes plain. */
export function tintPage(id: string | null): void {
  wanted = id;
  whenThemesReady(() => {
    if (wanted !== id) return;
    const themed = prefs.themed.get();
    const { ac, ti } = !themed ? PLAIN : id ? songColours(id) : base ?? PLAIN;
    const root = document.documentElement.style;
    root.setProperty('--ac', ac);
    root.setProperty('--ti', ti);
    root.setProperty('--night', nightOf(ac));
  });
}
