// The daily's answer as trading cards, in the stats dialog: the look of the X
// videos' cards (twitter/templates/shared) at dialog size. buildHand returns
// the finished, face-up hand; dealHand only plays on top of it, so nothing
// depends on an animation running or finishing.

import './bubudle-card.css';
import cardArt from './card-art.json';
import { EASE, inkOn, reducedMotion, shade } from './motion';

export interface CardSinger {
  id: number;
  name: string;
  color?: string;
  /** Image URLs to try in order; a coloured initial if none load. */
  art: string[];
}

export interface HandLayout {
  mode: 'cards' | 'chips';
  /** Card size, or the chip's circle, in px before the CSS size step. */
  w: number;
  h: number;
  /** Centre of each card or chip from the middle of the hand, and its tilt in degrees. */
  poses: { x: number; y: number; a: number }[];
}

// K-pop members have no colour in the data: the site's blue.
const NO_COLOR = '#076CC4';

const isCutout = (url: string) => url.includes('/thumbs/cutouts/');

const dayNumber = (isoDate: string): number => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);

/** The member's card for that day, or nothing for a group or guest without art.
 *  Same rotation as the X videos (cutoutFor in twitter/templates/build.mjs), so
 *  the post and the page show the same outfit. */
export function cutoutUrls(base: string, group: string, id: number, date: string): string[] {
  const cards = (cardArt as Record<string, Record<string, number[]>>)[group]?.[id];
  if (!cards?.length) return [];
  return [`${base}css/images/thumbs/cutouts/${group}/${cards[(dayNumber(date) + id) % cards.length]}.webp`];
}

const CARDS: Record<number, { w: number; step: number; tilt: number[]; drop: number }> = {
  1: { w: 100, step: 0, tilt: [-2], drop: 0 },
  2: { w: 92, step: 0.84, tilt: [-7, 7], drop: 0 },
  3: { w: 84, step: 0.78, tilt: [-10, 0, 10], drop: 5 },
};
const FLIP_EASE = 'cubic-bezier(.45,.05,.3,1.28)';
const PER_ROW = 5;
const CHIP_PITCH = 56;
const CHIP_ROW = 64;

export function handLayout(n: number): HandLayout {
  const c = CARDS[n];
  if (c) {
    const mid = (n - 1) / 2;
    return {
      mode: 'cards', w: c.w, h: Math.round(c.w * 1.4),
      poses: c.tilt.map((a, i) => ({ x: (i - mid) * c.step * c.w, y: i === mid ? 0 : c.drop, a })),
    };
  }
  const cells = Math.min(Math.max(n, 0), PER_ROW * 2);
  const rows = cells > PER_ROW ? 2 : 1;
  const top = Math.ceil(cells / rows);
  const size = rows === 1 ? 48 : 40;
  return {
    mode: 'chips', w: size, h: size,
    poses: Array.from({ length: cells }, (_, i) => {
      const r = i < top ? 0 : 1;
      const inRow = r === 0 ? top : cells - top;
      const col = i - r * top;
      return { x: (col - (inRow - 1) / 2) * CHIP_PITCH, y: (r - (rows - 1) / 2) * CHIP_ROW, a: 0 };
    }),
  };
}

/** Chips are faces in a small ring, where a head-to-hips cutout wouldn't read. */
function artFor(s: CardSinger, mode: HandLayout['mode']): string[] {
  return mode === 'chips' ? s.art.filter((u) => !isCutout(u)) : s.art;
}

/** Fetch the art the hand will show first, so it has arrived by the deal. */
export function preloadArt(singers: CardSinger[]): void {
  const { mode } = handLayout(singers.length);
  for (const s of singers) {
    const [first] = artFor(s, mode);
    if (first) new Image().src = first;
  }
}

