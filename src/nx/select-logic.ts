import type { Song, SortMode } from '../types';
import type { MenuFilter } from '../menu-discovery';
import type { MenuItem } from '../ui-menu';

// Song select's decisions that need no page: what the rail is marked with, what
// a difficulty offers, where a preview starts, how the roller moves.

const NEXT_SORT: Record<SortMode, SortMode> = { index: 'date', date: 'alpha', alpha: 'index' };
export const nextSort = (mode: SortMode): SortMode => NEXT_SORT[mode];

/** The heading a song falls under in the list as sorted; '' when the order has none. */
export function tickFor(item: MenuItem, sort: SortMode, searching: boolean): string {
  if (searching) return '';
  if (item.section) return item.section;
  if (sort === 'date') return item.song.released?.slice(0, 4) || 'Undated';
  if (sort === 'alpha') return /^[a-z]/i.test(item.song.name) ? item.song.name[0].toUpperCase() : '#';
  return '';
}

export interface DiffLevel { diff: number; lines: number; available: boolean }

/** Lines quizzed at each difficulty. A level that adds nothing over the one below isn't offered. */
export function diffLevels(song: Pick<Song, 'slotsBase'>): DiffLevel[] {
  let below = 0;
  return [1, 2, 3].map((diff) => {
    const lines = song.slotsBase.filter(({ mapping }) => (mapping.diff ?? 1) <= diff).length;
    const available = lines > below;
    below = lines;
    return { diff, lines, available };
  });
}

/** What a level's button says under its name. */
export function levelNote({ lines, available }: DiffLevel): string {
  if (!lines) return 'none';
  return available ? `${lines} line${lines === 1 ? '' : 's'}` : 'same';
}

/** The level a saved difficulty lands on in this song. */
export function effectiveDiff(levels: DiffLevel[], saved: number): number {
  const open = levels.filter((l) => l.available).map((l) => l.diff);
  return open.filter((d) => d <= saved).pop() ?? open[0] ?? 1;
}

export interface EmptyList { text: string; button: string; keepSearch: boolean; elsewhere?: boolean }

/** What an empty list says and offers. `hits` is how many songs the search finds with
 *  no filter on, `unfilled` the filter's own words for having nothing in it yet,
 *  `elsewhere` how many songs match in the groups that weren't searched. */
export function emptyList(filter: MenuFilter, query: string, hits: number, unfilled: string, elsewhere = 0): EmptyList {
  if (query && hits) {
    return {
      text: `${NO_MATCH[filter]} “${query}”`,
      button: hits === 1 ? 'Show the 1 song that does' : `Show the ${hits} songs that do`,
      keepSearch: true,
    };
  }
  if (query && elsewhere) {
    return { text: `${NO_MATCH.all} “${query}” in this group`, button: `Show ${elsewhere} from other groups`, keepSearch: true, elsewhere: true };
  }
  return { text: query ? `${NO_MATCH.all} “${query}”` : unfilled || 'No songs here', button: 'Show all songs', keepSearch: false };
}

const NO_MATCH: Record<MenuFilter, string> = {
  all: 'No songs match',
  unplayed: 'No unplayed songs match',
  progress: 'No songs in progress match',
  mastered: 'No mastered songs match',
  favorites: 'No favorites match',
};

/** Finger travel that still counts as a tap. */
const TAP_PX = 6;

/** What a press that has moved this far is: a tap, a roll along the layout's
 *  direction, or a swipe across it, which does nothing. */
export function dragKind(dx: number, dy: number, axis: 'x' | 'y'): 'tap' | 'roll' | 'across' {
  if (Math.hypot(dx, dy) <= TAP_PX) return 'tap';
  return Math.abs(axis === 'x' ? dx : dy) >= Math.abs(axis === 'x' ? dy : dx) ? 'roll' : 'across';
}

export interface Box { left: number; top: number; width: number; height: number }

/** The cover a row up or down from `from`: the nearest one across in the next row that has any. */
export function rowStep(boxes: Box[], from: number, dir: 1 | -1): number {
  const at = boxes[from];
  if (!at) return from;
  const ahead = (b: Box) => (b.top - at.top) * dir;
  const rows = boxes.map(ahead).filter((d) => d > at.height / 2);
  if (!rows.length) return from;
  const next = Math.min(...rows);
  const across = (b: Box) => Math.abs(b.left + b.width / 2 - at.left - at.width / 2);
  let to = from;
  boxes.forEach((b, i) => {
    if (Math.abs(ahead(b) - next) < at.height / 2 && (to === from || across(b) < across(boxes[to]))) to = i;
  });
  return to;
}

/** A third of the way through the sung lines, which is usually the first chorus. */
export function previewStart(song: Pick<Song, 'slotsBase'>): number {
  const lines = song.slotsBase;
  return lines.length ? Math.max(0, lines[Math.floor(lines.length / 3)].mapping.range[0] - 0.4) : 30;
}

export interface Roll { pos: number; vel: number }

// A little under critical damping, so a row lands with one small swing past.
const STIFFNESS = 480;
const DAMPING = 32;
const STEP = 1 / 240;

/** Move the roller toward `target` for `dt` seconds, at the same speed on any refresh rate. */
export function roll({ pos, vel }: Roll, target: number, dt: number): Roll {
  for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) {
    const h = Math.min(STEP, left);
    vel += ((target - pos) * STIFFNESS - vel * DAMPING) * h;
    pos += vel * h;
  }
  return Math.abs(target - pos) < 0.002 && Math.abs(vel) < 0.05 ? { pos: target, vel: 0 } : { pos, vel };
}
