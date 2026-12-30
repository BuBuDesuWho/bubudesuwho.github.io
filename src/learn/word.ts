import { ICON } from '../nx/icons';
import * as player from '../player';
import { button, h, written, type Kid } from './dom';
import type { Token } from './logic';
import { getDeck, quiet, say } from './sound';
import { saveCard, store, titleOf, today } from './store';

// What a word means. On a wide screen it has its own column beside the song;
// elsewhere it's a sheet over the page.

const KIND = { e: 'Everyday word', s: 'Song word', p: 'Grammar' };
const KANJI = /[一-鿿]/;
const sheet = document.getElementById('learn-word')!;

let column: HTMLElement | null = null;
let idle: (() => Kid[]) | null = null;
let open = false;
/** Set when opening a word stopped the song, which then carries on after. */
let resume = false;

/** The page's word column, and what it shows with no word open. */
export function setColumn(el: HTMLElement | null, nothing: (() => Kid[]) | null = null): void {
  column = el;
  idle = nothing;
  open = false;
  resume = false;
  drawIdle();
}

export function drawIdle(): void {
  if (column && idle && !open) column.replaceChildren(...idle().filter((x): x is HTMLElement => !!x));
}

export function closeWord(carryOn = true): void {
  if (!carryOn) resume = false;
  if (sheet.matches(':popover-open')) { sheet.hidePopover(); return; }
  closed();
}

function closed(): void {
  if (!open) return;
  open = false;
  const again = resume;
  resume = false;
  drawIdle();
  if (again) getDeck()?.resume();
}
sheet.addEventListener('toggle', (e) => { if ((e as ToggleEvent).newState === 'closed') closed(); });

/** The song was started by hand, so closing the word has nothing left to restart. */
export function songStarted(): void {
  resume = false;
  if (open && !sheet.matches(':popover-open')) closed();
}

export function saveButton(word: string, song: string, line: number, redraw: () => void): HTMLElement {
  const on = word in store.cards;
  return button('nx-pill lr-save', on ? 'In your cards' : 'Add to cards', () => {
    if (on) delete store.cards[word];
    else store.cards[word] = { box: 0, due: today(), song, line };
    saveCard(word);
    redraw();
  }, { 'aria-pressed': on, title: on ? 'Take it out of your cards' : undefined });
}

export function openWord(id: string, line: number, token: Token, from?: Element): void {
  const [text, reading, base, form] = token;
  const word = store.words[base];
  if (!word) return;
  if (getDeck() && player.isPlaying()) resume = true;
  quiet();
  const inColumn = !!column && column.offsetParent !== null;
  const host = inColumn ? column! : sheet;
  const draw = (): void => {
    const chars = [...new Set(base)].filter((c) => KANJI.test(c) && store.kanji[c]);
    const others = word.in.filter((s) => s !== id);
    host.replaceChildren(...[
      h('div', { class: 'lr-wtop' },
        h('h2', { lang: 'ja' }, ...written(base, word.r)),
        word.a ? button('nx-round', '', () => say(word), { html: ICON.sound, 'aria-label': 'Hear the word' }) : null,
        button('nx-round lr-close', '×', () => closeWord(), { 'aria-label': 'Close' })),
      h('p', { class: 'lr-mean' }, word.m),
      h('p', { class: 'lr-kind' }, KIND[word.k]),
      word.k !== 'p' && (form || text !== base) && h('p', {}, 'In this line: ', h('b', { lang: 'ja' }, ...written(text, reading)), form && ` (${form})`),
      word.n ? h('p', {}, word.n) : null,
      word.k !== 'p' && saveButton(base, id, line, draw),
      chars.length > 0 && word.k !== 'p' && h('dl', { class: 'lr-kanji' }, ...chars.flatMap((c) => {
        const [meaning, parts, note] = store.kanji[c];
        return [h('dt', { lang: 'ja' }, c), h('dd', {}, h('b', {}, meaning),
          parts.length > 0 && h('span', { class: 'lr-parts' }, parts.map(([p, name]) => `${p} ${name}`).join(' + ')), h('span', {}, note))];
      })),
      word.k !== 'p' && others.length > 0 && h('div', { class: 'lr-also' }, h('h3', {}, 'Also in'),
        ...others.map((s) => h('a', { href: `#${s}/words/${encodeURIComponent(base)}`, click: () => closeWord(false) }, titleOf(s)))),
    ].filter((x): x is HTMLElement => !!x));
  };
  draw();
  open = true;
  host.scrollTop = 0;
  if (inColumn) return;
  if (!sheet.matches(':popover-open')) sheet.showPopover();
  // On a phone the sheet comes up from the bottom: keep the tapped line above it.
  const row = from?.closest('.lr-line');
  const scroller = row?.closest('.lr-stage');
  if (row && scroller && row.getBoundingClientRect().bottom > sheet.getBoundingClientRect().top && sheet.offsetWidth >= innerWidth) {
    scroller.scrollBy({ top: row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12 });
  }
}

/** A line's words as buttons, with one left blank if asked. */
export function tokenNodes(id: string, line: number, tokens: Token[], blank = -1): (Node | string)[] {
  return tokens.map((t, i) => {
    if (i === blank) return h('span', { class: 'lr-blank', 'aria-label': 'missing word' }, '？');
    // A closing mark stays with the word before it.
    if (!t[2]) return /^[)）」』、。！？!?,.…]/.test(t[0]) && i ? `\u2060${t[0]}` : t[0];
    return button(`lr-w ${store.words[t[2]]?.k ?? ''}`, h('span', {}, ...written(t[0], t[1])), (e) => openWord(id, line, t, e.currentTarget as Element));
  });
}
