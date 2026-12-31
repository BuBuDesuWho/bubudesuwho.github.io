// The colours of a page that has no song: the favorite singer's, else the last
// opened group's. They have to be there at the first paint, before any bundle or
// group.json, so the build writes every singer's into the page (vite-plugin.ts)
// with the few lines that pick one. src/page-colours.ts is the way in from the bundle.

type Roster = { slug: string; parent?: string; members: { id: number; color: string }[] };
/** Accent, paper, band, and 1 if the band's words are ink instead of white. */
export type Colours = [ac: string, ti: string, band: string, ink: 0 | 1];
/** By group, then member id. 0 is the group itself. */
export type ColourTable = Record<string, Record<number, Colours>>;
export interface Who { group: string; id: number }
export interface PageColours {
  /** Whose colours a page of nobody's takes: the favorite's, else the last group's (id 0), else nobody's. */
  who(): Who | null;
  /** Colour the page for someone; null goes back to the plain look. */
  paint(who: Who | null): void;
  of(group: string, id: number): Colours | undefined;
}

export const INK = '#24193f';
// The same as GROUP_HEX and readableAccent in src/nx/tint.ts, which a build can't
// load; page-colours.test.ts holds the two together.
const GROUPS: Record<string, string> = { muse: '#e4007f', aqours: '#009fe8', nijigasaki: '#f39800', liella: '#a74fc4', wug: '#e8383d' };

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]): string => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function darkened(hex: string): string {
  let rgb = channels(hex);
  while (contrast(toHex(rgb), '#ffffff') < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.95));
  return toHex(rgb);
}

/** A band keeps the true colour wherever white or ink reads on it. Darkening a yellow until white does makes it brown. */
export function coloursOf(hex: string): Colours {
  // Yu's near-black vanishes on the dark page and washes the light one to a grey wall.
  if (Math.max(...channels(hex)) < 64) return ['#3d3d3d', '#e8e8e8', '#3d3d3d', 0];
  const ac = darkened(hex);
  const ti = toHex(channels(hex).map((v) => v * 0.3 + 255 * 0.7));
  if (contrast(hex, '#ffffff') >= 4.5) return [ac, ti, hex.toLowerCase(), 0];
  return contrast(hex, INK) >= 4.5 ? [ac, ti, hex.toLowerCase(), 1] : [ac, ti, ac, 0];
}

export function colourTable(rosters: Roster[]): ColourTable {
  return Object.fromEntries(rosters.map(({ slug, parent, members }) => {
    const shared = new Set(rosters.find((r) => r.slug === parent)?.members.map((m) => m.id));
    const own = members.filter((m) => !shared.has(m.id)).map((m) => [m.id, coloursOf(m.color)]);
    return [slug, Object.fromEntries([...(GROUPS[slug] ? [[0, coloursOf(GROUPS[slug])]] : []), ...own])];
  }));
}

/** Pages with their title on a band, and pages that only take the colours until they have a song or group. */
const TITLED = ['stats.html', 'account.html', 'changelog.html', 'guide.html', 'album.html', 'submission.html'];
const COLOURED = [...TITLED, 'utadle.html', 'versus.html', 'learn.html'];

/** The script for one page's head, or nothing for a page that brings its own colours. */
export function pageColoursBoot(page: string, table: ColourTable): string {
  if (!COLOURED.includes(page)) return '';
  // Stats with nothing played is Dia's page (diaSays in src/stats.ts): her band is the one that counts, so the title goes without.
  const titled = page === 'stats.html' ? `var P=(get('hist')||'[]')==='[]';P||d.classList.add('titled');` : TITLED.includes(page) ? `d.classList.add('titled');` : '';
  // The album and Versus open in one group: the address's or the last one opened, else their own first.
  const opensIn = (groups: string[], given: string): string =>
    `(function(){var n=${JSON.stringify(groups)},h=${given},g=get('group');return{group:n.indexOf(h)>=0?h:n.indexOf(g)>=0?g:n[0],id:0}})()`;
  const whose: Record<string, string> = {
    'album.html': opensIn(['nijigasaki', 'aqours', 'liella', 'muse'], `location.hash.slice(1).split('/')[0]`),
    'versus.html': `get('group')==='all'?who():${opensIn(['aqours', 'muse', 'nijigasaki', 'liella'], 'null')}`,
    'stats.html': `P?who()||{group:'aqours',id:7}:of(location.hash.slice(1),0)?{group:location.hash.slice(1),id:0}:who()`,
  };
  return `<script>(function(){var T=${JSON.stringify(table)},d=document.documentElement;`
    + `function get(k){try{return localStorage.getItem(k)}catch(e){return null}}`
    + `function of(g,i){return Object.prototype.hasOwnProperty.call(T,g)?T[g][i]:undefined}`
    + `function who(){var f=null,g=get('group');try{f=JSON.parse(get('favorite-member'))}catch(e){}`
    + `if(f&&f.id&&of(f.group,f.id))return{group:f.group,id:f.id};return g&&of(g,0)?{group:g,id:0}:null}`
    + `function paint(w){var t=get('themed'),c=w&&(t===null||t==='true')?of(w.group,w.id):null,`
    + `v=c?{'--ac':c[0],'--ti':c[1],'--band':c[2],'--on-band':c[3]?'${INK}':'#fff','--sig':c[3]?'brightness(0)':'brightness(0) invert(1)'}:{};`
    + `['--ac','--ti','--band','--on-band','--sig'].forEach(function(k){v[k]?d.style.setProperty(k,v[k]):d.style.removeProperty(k)})}`
    + `window.pageColours={who:who,paint:paint,of:of};${titled}paint(${whose[page] ?? 'who()'})})()</script>`;
}