function div(cls: string, parent?: HTMLElement, text?: string): HTMLElement {
  const node = document.createElement('div');
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

function addArt(parent: HTMLElement, s: CardSinger, urls: string[]): void {
  const initial = () => div('bbc-initial', undefined, s.name.slice(0, 1));
  if (urls.length === 0) { parent.appendChild(initial()); return; }
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  let i = 0;
  const load = () => {
    img.className = isCutout(urls[i]) ? 'bbc-cut' : 'bbc-portrait';
    img.src = urls[i];
  };
  img.onerror = () => {
    i += 1;
    if (i < urls.length) load();
    else img.replaceWith(initial());
  };
  load();
  parent.appendChild(img);
}

/** How much of a name plate's right end the next card in the hand covers, as a share of the card's width. */
function covered(layout: HandLayout, i: number): number {
  const here = layout.poses[i], next = layout.poses[i + 1];
  if (!next) return 0;
  // More at the bottom, where the name is, as the next card is tilted further.
  // The frame beside the plate takes the first 6%.
  return 0.94 - (next.x - here.x) / layout.w + 0.6 * Math.sin(((next.a - here.a) * Math.PI) / 180);
}

function buildCard(slot: HTMLElement, s: CardSinger, hidden: number, nameSize: number, groupLabel: string): void {
  const c = s.color ?? NO_COLOR;
  const vars: Record<string, string> = {
    '--ink': inkOn(c),
    '--frame': `linear-gradient(150deg, ${shade(c, 0.6)} 0%, ${c} 30%, ${shade(c, -0.28)} 62%, ${shade(c, 0.4)} 100%)`,
    '--well': `radial-gradient(120% 80% at 50% 28%, ${shade(c, 0.85)} 0%, ${shade(c, 0.4)} 45%, ${c} 75%, ${shade(c, -0.3)} 100%)`,
    '--plate': `linear-gradient(${shade(c, 0.12)}, ${shade(c, -0.12)})`,
    '--name': String(nameSize),
    '--covered': String(hidden),
  };
  for (const [k, v] of Object.entries(vars)) slot.style.setProperty(k, v);

  const flip = div('bbc-flip', slot);
  const front = div('bbc-face bbc-front', flip);
  const win = div('bbc-window', front);
  addArt(win, s, artFor(s, 'cards'));
  if (groupLabel) div('bbc-group', win, groupLabel);
  div('bbc-star', win, '★');
  div('bbc-name', div('bbc-plate', win), s.name);
  const foil = div('bbc-foil', front);
  div('bbc-shine', foil);

  const back = div('bbc-face bbc-back', flip);
  div('bbc-medal', back, '?');
}

/** Largest name size, as a share of the card's width, at which every name fits its plate. */
function handNameSize(names: string[], layout: HandLayout): number {
  const room = 0.78 - Math.max(...names.map((_, i) => covered(layout, i)));
  // Patua One runs about 0.56 em a letter.
  return Math.min(0.15, ...names.map((n) => room / (n.length * 0.56)));
}

export function buildHand(singers: CardSinger[], opts: { groupLabel: string }): HTMLElement {
  const layout = handLayout(singers.length);
  const hand = div(`bbc-hand bbc-${layout.mode}`);
  hand.setAttribute('role', 'img');
  hand.setAttribute('aria-label', `${singers.map((s) => s.name).join(', ')} (${opts.groupLabel})`);

  const colors = singers.map((s) => s.color ?? NO_COLOR);
  const glow = colors.length > 1
    ? `linear-gradient(90deg, ${colors.join(', ')})`
    : `linear-gradient(${colors[0] ?? NO_COLOR}, ${colors[0] ?? NO_COLOR})`;
  hand.style.setProperty('--glow', glow);
  div('bbc-halo', hand);
  div('bbc-ring', hand);

  const shown = singers.length > layout.poses.length ? layout.poses.length - 1 : singers.length;
  const nameSize = layout.mode === 'cards' ? handNameSize(singers.map((s) => s.name), layout) : 0;
  hand.style.setProperty('--w', String(layout.w));
  if (layout.mode === 'chips' && layout.poses.length <= PER_ROW) hand.classList.add('bbc-one-row');

  layout.poses.forEach((p, i) => {
    const slot = div(layout.mode === 'cards' ? 'bbc-slot' : 'bbc-chip', hand);
    slot.style.setProperty('--x', String(p.x));
    slot.style.setProperty('--y', String(p.y));
    slot.style.setProperty('--a', `${p.a}deg`);
    if (layout.mode === 'cards') {
      buildCard(slot, singers[i], covered(layout, i), nameSize, singers.length === 1 ? opts.groupLabel : '');
      return;
    }
    const body = div('bbc-chip-body', slot);
    const ring = div('bbc-chip-face', body);
    if (i >= shown) {
      ring.classList.add('bbc-more');
      ring.textContent = `+${singers.length - shown}`;
      return;
    }
    const c = singers[i].color ?? NO_COLOR;
    ring.style.setProperty('--c', c);
    ring.style.setProperty('--ink', inkOn(c));
    addArt(ring, singers[i], artFor(singers[i], 'chips'));
    div('bbc-chip-name', body, singers[i].name);
  });
  return hand;
}

export function dealHand(hand: HTMLElement, opts: { outcome: 'win' | 'loss'; animate: boolean }): void {
  const win = opts.outcome === 'win';
  hand.classList.toggle('is-win', win);
  hand.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
  if (!opts.animate || reducedMotion()) return;

  // "backwards" holds each first frame through the delay; afterwards the
  // element is back on its own styles, which are the finished hand.
  const play = (el: Element | null, frames: Keyframe[], delay: number, duration: number, easing: string) =>
    el?.animate(frames, { delay, duration, easing, fill: 'backwards' });

  hand.querySelectorAll('.bbc-slot').forEach((slot, i) => {
    // The drop fades the slot, never the flip: opacity on the turning element
    // would flatten it and show the front through the back, mirrored.
    play(slot, [
      { opacity: 0, translate: '0 24px', scale: '.9' },
      { opacity: 1, translate: '0 0', scale: '1' },
    ], 120 + 60 * i, 200, EASE.out);
    const turn = (el: Element | null, frames: Keyframe[]) => play(el, frames, 400 + 70 * i, 520, FLIP_EASE);
    turn(slot.querySelector('.bbc-flip'), [
      { transform: 'perspective(900px) rotateY(180deg)' },
      { transform: 'perspective(900px) rotateY(0deg)' },
    ]);
    // The faces swap while the card is edge-on, half way through the turn on
    // the same curve. backface-visibility would be the usual way, but WebKit
    // can ignore it and then the card ends on a mirrored back.
    turn(slot.querySelector('.bbc-front'), [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }]);
    turn(slot.querySelector('.bbc-back'), [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }]);
    if (win) {
      play(slot.querySelector('.bbc-shine'), [
        { transform: 'translateX(-170%) rotate(14deg)' },
        { transform: 'translateX(260%) rotate(14deg)' },
      ], 820 + 70 * i, 600, 'ease-in-out');
    }
  });
  hand.querySelectorAll('.bbc-chip-body').forEach((chip, i) => {
    play(chip, [{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none' }], 160 + 45 * i, 260, EASE.pop);
  });

  play(hand.querySelector('.bbc-halo'), [{ opacity: 0 }, {}], 440, 400, 'ease-out');
  if (win) {
    // Starts as the first card turns its face; no fill, so it stays unseen until then.
    hand.querySelector('.bbc-ring')?.animate([
      { opacity: 0.9, transform: 'scale(.45)' },
      { opacity: 0, transform: 'scale(1.9)' },
    ], { delay: 580, duration: 700, easing: EASE.out });
  }
}
