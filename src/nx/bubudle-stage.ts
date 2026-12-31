import './bubudle.css';
import { EASE, reducedMotion } from '../motion';
import { MAX_ATTEMPTS, type GuessMark } from '../bubudle-share';
import { ICON } from './icons';
import { setGroupPress, showMenuGroup } from './menu';
import { tintPage } from './tint';

// The new look's half of the Bubudle page: the CD case whose obi prints the
// hints, the disc that slides out and spins while the clip plays, the try slots
// and the clip's bars. It only draws what it's handed; bubudle.ts owns the round
// and passes nothing about the song until the hint that names it.

export type Outcome = 'win' | 'loss' | 'skip';

export interface StageSinger {
  id: number;
  name: string;
  color?: string;
  faces: string[];
}

export interface StageView {
  /** Changes with every puzzle, so nothing animates over from the last one. */
  key: string;
  hints: { clip: string; singers: string; song: string; theme: string };
  tries: { singers: StageSinger[]; marks: GuessMark[]; label: string }[];
  /** Only once the song has been revealed. */
  song: { id: string; href: string; cover?: string } | null;
  answer: { outcome: Outcome; singers: StageSinger[]; cutouts: string[][] } | null;
}

const BARS = 48;
/** Head-to-hips cutouts stop fitting beside each other past this. */
const MAX_CUTOUTS = 5;
const SMALL_GUESS = 3;

let caseEl: HTMLElement;
let triesEl: HTMLElement;
let verdictEl: HTMLElement;
let songLink: HTMLAnchorElement;
let shown: StageView | null = null;

const only = (tag: string, id: string) => {
  const el = document.createElement(tag);
  el.id = id;
  el.className = 'nx-only';
  return el;
};

function setText(parent: Element, sel: string, text: string): void {
  const el = parent.querySelector(sel)!;
  if (el.textContent !== text) el.textContent = text;
}

/** Try each URL in turn; `none` runs if every one fails. */
function image(urls: string[], none: (img: HTMLImageElement) => void): HTMLImageElement {
  const img = document.createElement('img');
  img.alt = '';
  let i = 0;
  img.onerror = () => { if (++i < urls.length) img.src = urls[i]; else none(img); };
  img.src = urls[0];
  return img;
}

export function faceOf(s: StageSinger): HTMLElement {
  const el = document.createElement('span');
  el.className = 'nx-fc';
  el.style.setProperty('--mc', s.color ?? '#8a94a3');
  const initial = () => { el.classList.add('nx-ini'); el.textContent = s.name.slice(0, 1); };
  if (s.faces.length) el.append(image(s.faces, initial));
  else initial();
  return el;
}

export function mountStage(): void {
  const container = document.getElementById('slots-container')!;

  caseEl = only('div', 'nx-mys');
  caseEl.innerHTML = `
    <div class="beams" aria-hidden="true"></div>
    <div class="disc" aria-hidden="true"><i></i></div>
    <div class="box">
      <div class="obi">${[['clip', 'Clip'], ['singers', 'Singers'], ['song', 'Song']].map(([k, label]) =>
        `<div class="hint" data-k="${k}"><small>${label}</small><b></b></div>`).join('')}</div>
      <div class="front"><span class="qm" aria-hidden="true">?</span></div>
    </div>
    <div class="cuts" aria-hidden="true"></div>`;

  verdictEl = only('h2', 'nx-verdict');
  triesEl = only('div', 'nx-tries');
  triesEl.setAttribute('role', 'img');
  container.append(caseEl, verdictEl, triesEl);

  songLink = only('a', 'nx-whole') as HTMLAnchorElement;
  songLink.classList.add('nx-ghost');
  songLink.textContent = 'Play the whole song';
  songLink.hidden = true;
  document.querySelector('.bubudle-controls')!.append(songLink);

  const wrap = document.querySelector<HTMLElement>('.bubudle-seek-wrap')!;
  const eq = document.createElement('div');
  eq.className = 'nx-eq nx-only';
  eq.setAttribute('aria-hidden', 'true');
  eq.innerHTML = `<div>${'<i></i>'.repeat(BARS)}</div><div class="lit">${'<i></i>'.repeat(BARS)}</div>`;
  wrap.prepend(eq);
  const slider = wrap.querySelector('input')!;
  slider.addEventListener('input', () => setClipProgress(Number(slider.value) / 1000));

  const play = document.getElementById('bubudle-play')!;
  const icon = document.createElement('span');
  icon.className = 'nx-only nx-play-icon';
  icon.innerHTML = ICON.play;
  play.append(icon);
}

