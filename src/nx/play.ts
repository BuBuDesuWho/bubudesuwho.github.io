import './play.css';
import { shake } from '../bubudle-reveal';
import {
  applyRevealClasses, checkChoices, checkSlot, clearMark, getDiffLabel, getSongTitle, onGameChange, pickSinger, resetChoices,
  restoreMarks, snapshotPicks, state, toggleReveal,
} from '../game';
import { mapToLabel } from '../labels';
import { announce } from '../notice';
import * as extras from '../play-extras';
import * as player from '../player';
import { rateLabel } from '../play-results';
import { prefs } from '../prefs';
import { singerOfKey } from '../singer-keys';
import { getStorage, loadHistory, setStorage } from '../storage';
import { setCoverSrc } from '../thumbs';
import { SlotState, type MenuSong, type Slot, type Song } from '../types';
import { toTimeStr } from '../utils';
import { setBarContent } from './bar';
import { lineToFollow } from './follow';
import { ICON } from './icons';
import { buildPad, colorOf, memberFace, nameOf, type Pad } from './pad';
import { fitSize, isNormal, NORMAL, parseSizes, stepSize, type Sizes } from './play-size';
import { buildRows, coveredIds, hasWords, nextOpen, passages, progressOf, type PlayRow } from './play-rows';
import { warmWin } from '../win-start';
import { createResults } from './results';
import { tintPage } from './tint';

export interface PlayHooks {
  syncPlayPause: () => void;
  setDiff: (diff?: number) => void;
  setReveal: (on: boolean) => void;
  togglePlay: (from?: number) => void;
}

/** What a key did: handled, left to the focused control, or not ours. */
export type KeyResult = 'yes' | 'native' | 'no';

export interface PlayView {
  show(): void;
  hide(): void;
  /** The address moved to a song that's still loading: show what the menu knows
   *  of it, with nothing to press. Null once the open song is the one wanted. */
  awaitSong(song: MenuSong | null): void;
  /** A song just loaded: slots, lyrics and saved picks are in `state`. */
  onSong(song: Song): void;
  onTick(time: number, duration: number): void;
  /** The track finished. True when this view dealt with it. */
  onEnd(): boolean;
  onKey(e: KeyboardEvent): KeyResult;
}

/** A pick just made holds the line this long, so the song moving on can't send
 *  the second tap of a duet to the next line. */
const PICK_HOLD_MS = 1500;
const PICKED_KEY = 'nx-picked';
/** Play gives up looking busy after this long without sound. */
const START_WAIT_MS = 30000;
const ADVANCE_MS = 450;
const UNDO_MS = 8000;
const DIFFS = [1, 2, 3];

const SLIDERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/></svg>';

const $ = <T extends HTMLElement>(sel: string, root: ParentNode) => root.querySelector<T>(sel)!;
const classic = (id: string) => document.getElementById(id);

/** Settings live on classic's buttons, which own the preference and the side
 *  effects. The menu presses them and mirrors their state. */
interface MenuItem { id: string; label: string | (() => string); toggle: boolean }
const MENU: MenuItem[] = [
  { id: 'global-hints', label: 'Show how many sing', toggle: true },
  { id: 'lyrics-jp-toggle', label: () => classic('lyrics-jp-toggle')?.title ?? 'Japanese lyrics', toggle: true },
  { id: 'autoscroll', label: 'Follow the song', toggle: true },
  { id: 'lyrics-enable-calls', label: 'Show audience calls', toggle: true },
  { id: 'lyrics-enable-calls-sfx', label: 'Call sounds', toggle: true },
  { id: 'themed', label: 'Colours from the cover', toggle: true },
  { id: 'palette-toggle', label: 'Official member colours', toggle: true },
  { id: 'whosings-button', label: '♪ Live, the rhythm mode', toggle: false },
  { id: 'lyrics-dl-ass', label: 'Download the lyrics', toggle: false },
  { id: 'edit-toggle', label: () => (state.editMode ? 'Stop editing' : 'Edit timings'), toggle: false },
  { id: 'help-button', label: 'Keyboard shortcuts', toggle: false },
  { id: 'kofi-button', label: 'Support on Ko-fi', toggle: false },
];

function make(tag: string, cls = '', text = ''): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

