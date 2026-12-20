import type { SelectLayout } from '../prefs';

// Each layout turns "how far is this song from the focused one" into a place on
// screen. The engine in select.ts does everything else.

/** Wide: the stage over the details. Tall: the same on a phone held upright. Short: a
 *  phone on its side, the stage a small box beside the details. */
export type Shape = 'wide' | 'tall' | 'short';

export interface Card {
  title: string;
  sub: string;
  cover: () => HTMLImageElement;
  lamp: string;
}

export interface Layout {
  axis: 'x' | 'y';
  /** Pixels of drag per song. */
  step: number;
  /** Songs kept on the page either side of the focused one. */
  reach: number;
  make: (card: Card, el: HTMLElement) => void;
  put: (el: HTMLElement, i: number, pos: number) => void;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function tag(name: string, cls: string, text = ''): HTMLElement {
  const el = document.createElement(name);
  el.className = cls;
  el.textContent = text;
  return el;
}

function lampEl(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstElementChild as HTMLElement;
}

/** CD cases side by side on their spines, the focused one pulled open. */
function rack(W: number, H: number, shape: Shape): Layout {
  const phone = shape === 'tall';
  const spine = phone ? 44 : 38;
  const jacket = phone ? Math.min(W - 28, H * 0.56) : Math.min(H - 24, W * 0.5);
  return {
    axis: phone ? 'y' : 'x',
    step: spine * 1.6,
    reach: Math.ceil((phone ? H : W) / spine / 2) + 2,
    make(card, el) {
      el.classList.add('rk', phone ? 'h' : 'v');
      const side = tag('div', 'spine');
      side.style[phone ? 'height' : 'width'] = `${spine}px`;
      const thumb = card.cover();
      thumb.className = 'th';
      thumb.width = thumb.height = spine;
      side.append(thumb, tag('span', 't', card.title), lampEl(card.lamp));
      const front = card.cover();
      front.style.cssText = `width:${jacket}px;height:${jacket}px;flex:none`;
      el.append(side, front);
      el.style[phone ? 'width' : 'height'] = `${jacket}px`;
    },
    put(el, i, pos) {
      const k = Math.floor(pos);
      const open = Math.max(0, 1 - Math.abs(i - pos));
      const start = (phone ? H : W) / 2 - (jacket + spine) / 2;
      const off = start + spine * (i - pos) + jacket * (i <= k ? 0 : i === k + 1 ? 1 - (pos - k) : 1);
      const size = `${spine - 2 + jacket * open}px`;
      if (phone) {
        el.style.transform = `translate(${(W - jacket) / 2}px,${off}px)`;
        el.style.height = size;
      } else {
        el.style.transform = `translate(${off}px,${(H - jacket) / 2}px)`;
        el.style.width = size;
      }
    },
  };
}

/** Covers in a row, turned away from you except the one in front. */
function carousel(W: number, H: number, shape: Shape): Layout {
  const phone = shape === 'tall';
  const size = phone ? Math.min(W * 0.66, H * 0.82) : Math.min(H * 0.86, W * (shape === 'short' ? 0.44 : 0.34));
  const gap = size * (phone ? 0.5 : 0.55);
  const beside = size * (phone ? 0.84 : 0.9);
  return {
    axis: 'x',
    step: size * 0.6,
    reach: Math.ceil(W / gap / 2) + 2,
    make(card, el) {
      el.classList.add('cr');
      el.style.width = el.style.height = `${size}px`;
      const box = tag('div', 'box');
      box.append(card.cover(), tag('div', 'shade'), lampEl(card.lamp));
      el.append(box);
    },
    put(el, i, pos) {
      const d = i - pos;
      const far = Math.abs(d);
      const near = Math.min(1, far);
      const x = W / 2 - size / 2
        + Math.sign(d) * (near * beside + Math.max(0, far - 1) * gap);
      el.style.transform = `translate(${x}px,${(H - size) / 2}px) scale(${1 - 0.38 * near})`;
      el.style.zIndex = String(100 - Math.round(far * 4));
      (el.children[0] as HTMLElement).style.transform = `rotateY(${-clamp(d, -1, 1) * 26}deg)`;
      (el.children[0].children[1] as HTMLElement).style.opacity = String(clamp((far - 1) * 0.16, 0, 0.6));
    },
  };
}

/** Where the wheel's big jacket sits. */
export function jacketBox(W: number, H: number, shape: Shape): { left: number; top: number; size: number } {
  const phone = shape === 'tall';
  if (shape === 'short') {
    const size = Math.min(H * 0.8, W * 0.3);
    return { size, left: W * 0.2 - size / 2, top: (H - size) / 2 };
  }
  const size = phone ? Math.min(H * 0.4, W * 0.56) : Math.min(H * 0.84, W * 0.34);
  return phone
    ? { size, left: W / 2 - size / 2, top: 6 }
    : { size, left: W * 0.255 - size / 2, top: (H - size) / 2 };
}

/** Song labels round a drum whose hub is off the right edge, beside one big jacket. */
function wheel(W: number, H: number, shape: Shape): Layout {
  const phone = shape === 'tall';
  const small = shape !== 'wide';
  const row = small ? 56 : 74;
  const pitch = row + (small ? 6 : 9);
  const left = W * { wide: 0.515, tall: 0.09, short: 0.42 }[shape];
  const width = W * { wide: 0.46, tall: 0.86, short: 0.56 }[shape];
  const top = phone ? H * 0.4 + 16 : 0;
  const mid = top + (H - top) / 2;
  const radius = small ? 900 : 1000;
  return {
    axis: 'y',
    step: pitch,
    reach: Math.ceil((H - top) / pitch / 2) + 2,
    make(card, el) {
      el.classList.add('wh');
      el.style.height = `${row}px`;
      el.style.width = `${width}px`;
      const label = tag('div', 'lb');
      label.append(tag('b', '', card.title));
      if (!small && card.sub) label.append(tag('small', '', card.sub));
      const cut = tag('div', 'cut');
      cut.append(card.cover());
      el.append(tag('i', 'ix'), label, lampEl(card.lamp), cut);
    },
    put(el, i, pos) {
      const d = i - pos;
      const near = Math.max(0, 1 - Math.abs(d));
      const angle = (d * pitch) / radius;
      const x = left + radius * (1 - Math.cos(angle)) - near * (small ? 14 : 40);
      const y = mid - row / 2 + d * pitch + clamp(d, -1, 1) * 8;
      el.style.transform = `translate(${x}px,${y}px) rotate(${-angle * 0.3}rad) scale(${1 + near * 0.05})`;
      // On a phone the rows pass under the jacket, so they fade before they reach it.
      el.style.opacity = phone ? String(clamp((y - top + row * 0.8) / row, 0, 1)) : '';
    },
  };
}

export const ROLLERS: Record<Exclude<SelectLayout, 'wall'>, (W: number, H: number, shape: Shape) => Layout> = {
  wheel, carousel, rack,
};
