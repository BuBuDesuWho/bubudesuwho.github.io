import { buildResultShareText, scoreLines } from '../play-results';
import { getDiffLabel, getSongTitle, state } from '../game';
import { copyText, runInfo, wonBySong } from '../play-extras';
import { loadIndex } from '../config';
import { EASE, reducedMotion } from '../motion';
import { buildProgress, hasAnyPick, songStatus } from '../menu-discovery';
import { penlightWave } from '../penlights';
import { getStorage, loadHistory } from '../storage';
import { setCoverSrc } from '../thumbs';
import { SlotState, type MenuSong, type Slot } from '../types';
import { toTimeStr } from '../utils';
import { colorOf, memberFace, nameOf } from './pad';
import { progressOf, resumeLine, voiceCounts } from './play-rows';

// How a play went. Most plays end nearly all right or partly unanswered, so a
// right/wrong breakdown says little, and anything counted per member would give
// away who sings the lines that are left. With lines left this is a small sheet
// about picking up where you stopped, naming lines by their words and time only.
// A cleared song gets the full page, where the singers can finally be shown.

export interface ResultsHooks {
  lines: () => Slot[];
  /** The words of a line, or its number when the song has no lyrics. */
  label: (slot: Slot) => string;
  selected: () => Slot | null;
  goTo: (slot: Slot) => void;
  /** Clear the picks and start the song over. */
  replay: () => void;
}

export interface Results {
  open(): void;
  close(): void;
  /** The marks may have changed under an open sheet: redraw it if they did. */
  refresh(): void;
  isOpen(): boolean;
}

const LISTED = 6;
/** How long a button that asks for a second tap waits for it. */
const ASK_MS = 4000;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function button(cls: string, text: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = make('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', () => onClick(b));
  return b;
}

/** The next song in this group worth opening: never tried, else unfinished, else just the next one. */
export function pickNextSong(songs: MenuSong[], current: string, statusOf: (id: string) => string): MenuSong | null {
  const menuOf = (s: MenuSong) => s.menu ?? s.group;
  const at = songs.findIndex((s) => s.id === current);
  if (at < 0) return null;
  const rest = [...songs.slice(at + 1), ...songs.slice(0, at)]
    .filter((s) => !s.hidden && menuOf(s) === menuOf(songs[at]));
  return rest.find((s) => statusOf(s.id) === 'unplayed') ?? rest.find((s) => statusOf(s.id) === 'progress') ?? rest[0] ?? null;
}

async function goToNextSong(current: string): Promise<void> {
  const songs = await loadIndex();
  const progress = buildProgress(loadHistory(), songs);
  const next = pickNextSong(songs, current, (id) =>
    songStatus(progress.get(id), hasAnyPick(getStorage(`${id}-selections`))));
  if (next) location.hash = next.id;
}