export function mountPlay(root: HTMLElement, hooks: PlayHooks): PlayView {
  root.innerHTML = `
    <div class="nx-play">
      <aside class="nx-side">
        <div class="nx-case"><img class="nx-jk" alt=""></div>
        <div class="nx-side-text"><h1></h1><p class="nx-note" hidden>Timing is approximate</p></div>
        <div class="nx-score-box"><div class="nx-score" aria-live="off"></div><p class="nx-waiting"></p></div>
        <div class="nx-seg" role="group" aria-label="Difficulty"></div>
        <button type="button" class="nx-pill nx-flip">Lyrics</button>
      </aside>
      <div class="nx-sheet">
        <div class="nx-grip x side" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Cover size" title="Drag to resize. Double-click for the normal size"></div>
        <div class="nx-stage" hidden></div>
        <div class="nx-two">
          <div class="nx-lines" tabindex="-1"></div>
          <div class="nx-grip x song" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Lyrics width" title="Drag to resize. Double-click for the normal size"></div>
          <div class="nx-song" tabindex="-1"></div>
        </div>
        <button type="button" class="nx-pill nx-follow" hidden title="Back to the song (Esc)">Back to the song</button>
      </div>
      <div class="nx-dock">
        <div class="nx-seek" role="slider" tabindex="0" aria-label="Position in the song" aria-valuemin="0"><i class="rail"></i><span class="marks"></span><i class="head"></i></div>
        <div class="nx-grip y pad" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Singer button size" title="Drag to resize. Double-click for the normal size"></div>
        <div class="nx-tp">
          <button type="button" class="nx-round nx-pp">${ICON.play}</button>
          <span class="t">0:00</span>
          <button type="button" class="nx-round nx-loop" aria-pressed="false" aria-label="Loop this line" title="Loop this line (L)">${ICON.loop}</button>
          <button type="button" class="nx-round nx-rate" title="Playback speed (S)"></button>
          <label class="nx-vol">${ICON.sound}<span class="sr-only">Volume</span><input type="range" min="0" max="100"></label>
        </div>
        <div class="nx-pad-host"></div>
        <div class="nx-do">
          <button type="button" class="nx-go small nx-check">Check<span class="more"> answer</span></button>
          <button type="button" class="nx-ghost nx-show" title="Show who sings this line (V)">${EYE}<span>Show answer</span></button>
        </div>
      </div>
      <div class="nx-toast" hidden><span></span><button type="button" class="nx-chip">Undo</button></div>
    </div>`;

  const lines = $('.nx-lines', root);
  const sheetBox = $('.nx-song', root);
  const flip = $('.nx-flip', root);
  const stage = $('.nx-stage', root);
  const dock = $('.nx-dock', root);
  const toast = $('.nx-toast', root);
  const followBtn = $('.nx-follow', root);
  const vol = $<HTMLInputElement>('.nx-vol input', root);
  const seek = $('.nx-seek', root);

  let shown = false;
  let rows: PlayRow[] = [];
  let drawn = new Map<string, { el: HTMLElement; sig: string }>();
  let structure = '';
  let sel: Slot | null = null;
  let pad: Pad | null = null;
  let wordless = false;
  /** They chose a line while paused, so Play starts there, not where it stopped. */
  let startAtSel = false;
  let following = true;
  let lastActive: Slot | null = null;
  let lastPickAt = 0;
  /** When a line was chosen to answer while the song plays on; 0 when none is. */
  let heldAt = 0;
  let celebrated = true;
  let advance = 0;
  let queued = false;
  let poll = 0;
  let undoTimer = 0;
  let playing: boolean | null = null;
  let second = -1;
  let confirmReveal = false;
  let awaited: MenuSong | null = null;
  /** Set while Play has been pressed and no sound has come yet. */
  let starting = 0;

  const visible = () => rows.map((r) => r.slot);
  const rowOf = (slot: Slot | null) => rows.find((r) => r.slot === slot);
  const label = (slot: Slot) => {
    const r = rowOf(slot);
    return r?.text.length ? r.text.join(' / ') : `Line ${r?.n ?? ''}`;
  };
  const rhythmOpen = () => document.querySelector('.whosings') !== null;

  const results = createResults(root.firstElementChild as HTMLElement, {
    lines: visible, label, selected: () => sel,
    goTo: (slot) => { select(slot); resume(); if (!player.isPlaying()) playFromHere(); },
    replay: () => {
      const undo = snapshotPicks();
      const had = state.slots.some((s) => s.choices.length);
      extras.replay();
      if (had) sayCleared(undo);
      resume();
      startAtSel = false;
      const first = visible()[0];
      lastActive = first ?? null;
      if (first) select(first);
      lines.scrollTop = 0;
      sheetBox.scrollTop = 0;
    },
  });

  // ─── Sizes ────────────────────────────────────────────────────────
  const frame = root.firstElementChild as HTMLElement;
  let sizes = parseSizes(getStorage('nx-sizes'));

  function applySizes(): void {
    frame.style.setProperty('--side', `${sizes.side}px`);
    frame.style.setProperty('--song', `${sizes.song * 100}%`);
    frame.style.setProperty('--ts', String(sizes.text));
    frame.classList.toggle('song-away', sizes.song === 0);
    // Nine big buttons on a short screen would leave no room for the lines.
    let pad = sizes.pad;
    frame.style.setProperty('--ps', String(pad));
    while (pad > 1 && dock.offsetHeight > frame.offsetHeight * 0.6) {
      pad = Math.max(1, pad - 0.05);
      frame.style.setProperty('--ps', String(pad));
    }
    for (const part of ['side', 'song', 'pad'] as const) {
      const grip = $(`.nx-grip.${part}`, frame);
      const [value, text] = part === 'side' ? [sizes.side, `${sizes.side} pixels`]
        : [Math.round(sizes[part] * 100), part === 'song' && !sizes.song ? 'Hidden' : `${Math.round(sizes[part] * 100)}%`];
      grip.setAttribute('aria-valuenow', String(value));
      grip.setAttribute('aria-valuetext', text);
    }
  }
  function resize(next: Partial<Sizes>, done = true): void {
    sizes = { ...sizes, ...next };
    applySizes();
    if (!done) return;
    setStorage('nx-sizes', JSON.stringify(sizes));
    center(false);
    centerSheet(false);
  }
  function grip(part: 'side' | 'song' | 'pad', by: (from: number, dx: number, dy: number) => number, step: number): void {
    const el = $(`.nx-grip.${part}`, frame);
    let from: { x: number; y: number; value: number } | null = null;
    // Space stays on play and pause after a drag.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      from = { x: e.clientX, y: e.clientY, value: sizes[part] };
    });
    el.addEventListener('pointermove', (e) => {
      if (from) resize({ [part]: fitSize(part, by(from.value, e.clientX - from.x, e.clientY - from.y)) }, false);
    });
    const end = () => { if (from && from.value !== sizes[part]) resize({}); from = null; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('dblclick', () => resize({ [part]: NORMAL[part] }));
    el.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      e.stopPropagation();
      // Left makes the sheet on the right wider.
      const change = part === 'song' ? -dir : dir;
      const at = sizes[part];
      // From put away to its narrowest, and back, in one press.
      const next = part === 'song' && at === 0 ? (change > 0 ? 0.2 : 0)
        : part === 'song' && at <= 0.2 && change < 0 ? 0 : at + change * step;
      resize({ [part]: fitSize(part, next) });
    });
  }
  grip('side', (v, dx) => v + dx, 20);
  grip('song', (v, dx) => v - dx / $('.nx-two', frame).clientWidth, 0.04);
  let padPerPx = 0;
  $('.nx-grip.pad', frame).addEventListener('pointerdown', () => { padPerPx = sizes.pad / Math.max(40, $('.nx-pad-host', dock).offsetHeight); });
  grip('pad', (v, _dx, dy) => v - dy * padPerPx, 0.1);

  // ─── Drawing ──────────────────────────────────────────────────────
  let album: typeof import('../album') | null = null;
  /** Goes up with every outfit picked here, so the lines are drawn again. */
  let changes = 0;
  const isKnown = (s: Slot) => s.state === SlotState.Correct || s.revealed;

  function signature(r: PlayRow): string {
    const s = r.slot;
    return [s === sel, state.jpLyrics, state.hints, !!album, changes, s.state, s.revealed, s.choices.join('.'),
      (isKnown(s) ? s.ans : s.choices).map(colorOf).join()].join('|');
  }

  function facesOf(ids: number[], cls = ''): HTMLElement {
    const box = make('span', `nx-faces ${cls}`);
    ids.slice(0, 5).forEach((id) => box.append(memberFace(id)));
    if (ids.length > 5) box.append(make('span', 'more', `+${ids.length - 5}`));
    return box;
  }

  /** Singers as pictures on their own colours, or faces where somebody has none. */
  function singersOf(ids: number[], pictures: boolean, cls = ''): HTMLElement {
    const urls = pictures && state.song && album ? album.dressed({ ...state.song, group: state.group }, ids) : [];
    if (!urls.length || urls.some((u) => !u)) return facesOf(ids, cls);
    const box = make('span', `nx-cut ${cls}`);
    ids.forEach((id, i) => {
      const spot = make('span', 'nx-girl');
      spot.style.setProperty('--c', colorOf(id));
      const img = make('img', '') as HTMLImageElement;
      img.alt = nameOf(id);
      img.draggable = false;
      img.onerror = () => spot.replaceWith(memberFace(id));
      img.src = urls[i]!;
      spot.append(img);
      box.append(spot);
    });
    return box;
  }

  function who(slot: Slot): HTMLElement {
    const box = make('span', 'nx-who');
    const answer = slot.revealed && slot.state !== SlotState.Correct;
    // More than three wouldn't leave a phone room for the words.
    const pictures = slot.choices.length + (answer ? slot.ans.length : 0) <= 3;
    if (state.hints && slot.state !== SlotState.Correct) {
      box.append(make('span', 'cnt', slot.ans.length === 1 ? 'Solo' : `${slot.ans.length} singers`));
    }
    if (slot.choices.length) box.append(singersOf(slot.choices, pictures, slot.state === SlotState.Wrong ? 'wrong' : ''));
    else if (!slot.revealed) box.append(make('span', 'q', '?'));
    if (slot.state !== SlotState.Idle) {
      const right = slot.state === SlotState.Correct;
      const mark = make('span', `nx-tick ${right ? 'y' : 'n'}`, right ? '✓' : '✕');
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', right ? 'Right' : 'Not it');
      box.append(mark);
    }
    if (answer) box.append(singersOf(slot.ans, pictures, 'answer'));
    return box;
  }

  function paint(el: HTMLElement, slot: Slot): void {
    const colours = slot.ans.map(colorOf);
    el.style.setProperty('--c1', colours[0]);
    el.style.setProperty('--wash', colours.length > 1 ? `linear-gradient(90deg,${colours.join(',')})` : `linear-gradient(${colours[0]},${colours[0]})`);
  }

  function rowClass(r: PlayRow): string {
    const s = r.slot;
    return `${s === sel ? ' sel' : ''}${isKnown(s) ? ' known' : ''}${s.state === SlotState.Correct ? ' ok' : ''}`;
  }

  function lyricRow(r: PlayRow): HTMLElement {
    const el = make('button', `nx-ln ${rowClass(r)}`);
    const swap = state.jpLyrics && r.jp.length > 0;
    const main = swap ? r.jp : r.text;
    const under = swap ? r.text : r.jp;
    const words = make('span', 'ly');
    for (const t of main.length ? main : ['♪']) {
      const tx = make('span', 'tx', t);
      if (isKnown(r.slot)) {
        // Lit the way the lyric sheet lights it, and it stays lit.
        tx.classList.add('lyric', 'lyric-active', `group-${state.group}`);
        applyRevealClasses(tx, { ...r.slot.mapping, id: coveredIds(r.slot)[0], ans: r.slot.ans });
      }
      // The space is where the row may wrap.
      words.append(tx, ' ');
    }
    if (r.slot === sel && under.length) words.append(make('span', 'jp', under.join('\n')));
    if (r.slot.state === SlotState.Correct && r.slot === sel) words.append(make('span', 'jp', mapToLabel(state.group, r.slot.ans)));
    const time = make('span', 'tm', toTimeStr(r.start));
    time.title = 'Play from here';
    el.append(time, words);
    if (r.slot === sel) {
      const again = make('span', 'nx-again');
      again.innerHTML = ICON.play;
      again.title = 'Play this line';
      el.append(again);
    }
    el.append(who(r.slot));
    return el;
  }

  function block(r: PlayRow): HTMLElement {
    const el = make('button', `nx-bl ${rowClass(r)}`);
    el.style.setProperty('--d', String(r.end - r.start));
    el.append(make('b', '', String(r.n)), who(r.slot));
    el.setAttribute('aria-label', `Line ${r.n}, ${toTimeStr(r.start)}`);
    return el;
  }

  function build(r: PlayRow): HTMLElement {
    const el = wordless ? block(r) : lyricRow(r);
    (el as HTMLButtonElement).type = 'button';
    el.dataset.k = r.key;
    if (r.slot.ans.length && isKnown(r.slot)) paint(el, r.slot);
    if (r.slot === sel) el.setAttribute('aria-current', 'true');
    if (isNow(r)) el.classList.add('now');
    return el;
  }

  let clock = -1;
  const isNow = (r: PlayRow) => clock >= r.start && clock < r.end;

  function drawStage(): void {
    stage.hidden = !wordless || !sel;
    const r = rowOf(sel);
    if (stage.hidden || !r) return;
    const s = r.slot;
    stage.className = `nx-stage ${rowClass(r)}`;
    if (stage.classList.contains('known')) paint(stage, s);
    const len = r.end - r.start;
    const text = make('div', 'about');
    text.append(make('h2', '', `${toTimeStr(r.start)} to ${toTimeStr(r.end)}`));
    text.append(make('p', '', s.state === SlotState.Correct ? mapToLabel(state.group, s.ans)
      : `${len < 2 ? 'A quick one' : `${Math.round(len)} seconds`}. Listen, then pick who you hear.`));
    const play = make('button', 'nx-hear') as HTMLButtonElement;
    play.type = 'button';
    play.innerHTML = `${ICON.play}<span>Hear line ${r.n}</span>`;
    play.addEventListener('click', () => { startAtSel = false; player.play(r.start); settlePlaying(); });
    const num = make('div', 'num', String(r.n));
    num.append(make('small', '', `of ${visible().length}`));
    stage.replaceChildren(num, text, play, who(s));
  }

  function rebuild(): void {
    rows = state.song ? buildRows({ slots: state.slots, lyrics: state.lyrics, diff: state.diff }) : [];
    wordless = !hasWords(state.lyrics);
    root.firstElementChild!.classList.toggle('wordless', wordless);
    drawn = new Map();
    lines.classList.toggle('blocks', wordless);
    const place = (r: PlayRow, into: HTMLElement) => {
      const el = build(r);
      drawn.set(r.key, { el, sig: signature(r) });
      into.append(el);
    };
    const list = visible();
    if (!sel || !list.includes(sel)) {
      // A regenerated or re-filtered board: stay on the same spot in the song.
      const at = sel?.range[0];
      sel = (at !== undefined ? list.find((s) => s.range[0] >= at) : undefined) ?? nextOpen(list, null) ?? list[0] ?? null;
    }
    const into = document.createDocumentFragment();
    if (wordless) {
      for (const group of passages(rows)) {
        const box = make('section', 'nx-passage');
        box.append(make('span', 'tm', toTimeStr(group[0].start)));
        const run = make('div', 'run');
        group.forEach((r) => place(r, run));
        box.append(run);
        into.append(box);
      }
    } else {
      rows.forEach((r) => place(r, into as unknown as HTMLElement));
    }
    lines.replaceChildren(into);
    if (!rows.length) lines.append(make('p', 'nx-empty', 'This song has no lines to guess yet.'));
    else if (isNewcomer()) {
      const more = state.slots.length > rows.length ? ' Higher levels have more lines.' : '';
      const how = make('p', 'nx-how');
      how.append(make('b', '', 'Play the song, pick who you hear, then check.'), ` Lines everyone sings aren't asked.${more}`, make('span', 'keys-only', ' Missed one? Press ↑.'));
      lines.prepend(how);
    }

    pad = sel ? buildPad(sel, pick) : null;
    queueMicrotask(applySizes);
    $('.nx-pad-host', root).replaceChildren(...(pad ? [pad.el] : []));
    drawSegments();
    drawMarks();
  }

  function isNewcomer(): boolean {
    return getStorage(PICKED_KEY) === null && loadHistory().length === 0;
  }

  /** The how-to has done its job after one pick; the lines stay where they are. */
  function dropHowTo(): void {
    const how = lines.querySelector<HTMLElement>('.nx-how');
    if (!how) return;
    setStorage(PICKED_KEY, '1');
    const by = Math.min(lines.scrollTop, how.offsetHeight);
    how.remove();
    lines.scrollTop -= by;
  }

  function drawSegments(): void {
    const seg = $('.nx-seg', root);
    let before = 0;
    seg.replaceChildren(...DIFFS.map((d) => {
      const n = state.slots.filter((s) => s.diff <= d).length;
      const b = make('button', '', getDiffLabel(d)) as HTMLButtonElement;
      b.type = 'button';
      b.disabled = n === before;
      b.append(make('small', '', !n ? 'none' : b.disabled ? 'same' : `${n} lines`));
      b.setAttribute('aria-pressed', String(d === state.diff));
      b.addEventListener('click', () => hooks.setDiff(d));
      before = n;
      return b;
    }));
  }

  /** Lines along the seek bar: filled once right. */
  function drawMarks(): void {
    const dur = player.getDuration() || Math.max(1, ...rows.map((r) => r.end));
    $('.marks', seek).replaceChildren(...rows.map((r) => {
      const i = make('i', r.slot.state === SlotState.Correct ? 'y' : '');
      i.style.left = `${(r.start / dur) * 100}%`;
      i.style.width = `${((r.end - r.start) / dur) * 100}%`;
      return i;
    }));
  }

  /** There is one lyric sheet, with all its colouring, and it goes to whichever
   *  view is up. The timing editor works on classic's board, so it stays there. */
  function placeSheet(): void {
    const sheet = classic('lyrics');
    const home = shown && !state.editMode ? sheetBox : classic('lyrics-container');
    if (sheet && home && sheet.parentElement !== home) home.append(sheet);
    sheetBox.classList.toggle('calls', state.calls);
    sheetBox.classList.toggle('both', prefs.bothScripts.get());
    sheetBox.classList.toggle('native', state.jpLyrics);
  }

  /** Mark the line being answered on the sheet, so the two columns read as one song. */
  function markSheet(): void {
    const ids = sel ? coveredIds(sel) : [];
    for (const l of state.lyrics) {
      l.element?.classList.toggle('nx-cur', l.src !== 'calls' && !!l.mapping && ids.includes(l.mapping.id));
    }
  }

  function centerSheet(smooth: boolean, at = sheetBox.querySelector<HTMLElement>('.nx-cur')): void {
    if (!at || !sheetBox.clientHeight) return;
    const top = at.getBoundingClientRect().top - sheetBox.getBoundingClientRect().top + sheetBox.scrollTop;
    sheetBox.scrollTo({ top: top - sheetBox.clientHeight / 2, behavior: smooth ? 'smooth' : 'auto' });
  }

  function update(): void {
    placeSheet();
    drawBar();
    const boardChanged = state.slots !== boardSlots || state.slots[0]?.element !== boardEl;
    if (boardChanged) restoreMarks();
    const shape = `${state.song?.id}|${state.diff}|${state.editMode}|${state.singers.join()}|${state.singers.map(colorOf).join()}`;
    const rebuilt = shape !== structure || boardChanged;
    if (rebuilt) {
      structure = shape;
      boardSlots = state.slots;
      boardEl = state.slots[0]?.element ?? null;
      rebuild();
      drawStage();
      requestAnimationFrame(() => center(false));
    } else {
      for (const r of rows) {
        const was = drawn.get(r.key)!;
        const sig = signature(r);
        if (sig === was.sig) continue;
        const el = build(r);
        was.el.replaceWith(el);
        drawn.set(r.key, { el, sig });
      }
      drawStage();
      drawMarks();
    }
    markSheet();
    results.refresh();
    const p = progressOf(visible());
    const score = $('.nx-score', root);
    score.textContent = String(p.cleared);
    score.append(make('small', '', `of ${p.total} ${p.total === 1 ? 'line' : 'lines'}`));
    $('.nx-waiting', root).textContent = p.waiting ? `${p.waiting} picked, not checked` : '';
    const cleared = sel?.state === SlotState.Correct;
    pad?.show(sel, cleared);
    const check = $<HTMLButtonElement>('.nx-check', dock);
    const says = cleared ? (p.open.length ? 'Next line' : 'See result') : 'Check answer';
    if (check.textContent !== says) {
      if (cleared) check.textContent = says;
      else check.replaceChildren('Check', make('span', 'more', ' answer'));
    }
    check.setAttribute('aria-label', says);
    check.disabled = !sel;
    const show = $<HTMLButtonElement>('.nx-show', dock);
    show.disabled = !sel || cleared;
    show.setAttribute('aria-pressed', String(!!sel?.revealed));
    $('span', show).textContent = sel?.revealed ? 'Hide answer' : 'Show answer';
    const looping = extras.loopedSlot() !== null;
    $('.nx-loop', dock).setAttribute('aria-pressed', String(looping));
    $('.nx-rate', dock).textContent = rateLabel(player.getRate());
    $('.nx-rate', dock).setAttribute('aria-label', `Playback speed ${rateLabel(player.getRate())}`);

    // The last line coming right is the one moment worth stopping for.
    const all = p.total > 0 && p.open.length === 0;
    // Dropping to a level that's already cleared isn't it.
    if (rebuilt) celebrated = all;
    if (all && !celebrated) {
      celebrated = true;
      warmWin();
      const song = state.song?.id;
      setTimeout(() => { if (shown && state.song?.id === song && !progressOf(visible()).open.length) results.open(); }, 700);
    } else if (!all) {
      celebrated = false;
    }
  }
  let boardSlots: Slot[] | null = null;
  let boardEl: HTMLElement | null = null;

  function queueUpdate(): void {
    if (queued || !shown) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (shown && state.song && !awaited) update(); });
  }

  function center(smooth = true): void {
    // While the song plays, the sheet keeps its own place.
    if (!player.isPlaying()) centerSheet(smooth);
    const el = sel && drawn.get(`s${sel.id}`)?.el;
    if (!el) return;
    const top = el.getBoundingClientRect().top - lines.getBoundingClientRect().top + lines.scrollTop;
    lines.scrollTo({ top: top - lines.clientHeight / 2 + el.offsetHeight / 2, behavior: smooth ? 'smooth' : 'auto' });
  }

  // ─── Choosing a line ──────────────────────────────────────────────
  function select(slot: Slot, smooth = true, move = true): void {
    if (slot === sel) return;
    sel = slot;
    clearTimeout(advance);
    update();
    if (move) center(smooth);
  }

  /** `seek` takes the song along. Otherwise it plays on, and a pick brings the choice back to it. */
  function step(by: number, seek: boolean): void {
    const list = visible();
    if (!list.length) return;
    const at = sel ? list.indexOf(sel) : -1;
    const to = list[Math.max(0, Math.min(list.length - 1, at + by))];
    if (seek || !player.isPlaying()) { goToLine(to); return; }
    if (to === sel) return;
    const time = player.getCurrentTime();
    if (following && state.autoscroll && to === lineToFollow(list, null, time)) { backToSong(); return; }
    holdLine(to);
    center();
  }

  /** Answer a line while the song plays on. It stays chosen until it has a pick. */
  function holdLine(slot: Slot): void {
    heldAt = performance.now();
    followBtn.hidden = false;
    select(slot, false, false);
  }

  /** A line chosen by hand: the song goes there too if it's playing. */
  function goToLine(slot: Slot): void {
    if (extras.loopedSlot() !== slot) extras.clearLoop();
    select(slot);
    if (player.isPlaying()) {
      resume();
      lastActive = slot;
      player.play(slot.range[0]);
    } else {
      startAtSel = true;
    }
  }

  function playLine(slot: Slot): void {
    goToLine(slot);
    if (!player.isPlaying()) playFromHere();
  }

  function resume(): void {
    following = true;
    heldAt = 0;
    followBtn.hidden = true;
  }

  /** Both columns go back to where the song is, even if that line is already selected. */
  function backToSong(): void {
    resume();
    const started = visible().filter((s) => s.range[0] <= player.getCurrentTime());
    const at = extras.loopedSlot() ?? started[started.length - 1] ?? visible()[0];
    if (!at) return;
    lastActive = at;
    select(at);
    center();
    centerSheet(true, sheetBox.querySelector<HTMLElement>('.lyric-active:not(.call)') ?? undefined);
  }

  // ─── Answering ────────────────────────────────────────────────────
  function pick(value: string): void {
    if (!sel?.element || sel.state === SlotState.Correct) return;
    const twin = sel.element.querySelector<HTMLElement>(`.slot-body button[data-value="${value}"]:not(.disabled)`);
    if (!twin) return;
    lastPickAt = performance.now();
    pickSinger(twin, sel);
    dropHowTo();
    clearMark(sel);
  }

  function say(text: string, undo?: () => void): void {
    clearTimeout(undoTimer);
    $('span', toast).textContent = text;
    const b = $<HTMLButtonElement>('button', toast);
    b.hidden = !undo;
    b.onclick = () => { toast.hidden = true; undo?.(); };
    toast.hidden = false;
    undoTimer = window.setTimeout(() => { toast.hidden = true; }, undo ? UNDO_MS : 2400);
  }

  function check(): void {
    if (!sel) return;
    if (sel.state === SlotState.Correct) {
      const next = nextOpen(visible(), sel);
      if (next) goToLine(next);
      else results.open();
      return;
    }
    if (!sel.choices.length) {
      shake($('.nx-who-pad', dock));
      announce('Pick a singer first');
      say('Pick who you hear first');
      return;
    }
    const line = sel;
    checkSlot(line);
    // A held line that turns out right is done with, even if its pick was made earlier.
    if (heldAt && (line.state as SlotState) === SlotState.Correct) lastPickAt = performance.now();
    if ((line.state as SlotState) !== SlotState.Correct) {
      const el = wordless ? stage : drawn.get(`s${line.id}`)?.el;
      if (el) shake(el);
      return;
    }
    const next = nextOpen(visible(), line);
    // The song moves the selection itself while it plays.
    if (next && !player.isPlaying()) {
      advance = window.setTimeout(() => { if (sel === line && !player.isPlaying()) { select(next); startAtSel = true; } }, ADVANCE_MS);
    }
  }

  function checkAll(): void {
    if (visible().some((s) => s.choices.length)) checkChoices();
    else say('Nothing picked yet');
  }

  function openResults(): void {
    if (progressOf(visible()).waiting) checkChoices();
    celebrated = true;
    results.open();
  }

  function reset(): void {
    if (!state.slots.some((s) => s.choices.length || s.revealed)) { say('Nothing picked yet'); return; }
    const undo = snapshotPicks();
    resetChoices();
    sayCleared(undo);
  }

  function sayCleared(undo: () => void): void {
    // Getting a cleared song back isn't clearing it.
    say('All your picks are cleared', () => { undo(); celebrated = true; });
  }

  // ─── Playback ─────────────────────────────────────────────────────
  function setStarting(on: boolean): void {
    clearTimeout(starting);
    starting = on ? window.setTimeout(() => setStarting(false), START_WAIT_MS) : 0;
    const b = $('.nx-pp', dock);
    b.classList.toggle('starting', on);
    b.setAttribute('aria-label', on ? 'Loading' : playing ? 'Pause' : 'Play');
  }

  function setPlaying(on: boolean): void {
    if (starting && (on || player.hasFailed())) setStarting(false);
    if (on === playing) return;
    playing = on;
    const b = $('.nx-pp', dock);
    b.innerHTML = on ? ICON.pause : ICON.play;
    b.setAttribute('aria-label', on ? 'Pause' : 'Play');
    root.classList.toggle('playing', on);
    if (!on) followBtn.hidden = true;
  }

  function settlePlaying(): void {
    setPlaying(player.isPlaying());
    hooks.syncPlayPause();
  }

  function playFromHere(): void {
    if (awaited || starting) return;
    const from = startAtSel && sel ? sel.range[0] : undefined;
    startAtSel = false;
    if (!player.isPlaying()) resume();
    const wanted = !player.isPlaying();
    hooks.togglePlay(from);
    setPlaying(player.isPlaying());
    if (wanted && !playing) setStarting(true);
  }

  function drawClock(time: number, duration: number): void {
    const frac = duration > 0 ? Math.min(1, time / duration) : 0;
    $('.head', seek).style.left = `${frac * 100}%`;
    const s = Math.floor(time);
    if (s !== second) {
      second = s;
      $('.t', dock).textContent = toTimeStr(time);
      seek.setAttribute('aria-valuenow', String(s));
      seek.setAttribute('aria-valuemax', String(Math.round(duration)));
      seek.setAttribute('aria-valuetext', toTimeStr(time));
    }
    clock = time;
    for (const r of rows) {
      const el = drawn.get(r.key)?.el;
      if (!el) continue;
      const now = isNow(r);
      if (now !== el.classList.contains('now')) el.classList.toggle('now', now);
      if (!now) continue;
      const pr = String((time - r.start) / (r.end - r.start));
      el.style.setProperty('--pr', pr);
    }
    const r = rowOf(sel);
    if (wordless && r) stage.style.setProperty('--pr', String(Math.max(0, Math.min(1, (time - r.start) / (r.end - r.start)))));
  }

  function seekTo(time: number): void {
    if (awaited) return;
    const t = Math.max(0, Math.min(player.getDuration() || 0, time));
    extras.leaveLoop(t);
    startAtSel = false;
    if (player.isPlaying()) { resume(); player.play(t); return; }
    player.pause(t);
    drawClock(t, player.getDuration());
    const at = visible().find((s) => t < s.range[1]);
    if (at) select(at);
  }

  // ─── Options ──────────────────────────────────────────────────────
  const menu = make('div', 'nx-only');
  menu.id = 'nx-play-menu';
  menu.setAttribute('popover', '');
  menu.setAttribute('aria-label', 'Options');
  document.body.append(menu);

  let choosing = false;
  /** Focus stays where it was, or goes to `to`: redrawing under the keyboard would drop it back to the page. */
  function fillMenu(items: HTMLElement[], to = -1): void {
    const focusable = () => [...menu.querySelectorAll<HTMLElement>('a, button, input')];
    const at = to >= 0 ? to : focusable().indexOf(document.activeElement as HTMLElement);
    menu.replaceChildren(...items);
    if (at >= 0) focusable()[at]?.focus({ preventScroll: true });
  }

  /** The options turned over to what this song's singers wear. */
  function drawOutfits(first = false): void {
    if (!album || !state.song) return;
    const song = { ...state.song, group: state.group };
    const back = make('button', 'nx-of-back') as HTMLButtonElement;
    back.innerHTML = `${ICON.back}<span>Outfits for this song</span>`;
    back.setAttribute('aria-label', 'Back to options');
    back.addEventListener('click', () => { choosing = false; drawMenu(true); });
    fillMenu([back, ...album.songChoices(song).map(({ id, name, pic, on }) => {
      const b = make('button', 'nx-of') as HTMLButtonElement;
      const face = make('i', '');
      if (pic) face.style.backgroundImage = `url(${pic})`;
      b.append(face, make('span', '', name));
      if (on) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => {
        album!.wearSong(song, id);
        changes++;
        drawOutfits();
        update();
      });
      return b;
    })], first ? 0 : -1);
    menu.querySelectorAll('button').forEach((b) => { b.type = 'button'; });
    if (first) menu.scrollTop = 0;
  }

  function drawMenu(backFromOutfits = false): void {
    if (choosing) { drawOutfits(); return; }
    const item = (text: string, onClick: () => void, pressed?: boolean, cls = '') => {
      const b = make('button', cls, text) as HTMLButtonElement;
      b.type = 'button';
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('click', onClick);
      return b;
    };
    const items: HTMLElement[] = state.editMode ? [] : [
      item('Check every line', () => { menu.hidePopover(); checkAll(); }, undefined, 'small-only'),
      item('Reset my picks', () => { menu.hidePopover(); reset(); }, undefined, 'small-only'),
    ];
    const outfits = album && state.song && !state.editMode && album.songChoices({ ...state.song, group: state.group }).length
      ? item('Outfits for this song', () => { choosing = true; drawOutfits(true); }, undefined, 'nx-of-open') : null;
    if (outfits) items.push(outfits);
    for (const m of MENU) {
      if (m.id === 'whosings-button' && import.meta.env.VITE_APP_MODE !== 'kpop') {
        const guide = make('a', '', 'Voice guide') as HTMLAnchorElement;
        guide.href = 'guide.html';
        items.push(guide);
      }
      const btn = classic(m.id);
      if (!btn || btn.style.display === 'none') continue;
      const text = typeof m.label === 'string' ? m.label : m.label();
      items.push(item(text, () => {
        if (!m.toggle) menu.hidePopover();
        btn.click();
        if (m.id === 'edit-toggle') window.dispatchEvent(new Event('resize'));
        if (m.id === 'themed') tint();
        if (m.toggle) drawMenu();
        queueUpdate();
      }, m.toggle ? btn.getAttribute('aria-pressed') === 'true' : undefined));
      if (m.id === 'lyrics-jp-toggle') {
        const on = prefs.bothScripts.get();
        const native = text.replace(' lyrics', '');
        const label = state.jpLyrics ? `Romaji under the ${native} in the lyrics panel` : `${native} under the romaji in the lyrics panel`;
        items.push(item(label, () => { prefs.bothScripts.set(!on); drawMenu(); queueUpdate(); }, on));
      }
      if (m.id === 'autoscroll') {
        const on = prefs.arrowsSeek.get();
        items.push(item('Arrow keys move the song', () => { prefs.arrowsSeek.set(!on); drawMenu(); }, on, 'keys-only'));
      }
      if (m.id === 'lyrics-jp-toggle' || (m.id === 'global-hints' && classic('lyrics-jp-toggle')?.style.display === 'none')) {
        const on = state.globalReveal;
        items.push(item(confirmReveal && !on ? 'Show them all? Tap again' : 'Show every singer', () => {
          if (!on && !confirmReveal) confirmReveal = true;
          else { confirmReveal = false; hooks.setReveal(!on); }
          drawMenu();
        }, on));
      }
    }
    for (const [part, name] of [['text', 'Text size'], ['pad', 'Singer buttons']] as const) {
      const row = make('div', `nx-size ${part}`);
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', name);
      const button = (dir: 1 | -1) => {
        const b = item(dir > 0 ? '+' : '−', () => { resize({ [part]: stepSize(part, sizes[part], dir) }); drawMenu(); });
        b.setAttribute('aria-label', `${name}: ${dir > 0 ? 'larger' : 'smaller'}`);
        (b as HTMLButtonElement).disabled = stepSize(part, sizes[part], dir) === sizes[part];
        return b;
      };
      row.append(make('span', '', name), button(-1), make('span', 'at', `${Math.round(sizes[part] * 100)}%`), button(1));
      items.push(row);
    }
    if (!isNormal(sizes)) items.push(item('Reset sizes', () => { resize({ ...NORMAL }); drawMenu(); }));
    const volume = make('label', 'nx-vol small-only');
    volume.innerHTML = `${ICON.sound}<span class="sr-only">Volume</span><input type="range" min="0" max="100">`;
    const input = $<HTMLInputElement>('input', volume);
    input.value = vol.value;
    input.addEventListener('input', () => setVolume(input.value));
    items.push(volume);
    fillMenu(items);
    if (backFromOutfits) outfits?.focus();
  }
  menu.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') { confirmReveal = false; choosing = false; drawMenu(); }
  });

  function setVolume(value: string): void {
    vol.value = value;
    const slider = classic('volume-slider') as HTMLInputElement | null;
    if (!slider) return;
    slider.value = value;
    slider.dispatchEvent(new Event('input'));
  }

  function barButton(cls: string, html: string, onClick: (() => void) | null): HTMLButtonElement {
    const b = make('button', cls) as HTMLButtonElement;
    b.type = 'button';
    b.innerHTML = html;
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  const options = barButton('nx-pill nx-options', `${SLIDERS}<span>Options</span>`, null);
  options.setAttribute('popovertarget', menu.id);
  options.setAttribute('aria-label', 'Options');
  const back = barButton('nx-pill nx-back', `${ICON.back}<span>Songs</span>`, () => { location.hash = ''; });
  back.setAttribute('aria-label', 'Songs');
  const songButtons = [
    barButton('nx-pill wide-only', 'Reset', reset),
    barButton('nx-pill wide-only', 'Check all', checkAll),
    barButton('nx-pill', 'Results', openResults),
  ];
  const stopEditing = barButton('nx-pill nx-stop-edit', '<span>Stop<span class="more"> editing</span></span>', () => {
    classic('edit-toggle')?.click();
    window.dispatchEvent(new Event('resize'));
  });
  stopEditing.setAttribute('aria-label', 'Stop editing');
  let barFor: 'song' | 'editor' | null = null;

  /** The editor has its own buttons on classic's board; the bar only has to end it. */
  function drawBar(): void {
    const on = state.editMode ? 'editor' : 'song';
    if (on === barFor) return;
    const had = document.activeElement === stopEditing;
    barFor = on;
    setBarContent(back, make('span', 'nx-gap'), ...(on === 'editor' ? [stopEditing] : songButtons), options);
    if (had) options.focus();
  }

  // ─── Events ───────────────────────────────────────────────────────
  // A click doesn't take focus, and takes it off a button reached with Tab, so
  // Space goes on playing and pausing after it.
  const keepFocusOff = (e: Event) => {
    if (!shown || !(e.target as Element).closest('button')) return;
    e.preventDefault();
    const on = document.activeElement;
    if (on instanceof HTMLElement && on.matches('button, a')) on.blur();
  };
  for (const el of [root, menu, document.getElementById('nx-bar')]) el?.addEventListener('mousedown', keepFocusOff);
  lines.addEventListener('click', (e) => {
    const key = (e.target as Element).closest<HTMLElement>('[data-k]')?.dataset.k;
    const r = rows.find((x) => x.key === key);
    if (!r) return;
    // The first press chooses a line; a press on the chosen one plays it.
    if (r.slot === sel || (e.target as Element).closest('.tm')) playLine(r.slot);
    else if (player.isPlaying()) holdLine(r.slot);
    else goToLine(r.slot);
  });
  // A line on the sheet starts the song there by itself; bring the answer along.
  sheetBox.addEventListener('click', (e) => {
    const l = state.lyrics.find((x) => x.element && x.element === (e.target as Element).closest('.lyric'));
    if (!l?.mapping) return;
    const id = l.mapping.id;
    const slot = visible().find((s) => coveredIds(s).includes(id));
    startAtSel = false;
    extras.leaveLoop(l.mapping.range[0]);
    resume();
    lastActive = slot ?? null;
    if (slot) select(slot);
    settlePlaying();
  });
  sheetBox.addEventListener('scroll', () => { state.controls.lastLyricScroll = Date.now(); });
  flip.addEventListener('click', () => {
    const on = root.firstElementChild!.classList.toggle('reading');
    flip.textContent = on ? 'Lines' : 'Lyrics';
    center(false);
    centerSheet(false);
  });
  const letGo = () => {
    if (!player.isPlaying() || !following) return;
    following = false;
    followBtn.hidden = false;
  };
  lines.addEventListener('wheel', letGo, { passive: true });
  lines.addEventListener('touchmove', letGo, { passive: true });
  lines.addEventListener('pointerdown', (e) => { if (e.target === lines) letGo(); });
  followBtn.addEventListener('click', backToSong);
  $('.nx-pp', dock).addEventListener('click', playFromHere);
  $('.nx-check', dock).addEventListener('click', check);
  $('.nx-show', dock).addEventListener('click', () => { if (sel) toggleReveal(sel); });
  $('.nx-loop', dock).addEventListener('click', loop);
  $('.nx-rate', dock).addEventListener('click', () => { extras.cycleRate(); update(); });
  vol.addEventListener('input', () => setVolume(vol.value));
  const scrub = (e: PointerEvent) => {
    const r = seek.getBoundingClientRect();
    seekTo(((e.clientX - r.left) / r.width) * player.getDuration());
  };
  seek.addEventListener('pointerdown', (e) => { seek.setPointerCapture(e.pointerId); scrub(e); });
  seek.addEventListener('pointermove', (e) => { if (seek.hasPointerCapture(e.pointerId)) scrub(e); });
  window.addEventListener('resize', () => { if (shown) { applySizes(); center(false); } });
  onGameChange(queueUpdate);

  function loop(): void {
    if (!sel) return;
    extras.toggleLoop(sel);
    startAtSel = false;
    if (extras.loopedSlot()) lastActive = sel;
    settlePlaying();
    update();
  }

  function tint(): void { tintPage((awaited ?? state.song)?.id ?? null); }

  function drawCase(song: MenuSong | Song): void {
    const title = getSongTitle(song);
    $('.nx-side h1', root).textContent = title;
    $('.nx-note', root).hidden = song.note !== 'unsynced';
    const img = $<HTMLImageElement>('.nx-side .nx-jk', root);
    img.hidden = !song.cover;
    if (song.cover) setCoverSrc(img, song.cover);
  }

  /** Whether the song on screen can be played yet. */
  function setReady(ready: boolean): void {
    root.firstElementChild!.classList.toggle('awaiting', !ready);
    dock.inert = !ready;
    $('.nx-seg', root).inert = !ready;
    for (const b of [...songButtons, options]) b.disabled = !ready;
  }

  /** The outfits come after the board, so nobody waits for them. */
  function loadPictures(): void {
    if (album || import.meta.env.VITE_APP_MODE === 'kpop') return;
    const load = () => import('../album').then((m) => {
      m.loadAlbum();
      album = m;
      if (shown) update();
    }, () => {});
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 2000 });
    else setTimeout(load, 500);
  }

  function onSong(song: Song): void {
    loadPictures();
    awaited = null;
    setStarting(false);
    setReady(true);
    sel = null;
    structure = '';
    startAtSel = false;
    lastActive = null;
    celebrated = true;
    clock = -1;
    second = -1;
    resume();
    results.close();
    toast.hidden = true;
    drawCase(song);
    if (!shown) return;
    tint();
    update();
    drawClock(0, player.getDuration());
    lines.scrollTop = 0;
    sheetBox.scrollTop = 0;
    requestAnimationFrame(() => center(false));
  }

  return {
    onSong,

    awaitSong(song) {
      if (!song) {
        if (awaited && state.song) onSong(state.song);
        return;
      }
      if (awaited?.id === song.id) return;
      if (player.isPlaying()) player.pause();
      awaited = song;
      setReady(false);
      sel = null;
      rows = [];
      drawn = new Map();
      resume();
      results.close();
      toast.hidden = true;
      if (menu.matches(':popover-open')) menu.hidePopover();
      drawCase(song);
      root.firstElementChild!.classList.toggle('wordless', !song.hasLyrics);
      stage.hidden = true;
      lines.replaceChildren(make('p', 'nx-empty nx-loading', 'Loading the song'));
      $('.nx-score', root).textContent = '';
      $('.nx-waiting', root).textContent = '';
      $('.marks', seek).replaceChildren();
      $('.nx-rate', dock).textContent = rateLabel(player.getRate());
      drawClock(0, 0);
    },

    show() {
      shown = true;
      root.hidden = false;
      barFor = null;
      drawBar();
      vol.value = String(Math.round(prefs.volume.get() * 100));
      playing = null;
      setPlaying(player.isPlaying());
      clearInterval(poll);
      // Playback also stops for reasons no handler hears about (a lost
      // connection, the headphones' own button).
      poll = window.setInterval(() => { setPlaying(player.isPlaying()); }, 300);
      tint();
      if (!state.song || awaited) return;
      // The other view may have changed anything, a clear included, and that
      // was celebrated there.
      structure = '';
      update();
      second = -1;
      drawClock(player.getCurrentTime(), player.getDuration());
      requestAnimationFrame(() => center(false));
    },

    hide() {
      if (!shown) return;
      shown = false;
      placeSheet();
      root.hidden = true;
      clearInterval(poll);
      clearTimeout(advance);
      toast.hidden = true;
      results.close();
      if (menu.matches(':popover-open')) menu.hidePopover();
    },

    onTick(time, duration) {
      if (!shown || awaited || rhythmOpen()) return;
      setPlaying(true);
      drawClock(time, duration);
      if (!following || !state.autoscroll) return;
      const loopSlot = extras.loopedSlot();
      if (heldAt && lastPickAt < heldAt) return;
      const active = lineToFollow(visible(), sel === lastActive ? lastActive : null, time);
      if (!active || (active === lastActive && !heldAt) || (loopSlot && active !== loopSlot)) return;
      if (performance.now() - lastPickAt < PICK_HOLD_MS) return;
      if (heldAt) resume();
      lastActive = active;
      startAtSel = false;
      select(active);
    },

    onEnd() {
      setPlaying(false);
      lastActive = null;
      if (awaited || rhythmOpen()) return true;
      if (!results.isOpen() && visible().some((s) => s.choices.length)) openResults();
      return true;
    },

    onKey(e) {
      const control = (e.target as Element | null)?.closest?.('button, a, [role=button], summary');
      // Switching views moves focus to the view button. Unless focus is showing,
      // they're using the mouse and Space means play.
      if (control?.matches(':focus-visible') && (e.key === 'Enter' || e.key === ' ')) return 'native';
      if ((e.target as Element | null)?.closest?.('input[type=range]') && e.key.startsWith('Arrow')) return 'native';
      // Nothing to play or answer yet, and these mustn't reach classic's board.
      if (awaited) return e.key === '?' ? 'no' : 'native';
      if (e.key === 'Escape') {
        if (results.isOpen()) { results.close(); return 'yes'; }
        // The menu and the cards over the page close first.
        if (followBtn.hidden || menu.matches(':popover-open') || document.querySelector('.px-overlay:not([hidden])')) return 'no';
        backToSong();
        return 'yes';
      }
      if (e.key === ' ') { playFromHere(); return 'yes'; }
      const k = e.key.toLowerCase();
      if (k === 'r') { if (results.isOpen()) results.close(); else openResults(); return 'yes'; }
      if (results.isOpen()) return k === '?' ? 'no' : 'native';
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        seekTo(player.getCurrentTime() + (e.key === 'ArrowLeft' ? -2 : 2));
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        step(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey || prefs.arrowsSeek.get());
      } else if (k === 'c' || e.key === 'Enter') check();
      else if (k === 'v') { if (sel) toggleReveal(sel); }
      else if (k === 'l') loop();
      else if (k === 's') { extras.cycleRate(); update(); }
      else if (singerOfKey(e.key) !== null) {
        const id = pad?.singerOf(e.key) ?? null;
        if (id !== null) pick(String(id));
      }
      else return 'no';
      return 'yes';
    },
  };
}