/** 0 to 1 through the clip. */
export function setClipProgress(p: number): void {
  document.querySelector<HTMLElement>('.bubudle-seek-wrap')?.style.setProperty('--sp', String(p));
}

// The bars are decoration, so they vary by puzzle but say nothing about it.
function drawBars(): void {
  const heights = Array.from({ length: BARS }, (_, i) =>
    Math.round(28 + 34 * (1 + Math.sin(i * 0.7 + Math.random() * 1.6)) * (0.55 + Math.random() * 0.45)));
  document.querySelectorAll('.nx-eq > div').forEach((row) =>
    row.querySelectorAll('i').forEach((bar, i) => {
      bar.style.height = `${heights[i]}%`;
      bar.style.animationDelay = `${-(i * 137) % 900}ms`;
    }));
}

function drawHints(view: StageView): void {
  const song = [view.hints.song, view.hints.theme].filter(Boolean).join(', ');
  const text: Record<string, string> = { clip: view.hints.clip, singers: view.hints.singers, song };
  caseEl.querySelectorAll<HTMLElement>('.hint').forEach((el) => {
    const value = text[el.dataset.k!];
    setText(el, 'b', value);
    el.classList.toggle('on', !!value);
  });
}

/** A long line is set smaller from the start of the round, so it fits its two rows. */
function sizeLyric(): void {
  const size = (id: string, long: number, longer: number) => {
    const el = document.getElementById(id)!;
    const n = el.textContent!.length;
    el.dataset.len = n > longer ? 'longer' : n > long ? 'long' : '';
  };
  size('bubudle-lyric', 36, 56);
  size('bubudle-lyric-jp', 21, 34);
}

/** The hint that names the song puts its cover behind the "?", dimmed. Only a
 *  right answer flips it in; giving up or running out just brings the colour up. */
function drawFront(view: StageView, move: boolean): void {
  const front = caseEl.querySelector<HTMLElement>('.front')!;
  const old = front.querySelector('img');
  const cover = view.song?.cover;
  if (!cover) { old?.remove(); return; }
  let img = old;
  if (img?.dataset.cover !== cover) {
    old?.remove();
    img = image([cover], (i) => i.remove());
    img.dataset.cover = cover;
    img.className = 'jk';
    if (move && view.answer?.outcome !== 'win') img.classList.add('in');
    front.append(img);
  }
  const solving = img.classList.contains('clue') || img !== old;
  img.classList.toggle('clue', !view.answer);
  if (view.answer && solving && move) img.classList.add(view.answer.outcome === 'win' ? 'flip' : 'fade');
}

function drawTries(view: StageView): void {
  triesEl.replaceChildren(...Array.from({ length: MAX_ATTEMPTS }, (_, i) => {
    const slot = document.createElement('div');
    slot.className = 'try';
    const t = view.tries[i];
    if (!t) {
      slot.classList.toggle('next', i === view.tries.length && !view.answer);
      return slot;
    }
    slot.classList.add('used');
    slot.classList.toggle('many', t.singers.length > SMALL_GUESS);
    t.singers.forEach((s, j) => {
      const el = faceOf(s);
      el.classList.add(t.marks[j]);
      slot.append(el);
    });
    slot.title = t.label;
    return slot;
  }));
  triesEl.setAttribute('aria-label', view.tries.length
    ? `${view.tries.length} of ${MAX_ATTEMPTS} guesses used. ${view.tries.map((t) => t.label).join('. ')}`
    : `${MAX_ATTEMPTS} guesses`);
}