export function createResults(root: HTMLElement, hooks: ResultsHooks): Results {
  const el = make('section', 'nx-res');
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.tabIndex = -1;
  root.append(el);
  let returnFocus: HTMLElement | null = null;
  // Someone using the mouse gets no focus back: their next Space is play, not
  // the button that opened this.
  el.addEventListener('mousedown', () => { returnFocus = null; });

  const marksOf = (slots: Slot[]) => `${state.song?.id}|${slots.map((s) => `${s.id}:${s.state}`).join()}`;
  let drawnMarks = '';

  function close(): void {
    if (el.hidden) return;
    el.hidden = true;
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  }

  function facts(slots: Slot[]): HTMLElement {
    const { best, seconds } = runInfo(slots.length);
    const { cleared, total } = progressOf(slots);
    const row = make('div', 'nx-facts');
    if (best === null) row.append(make('span', '', 'First play'));
    else if (cleared > best) row.append(make('b', '', `New best, up from ${best}`));
    else row.append(make('span', '', `Best ${best} of ${total}`));
    row.append(make('span', '', getDiffLabel()));
    if (seconds !== null && seconds >= 10) row.append(make('span', '', `${toTimeStr(seconds)} on this song`));
    return row;
  }

  function copyButton(slots: Slot[]): HTMLButtonElement {
    return button('nx-ghost', 'Copy result', (b) => {
      const song = state.song!;
      const result = scoreLines(slots.map((s) => ({ choices: s.choices, ans: s.ans })));
      const { best } = runInfo(slots.length);
      copyText(buildResultShareText({
        brand: import.meta.env.VITE_APP_MODE === 'kpop' ? 'Whoranghae' : 'BubuDesuWho',
        songTitle: getSongTitle(song), diffLabel: getDiffLabel(), result,
        newBest: best !== null && result.correct > best,
        url: `${location.host}${location.pathname}#${song.id}`,
      }), () => {
        b.textContent = 'Copied';
        setTimeout(() => { b.textContent = 'Copy result'; }, 1500);
      });
    });
  }

  /** Replaying clears the picks, so it takes a second tap. */
  function replayButton(): HTMLButtonElement {
    let asked = false;
    return button('nx-ghost', 'Play it again', (b) => {
      if (asked || !state.slots.some((s) => s.choices.length)) { close(); hooks.replay(); return; }
      asked = true;
      b.textContent = 'Clear your picks? Tap again';
      setTimeout(() => { asked = false; b.textContent = 'Play it again'; }, ASK_MS);
    });
  }

  function unfinished(slots: Slot[]): void {
    const { cleared, total, open } = progressOf(slots);
    el.className = 'nx-res part';
    el.setAttribute('aria-label', 'Progress on this song');

    const head = make('div', 'nx-res-head');
    const score = make('h2', 'nx-score', String(cleared));
    score.append(make('small', '', `of ${total} lines`));
    const shut = button('nx-round', '×', close);
    shut.setAttribute('aria-label', 'Close');
    head.append(score, facts(slots), shut);

    const strip = make('div', 'nx-strip');
    strip.setAttribute('aria-hidden', 'true');
    for (const s of slots) strip.append(make('i', s.state === SlotState.Correct ? 'y' : s.state === SlotState.Wrong ? 'n' : ''));

    const resume = resumeLine(slots, hooks.selected()) ?? open[0];
    const list = make('div', 'nx-left');
    // Start from where they stopped, so the button and the list agree.
    const from = open.indexOf(resume);
    const order = [...open.slice(from), ...open.slice(0, from)];
    for (const s of order.slice(0, LISTED)) {
      const b = button('nx-left-line', '', () => { close(); hooks.goTo(s); });
      b.append(make('span', 'tm', toTimeStr(s.range[0])), make('span', 'tx', hooks.label(s)));
      b.append(make('span', 'st', s.state === SlotState.Wrong ? 'Not it yet' : 'No answer'));
      list.append(b);
    }
    if (order.length > LISTED) list.append(make('span', 'more', `and ${order.length - LISTED} more`));

    const acts = make('div', 'nx-acts');
    acts.append(
      button('nx-go small', cleared ? `Keep going from ${toTimeStr(resume.range[0])}` : `Start from ${toTimeStr(resume.range[0])}`,
        () => { close(); hooks.goTo(resume); }),
      copyButton(slots), replayButton());
    el.replaceChildren(head, strip, list, acts);
    void wonBySong().then((won) => { if (won) strip.after(won); });
  }

  function clear(slots: Slot[]): void {
    const song = state.song!;
    el.className = 'nx-res full';
    el.setAttribute('aria-label', `${getSongTitle(song)} cleared`);

    const art = make('div', 'nx-clear-art');
    const kase = make('div', 'nx-case');
    if (song.cover) {
      const img = make('img', 'nx-jk');
      img.alt = '';
      setCoverSrc(img, song.cover);
      kase.append(img);
    }
    const stamp = make('div', 'nx-stamp');
    stamp.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 3 63 35l35 3-27 23 8 34-29-18-29 18 8-34L2 38l35-3z"/></svg>';
    art.append(kase, stamp);

    const body = make('div', 'nx-clear-body');
    body.append(make('h2', '', 'Every line right'), make('p', 'nx-clear-song', getSongTitle(song)), facts(slots));

    // The whole song in its singers' colours, like a row of penlights.
    const bar = make('div', 'nx-voices-bar');
    bar.setAttribute('aria-hidden', 'true');
    for (const s of slots) {
      const i = make('i');
      const colours = s.ans.map(colorOf);
      i.style.flexGrow = String(Math.max(1, s.range[1] - s.range[0]));
      i.style.background = colours.length > 1 ? `linear-gradient(${colours.join(',')})` : colours[0];
      bar.append(i);
    }
    body.append(bar);

    const voices = make('ul', 'nx-voices');
    for (const { id, lines } of voiceCounts(slots)) {
      const li = make('li');
      const who = make('span', '', nameOf(id));
      who.append(make('small', '', `${lines} ${lines === 1 ? 'line' : 'lines'}`));
      li.append(memberFace(id), who);
      voices.append(li);
    }
    body.append(voices);
    void wonBySong().then((won) => { if (won) voices.after(won); });

    const acts = make('div', 'nx-acts');
    acts.append(
      button('nx-go small', 'Next song', () => { void goToNextSong(song.id); }),
      copyButton(slots), replayButton(),
      button('nx-ghost', 'Back to the lyrics', close));
    body.append(acts);
    el.replaceChildren(art, body);

    if (!reducedMotion()) {
      stamp.animate([{ transform: 'rotate(-40deg) scale(2.4)', opacity: 0 }, { transform: 'rotate(-10deg)', opacity: 1 }],
        { duration: 480, delay: 260, easing: EASE.pop, fill: 'backwards' });
      bar.querySelectorAll('i').forEach((i, n) => i.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }],
        { duration: 320, delay: 420 + n * 18, easing: EASE.out, fill: 'backwards' }));
    }
    setTimeout(() => { if (!el.hidden) penlightWave([...new Set(slots.flatMap((s) => s.ans))].map(colorOf)); }, 420);
  }

  return {
    open() {
      const slots = hooks.lines();
      if (!slots.length || !state.song) return;
      if (el.hidden) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (progressOf(slots).open.length) unfinished(slots);
      else clear(slots);
      drawnMarks = marksOf(slots);
      el.hidden = false;
      el.scrollTop = 0;
      el.focus({ preventScroll: true });
      if (el.classList.contains('part') && !reducedMotion()) {
        el.animate([{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: EASE.out });
      }
    },
    close,
    refresh() {
      const slots = hooks.lines();
      if (el.hidden || marksOf(slots) === drawnMarks) return;
      drawnMarks = marksOf(slots);
      // Clearing the last line brings the full page up by itself.
      if (!progressOf(slots).open.length) return;
      if (el.classList.contains('full')) { close(); return; }
      const focused = el.contains(document.activeElement);
      unfinished(slots);
      if (focused) el.focus({ preventScroll: true });
    },
    isOpen: () => !el.hidden,
  };
}
