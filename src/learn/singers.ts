import { cutoutUrls } from '../bubudle-card';
import { face, portraitFolders, portraitUrls } from '../bubudle-faces';
import { getContentBase } from '../config';
import { getGroupColors } from '../game';
import { memberName, parentGroupOf } from '../groups';
import { GROUP_HEX } from '../nx/tint';
import { h } from './dom';
import type { Piece } from './logic';
import { today } from './store';

/** Many colours at once fight with the words on them, so they come paler. */
const soft = (hex: string, many: boolean): string => `color-mix(in oklab, ${hex} ${many ? 36 : 52}%, #fff)`;

/** The colour band under sung words: the singers' colours, or the group's where nobody is named. */
export function band(group: string, singers: number[]): string {
  const known = getGroupColors(group);
  const colours = singers.map((s) => known[s]).filter(Boolean);
  if (!colours.length) colours.push(GROUP_HEX[group] ?? '#8a94a3');
  if (colours.length === 1) colours.push(colours[0]);
  return `linear-gradient(90deg, ${colours.map((c) => soft(c, colours.length > 4)).join(', ')})`;
}

/** Fills an element's band as its pieces are sung. */
export function painter(el: HTMLElement, pieces: Piece[], group: string): (time: number | null) => void {
  let was = '';
  return (time) => {
    const begun = time === null ? [] : pieces.filter((p) => p[0] <= time);
    if (!begun.length) { el.style.setProperty('--p', '0%'); return; }
    const live = begun.filter((p) => time! < p[1]);
    const singers = [...new Set((live.length ? live : begun.slice(-1)).flatMap((p) => p[2]))];
    if (singers.join() !== was || !el.style.getPropertyValue('--lit')) {
      was = singers.join();
      el.style.setProperty('--lit', band(group, singers));
    }
    const from = Math.min(...pieces.map((p) => p[0]));
    const to = Math.max(...pieces.map((p) => p[1]));
    el.style.setProperty('--p', `${Math.min(100, ((time! - from) / (to - from)) * 100).toFixed(1)}%`);
  };
}

export const singerName = (group: string, id: number): string => memberName(group, id) ?? `#${id}`;

const portraits = (group: string, id: number): string[] => {
  const parent = parentGroupOf(group);
  return portraitUrls(getContentBase(), portraitFolders(group, parent, group, !!parent && memberName(parent, id) !== undefined), id);
};

export function singerFace(group: string, id: number): HTMLElement {
  const el = face({ name: singerName(group, id), color: getGroupColors(group)[id], urls: portraits(group, id) }, 'bf-face');
  el.title = singerName(group, id);
  el.dataset.singer = String(id);
  return el;
}

export function faces(group: string, ids: number[], most = 6): HTMLElement {
  const shown = ids.length > most ? ids.slice(0, most - 1) : ids;
  return h('span', { class: 'lr-faces', role: 'img', 'aria-label': ids.map((i) => singerName(group, i)).join(', ') },
    ...shown.map((i) => singerFace(group, i)), shown.length < ids.length && h('span', { class: 'more' }, `+${ids.length - shown.length}`));
}

const cutoutOf = (group: string, id: number): string | undefined => {
  const parent = parentGroupOf(group);
  return cutoutUrls(getContentBase(), parent && memberName(parent, id) !== undefined ? parent : group, id, today())[0];
};

/** Fetch the pictures a song will need, so they're there when a line starts. */
export function warmPictures(group: string, ids: number[]): void {
  for (const id of ids) {
    const url = cutoutOf(group, id);
    if (url) new Image().src = url;
  }
}

/** Whoever sings a line, standing at its end: pictures for up to three, faces for more. */
export function standing(group: string, ids: number[], small = false): HTMLElement | null {
  if (!ids.length) return null;
  const urls = ids.map((id) => cutoutOf(group, id));
  if (small || ids.length > 3 || urls.some((u) => !u)) return h('span', { class: 'lr-stand few' }, faces(group, ids, small ? 3 : 6));
  return h('span', { class: 'lr-stand cut' }, ...ids.map((id, i) => {
    const img = h('img', { src: urls[i], alt: singerName(group, id), title: singerName(group, id), 'data-singer': id });
    img.onerror = () => img.replaceWith(singerFace(group, id));
    return img;
  }));
}
