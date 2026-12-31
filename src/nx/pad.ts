import { face, portraitFolders, portraitUrls } from '../bubudle-faces';
import { getContentBase } from '../config';
import { getGroupColors, state } from '../game';
import { memberName, parentGroupOf } from '../groups';
import type { Slot } from '../types';
import { keyOfSinger, singerOfKey } from '../singer-keys';
import { fillLastRow, inLine, seats, SMALL_CAST, type PhoneFill } from './pad-board';
import { padColumns } from './play-rows';

/** Members with no colour of their own (some K-pop groups). */
const NO_COLOR = '#8a94a3';

export const colorOf = (id: number): string => getGroupColors(state.group)[id] ?? NO_COLOR;
export const nameOf = (id: number): string => memberName(state.group, id) ?? `#${id}`;

/** A member's portrait in a ring of their colour. */
export function memberFace(id: number): HTMLElement {
  const parent = parentGroupOf(state.group);
  const inParent = !!parent && memberName(parent, id) !== undefined;
  const el = face({
    name: nameOf(id),
    color: colorOf(id),
    urls: portraitUrls(getContentBase(), portraitFolders(state.group, parent, state.group, inParent), id),
  }, 'bf-face nx-fc');
  return el;
}

export interface Pad {
  el: HTMLElement;
  /** Show a line's picks; null dims the pad. */
  show(slot: Slot | null, locked: boolean): void;
  /** The singer a key picks here. A few singers in one row count from the left; more go by their number in the group. */
  singerOf(key: string): number | null;
}

/** The seiyuu's nickname, from classic's "Honoka (Emitsun)". */
function nickOf(board: HTMLElement | null, id: number): string {
  // A unit with one singer left in the song carries their number too.
  for (const b of board?.querySelectorAll(`.slot-body button[data-value="${id}"]:not([data-partial])`) ?? []) {
    const nick = /\(([^)]+)\)/.exec(b.textContent ?? '')?.[1].trim();
    if (nick) return nick;
  }
  return '';
}

function press(btn: HTMLElement, on: boolean): void {
  btn.setAttribute('aria-pressed', String(on));
}

/** Classic's board for a line: its columns of singers, then its columns of units
 *  and years, both in the order they're seen there. */
function readBoard(el: HTMLElement | null, cast: number): { members: number[][]; units: [value: string, label: string][][] } {
  const members: number[][] = [];
  const units: [string, string][][] = [];
  const columns = [...(el?.querySelectorAll<HTMLElement>('.slot-body > .row > :is(.btn-group-vertical:not(.nijigasaki-yu-row), .slot-subunits)') ?? [])]
    // The columns that fold away on a phone sit last on the board, though not in the markup.
    .sort((a, b) => Number(a.classList.contains('hidden-xs')) - Number(b.classList.contains('hidden-xs')));
  const taken = new Set<string>();
  for (const c of columns) {
    const buttons = [...c.querySelectorAll<HTMLElement>('button[data-value]')];
    const isUnit = (b: HTMLElement) => b.dataset.value!.includes(',') || b.dataset.partial !== undefined;
    if (!buttons.some(isUnit)) {
      members.push(buttons.map((b) => Number(b.dataset.value)));
      continue;
    }
    const list: [string, string][] = [];
    for (const b of buttons) {
      const v = b.dataset.value!;
      const size = v.split(',').length;
      // The whole cast is never an answer. Among a few singers neither is "AZALEA"
      // for two of its three a button anyone can read.
      if (b.classList.contains('disabled') || size < 2 || size >= cast || taken.has(v)) continue;
      if (b.dataset.partial !== undefined && cast <= SMALL_CAST) continue;
      taken.add(v);
      list.push([v, b.textContent!.trim()]);
    }
    if (list.length) units.push(list);
  }
  return { members, units };
}

/** Who's singing? One pad for the whole sheet, acting on the selected line.
 *  Each button presses its twin on classic's board for that line, so the
 *  choosing rules (units, absent members) live in one place. */