const joinNames = (names: string[]) =>
  names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function drawAnswer(view: StageView, live: boolean): void {
  const { answer } = view;
  const cuts = caseEl.querySelector<HTMLElement>('.cuts')!;
  const beams = caseEl.querySelector<HTMLElement>('.beams')!;
  caseEl.dataset.end = answer?.outcome ?? '';
  caseEl.classList.toggle('live', live);
  if (!answer) {
    // The verdict takes this line's place, so nothing below it moves.
    verdictEl.textContent = view.key ? 'Who sings this line?' : '';
    verdictEl.className = 'nx-only nx-ask';
    cuts.replaceChildren();
    beams.replaceChildren();
    return;
  }

  const names = joinNames(answer.singers.map((s) => s.name));
  verdictEl.textContent = answer.outcome === 'win' ? `Yes, ${names}!` : `It was ${names}.`;
  verdictEl.className = 'nx-only';
  const letters = verdictEl.textContent.length;
  if (letters > 24) verdictEl.classList.add(letters > 36 ? 'longer' : 'long');

  const art = answer.cutouts.filter((u) => u.length).slice(0, MAX_CUTOUTS);
  cuts.dataset.n = String(art.length);
  const tones = answer.singers.map((s) => `color-mix(in oklab, ${s.color ?? 'var(--ac)'} 55%, #fff)`);
  cuts.style.setProperty('--wash', `linear-gradient(100deg, ${[...tones, ...(tones.length < 2 ? tones : [])].join(', ')})`);
  cuts.replaceChildren(...art.map((urls, i) => {
    const img = image(urls, (el) => el.remove());
    img.style.setProperty('--i', String(i));
    return img;
  }));
  beams.replaceChildren(...(answer.outcome === 'win' ? [0, 1, 2, 3, 4] : []).map((i) => {
    const beam = document.createElement('i');
    beam.style.setProperty('--i', String(i));
    beam.style.setProperty('--mc', answer.singers[i % answer.singers.length].color ?? 'var(--ac)');
    return beam;
  }));
}

/** Draw the round as it stands. `animate` plays the move that led here. */
export function drawStage(view: StageView | null, animate: boolean): void {
  const fresh = view?.key !== shown?.key;
  const missed = !fresh && !!view && !view.answer && view.tries.length > (shown?.tries.length ?? 0);
  shown = view;
  caseEl.hidden = !view;
  triesEl.hidden = !view;
  if (fresh) { drawBars(); setClipProgress(0); }
  const blank: StageView = { key: '', hints: { clip: '', singers: '', song: '', theme: '' }, tries: [], song: null, answer: null };
  const v = view ?? blank;
  const move = animate && !reducedMotion();

  drawHints(v);
  sizeLyric();
  drawFront(v, move);
  drawTries(v);
  drawAnswer(v, move);
  songLink.hidden = !v.answer || !v.song;
  if (v.song) songLink.href = v.song.href;

  // House lights: the room dims with each miss until the answer lights it in the song's colours.
  const misses = v.answer ? 0 : v.tries.length;
  document.documentElement.dataset.bbMiss = String(Math.min(misses, 2));
  tintPage(v.answer && v.song ? v.song.id : null);

  if (missed && move) {
    caseEl.animate([0, -7, 6, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px) rotate(${x / 6}deg)` })),
      { duration: 380, easing: EASE.out });
  }
}

// ─── Groups ─────────────────────────────────────────────────────────

export interface GroupTab { slug: string; name: string; icon: string; press: () => void }

/** The group picker over the board. The sidebar holds it in classic. */
export function mountGroupTabs(tabs: GroupTab[]): void {
  setGroupPress((slug) => tabs.find((t) => t.slug === slug)?.press());
  const row = document.createElement('div');
  row.id = 'nx-groups';
  row.className = 'nx-only';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Group');
  for (const t of tabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.slug = t.slug;
    b.setAttribute('aria-label', t.name);
    if (t.icon) b.append(image([t.icon], () => { b.textContent = t.name; }));
    else b.textContent = t.name;
    b.addEventListener('click', t.press);
    row.append(b);
  }
  const header = document.querySelector('.song-header')!;
  header.prepend(row);

  const filters = document.createElement('button');
  filters.type = 'button';
  filters.id = 'nx-filters';
  filters.className = 'nx-only nx-ghost';
  filters.textContent = 'Options';
  filters.setAttribute('aria-expanded', 'false');
  filters.addEventListener('click', () => {
    filters.setAttribute('aria-expanded', String(header.classList.toggle('nx-open')));
  });
  document.getElementById('bubudle-mode-toggle')!.after(filters);
}

export function markGroupTab(slug: string): void {
  showMenuGroup(slug);
  document.querySelectorAll<HTMLElement>('#nx-groups button').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.slug === slug)));
}