export function buildPad(sample: Slot, onPick: (value: string) => void): Pad {
  const cast = [...state.singers].sort((a, b) => a - b);
  const small = cast.length <= SMALL_CAST;
  const { members, units } = readBoard(sample.element, cast.length);
  const board = !small && members.length > 1;
  const el = document.createElement('div');
  el.className = `nx-who-pad${board ? ' board' : ''}`;

  const pad = document.createElement('div');
  pad.className = `nx-pad${!board && cast.length > 9 ? ' many' : ''}`;
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', 'Who is singing?');
  const inRow = !board && small ? (members.length ? inLine(members, cast) : cast) : null;
  const add = (id: number): HTMLElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nx-mb';
    b.dataset.v = String(id);
    b.style.setProperty('--mc', colorOf(id));
    const name = document.createElement('span');
    name.className = 'nm';
    name.textContent = nameOf(id);
    const nick = nickOf(sample.element, id);
    if (nick) {
      const under = document.createElement('small');
      under.textContent = nick;
      name.append(under);
      b.title = `${nameOf(id)} (${nick})`;
    }
    b.append(memberFace(id), name);
    const key = keyOfSinger(inRow ? inRow.indexOf(id) + 1 : id);
    if (key) {
      const cap = document.createElement('kbd');
      cap.className = 'nx-key';
      cap.textContent = key;
      cap.setAttribute('aria-hidden', 'true');
      b.setAttribute('aria-keyshortcuts', key);
      b.append(cap);
    }
    pad.append(b);
    return b;
  };
  let cols = padColumns(cast.length, false);
  let colsPhone = padColumns(cast.length, true);
  let fill: PhoneFill | null = null;
  if (board) {
    const placed = seats(members, cast);
    cols = colsPhone = Math.max(...placed.map((s) => s.col)) + 1;
    el.classList.toggle('tall', Math.max(...placed.map((s) => s.row)) > 2);
    fill = fillLastRow(placed, units.map((u) => u.length));
    placed.forEach((s, i) => {
      const b = add(s.id);
      b.style.gridArea = `${s.row + 1} / ${s.col + 1}`;
      if (fill) b.style.setProperty('--fill', fill.singers[i]);
    });
  } else {
    (inRow ?? (members.length ? inLine(members, cast) : cast)).forEach(add);
  }
  pad.style.setProperty('--cols', String(cols));
  pad.style.setProperty('--cols-s', String(colsPhone));
  el.append(pad);

  if (units.length) {
    const box = document.createElement('div');
    box.className = 'nx-units';
    let at = 0;
    for (const list of units) {
      const col = document.createElement('div');
      col.className = 'nx-unit-col';
      for (const [v, label] of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nx-un';
        b.dataset.v = v;
        b.textContent = label;
        if (fill) b.style.setProperty('--fill', fill.units[at++]);
        col.append(b);
      }
      box.append(col);
    }
    el.append(box);
  }
  el.classList.toggle('fill', !!fill);
  if (fill) el.style.setProperty('--fine', String(fill.columns));
  el.style.setProperty('--split', units.length ? `minmax(0, ${cols}fr) minmax(0, ${units.length}fr)` : 'minmax(0, 1fr)');

  el.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-v]');
    if (b) onPick(b.dataset.v!);
  });

  return {
    el,
    singerOf(key) {
      const n = singerOfKey(key);
      return n !== null && inRow ? inRow[n - 1] ?? null : n;
    },
    show(slot, locked) {
      el.classList.toggle('locked', locked || !slot);
      const on = new Set(slot?.choices ?? []);
      const answer = new Set(slot?.revealed ? slot.ans : []);
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => {
        const members = b.dataset.v!.split(',').map(Number);
        press(b, members.every((m) => on.has(m)));
        b.classList.toggle('answer', members.length === 1 && answer.has(members[0]));
        b.disabled = locked || !slot;
      });
    },
  };
}
