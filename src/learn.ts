import './learn.css';
import { loadIndex, loadSongById, contentUrl } from './config';
import { audioSources } from './game';
import * as player from './player';
import { prefs } from './prefs';
import { getStorage, setStorage } from './storage';
import { initThemeToggle } from './ui-about';
import { setCoverSrc } from './thumbs';
import { setBarContent } from './nx/bar';
import { tintPage } from './nx/tint';
import { ICON } from './nx/icons';
import { showNotice, AUDIO_FAILED } from './notice';
import type { MenuSong } from './types';
import {
  answer, dueCards, makeGaps, parseCards, ruby,
  type Cards, type Gap, type LearnLine, type LearnSong, type Token, type Word,
} from './learn-logic';

// learn.html: a few songs with every line explained, for learning Japanese from
// them. Unlisted: no page links here. Its data comes from scripts/learn-build.py.

type Kanji = Record<string, [meaning: string, parts: [string, string][], note: string]>;
interface View { romaji: boolean; english: boolean; rate: number }
type Tab = 'lines' | 'words' | 'gap';

const RATES = [1, 0.75, 0.5];
/** Singers run a little over the marked end of a line. */
const TAIL = 0.15;
const KIND = { e: 'Everyday word', s: 'Song word', p: 'Grammar' };
const KANJI = /[一-鿿]/;

const main = document.getElementById('learn')!;
const sheet = document.getElementById('learn-word')!;
let index = new Map<string, MenuSong>();
let list: { id: string; lines: number; words: number }[] = [];
let words: Record<string, Word> = {};
let kanji: Kanji = {};
let cards: Cards = {};
let view: View = { romaji: true, english: true, rate: 1 };

const songs = new Map<string, Promise<LearnSong>>();
const json = async <T>(file: string): Promise<T> => {
  const r = await fetch(contentUrl(`learn-data/${file}`));
  if (!r.ok) throw new Error(`${file} (${r.status})`);
  return r.json() as Promise<T>;
};
const getSong = (id: string): Promise<LearnSong> => {
  const known = songs.get(id);
  if (known) return known;
  const p = json<LearnSong>(`${id}.json`);
  p.catch(() => songs.delete(id));
  songs.set(id, p);
  return p;
};

type Kid = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k, v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'aria-pressed') el.setAttribute(k, String(v));
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((x): x is Node | string => !!x));
  return el;
}
const button = (cls: string, label: Kid, click: (e: Event) => void, props: Record<string, unknown> = {}) =>
  h('button', { type: 'button', class: cls, click, ...props }, label);

const today = (): string => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const saveCards = (): void => { setStorage('learn-cards', JSON.stringify(cards)); drawBar(); };
const saveView = (): void => { setStorage('learn-view', JSON.stringify(view)); };

function loadView(): void {
  try {
    const v = JSON.parse(getStorage('learn-view') ?? '{}') as Partial<View>;
    view = { romaji: v.romaji !== false, english: v.english !== false, rate: RATES.includes(v.rate!) ? v.rate! : 1 };
  } catch { /* the defaults stand */ }
}

// ─── Sound ──────────────────────────────────────────────────────────
let loaded: string | null = null;
let clip: { from: number; to: number; button: HTMLElement | null } | null = null;
let looping = false;
/** Set while the whole song plays: told the time so it can mark the line. */
let follow: ((time: number) => void) | null = null;
const voice = new Audio();

function quiet(): void {
  clip?.button?.classList.remove('on');
  clip = null;
  follow = null;
  if (player.isPlaying()) player.pause();
  voice.pause();
  main.querySelector('.lr-all')?.setAttribute('aria-pressed', 'false');
}

async function ready(id: string): Promise<boolean> {
  if (loaded === id) return true;
  const song = await loadSongById(id);
  if (!song) { showNotice(AUDIO_FAILED); return false; }
  const src = audioSources(song);
  player.loadSong(src.ogg, src.m4a, src.fallback);
  loaded = id;
  return true;
}

/** Sing one line. Pressing its button again stops it. */
async function sing(id: string, line: LearnLine, from: HTMLElement | null): Promise<void> {
  const again = !!from && clip?.button === from;
  quiet();
  if (again) return;
  const mine = clip = { from: line.at[0], to: line.at[1] + TAIL, button: from };
  from?.classList.add('on');
  if (!await ready(id) || clip !== mine) { from?.classList.remove('on'); return; }
  player.setRate(view.rate);
  player.play(mine.from);
}

function onTick(time: number): void {
  if (follow) follow(time);
  // The first ticks after a seek can still report the old place.
  if (!clip || !player.isPlaying() || time < clip.from - 0.5 || time < clip.to) return;
  if (looping) player.play(clip.from);
  else quiet();
}

function say(word: Word): void {
  if (!word.a) return;
  quiet();
  voice.src = contentUrl(`learn-data/audio/${word.a}.mp3`);
  voice.volume = Math.min(1, prefs.volume.get() * 2);
  voice.play().catch(() => {});
}

// ─── Words ──────────────────────────────────────────────────────────
function written(text: string, reading: string): Node[] {
  return ruby(text, reading).map(([t, r]) => (r ? h('ruby', {}, t, h('rt', {}, r)) : document.createTextNode(t)));
}

function japanese(id: string, line: number, tokens: Token[], blank = -1): HTMLElement {
  const el = h('span', { class: 'lr-jp', lang: 'ja' });
  tokens.forEach((t, i) => {
    if (i === blank) el.append(h('span', { class: 'lr-blank', 'aria-label': 'missing word' }, '？'));
    else if (!t[2]) el.append(t[0]);
    else el.append(button(`lr-w ${words[t[2]]?.k ?? ''}`, h('span', {}, ...written(t[0], t[1])), () => openWord(id, line, t)));
  });
  return el;
}

function saveButton(word: string, song: string, line: number, redraw: () => void): HTMLElement {
  const on = word in cards;
  return button('nx-pill lr-save', on ? 'In your cards' : 'Add to cards', () => {
    if (on) delete cards[word];
    else cards[word] = { box: 0, due: today(), song, line };
    saveCards();
    redraw();
  }, { 'aria-pressed': on, title: on ? 'Take it out of your cards' : undefined });
}

function openWord(id: string, line: number, token: Token): void {
  const [text, reading, base, form] = token;
  const word = words[base];
  if (!word) return;
  const draw = (): void => {
    const chars = [...new Set(base)].filter((c) => KANJI.test(c) && kanji[c]);
    const others = word.in.filter((s) => s !== id);
    sheet.replaceChildren(...[
      h('div', { class: 'lr-wtop' },
        h('h2', { lang: 'ja' }, ...written(base, word.r)),
        word.a ? button('nx-round', '', () => say(word), { html: ICON.sound, 'aria-label': 'Hear the word' }) : null,
        button('nx-round lr-close', '×', () => sheet.hidePopover(), { 'aria-label': 'Close' })),
      h('p', { class: 'lr-mean' }, word.m),
      h('p', { class: 'lr-kind' }, KIND[word.k]),
      word.k !== 'p' && (form || text !== base) && h('p', {}, 'In this line: ', h('b', { lang: 'ja' }, ...written(text, reading)), form && ` (${form})`),
      word.n ? h('p', {}, word.n) : null,
      word.k !== 'p' && saveButton(base, id, line, draw),
      chars.length > 0 && word.k !== 'p' && h('dl', { class: 'lr-kanji' }, ...chars.flatMap((c) => {
        const [meaning, parts, note] = kanji[c];
        return [h('dt', { lang: 'ja' }, c), h('dd', {}, h('b', {}, meaning),
          parts.length > 0 && h('span', { class: 'lr-parts' }, parts.map(([p, name]) => `${p} ${name}`).join(' + ')), h('span', {}, note))];
      })),
      word.k !== 'p' && others.length > 0 && h('div', { class: 'lr-also' }, h('h3', {}, 'Also in'),
        ...others.map((s) => h('a', { href: `#${s}/words/${encodeURIComponent(base)}`, click: () => sheet.hidePopover() }, index.get(s)?.name ?? s))),
    ].filter((x): x is HTMLElement => !!x));
  };
  draw();
  sheet.scrollTop = 0;
  if (!sheet.matches(':popover-open')) sheet.showPopover();
}

// ─── Pages ──────────────────────────────────────────────────────────
function drawBar(): void {
  const due = dueCards(cards, today()).length;
  const here = location.hash;
  setBarContent(
    h('a', { class: 'nx-pill', href: '#', 'aria-current': here.length < 2 ? 'page' : undefined }, 'Learn'),
    h('a', { class: 'nx-pill', href: '#cards', 'aria-current': here === '#cards' ? 'page' : undefined }, due ? `Cards (${due})` : 'Cards'),
  );
}

function cover(song: MenuSong | undefined): HTMLElement {
  const img = h('img', { class: 'lr-cover', alt: '', loading: 'lazy' });
  if (song?.cover) setCoverSrc(img, song.cover);
  return img;
}

function home(): void {
  tintPage(null);
  main.replaceChildren(
    h('h1', {}, 'Learn from the songs'),
    h('p', { class: 'lr-lead' }, 'Tap a line to hear it sung. Tap a word to see what it means.'),
    h('div', { class: 'lr-songs' }, ...list.map(({ id, lines, words: n }) => {
      const song = index.get(id);
      return h('a', { class: 'lr-song', href: `#${id}` }, cover(song), h('b', {}, song?.name ?? id), h('span', {}, `${lines} lines, ${n} words`));
    })),
  );
}

async function songPage(id: string, tab: Tab, wanted?: string): Promise<void> {
  const song = await getSong(id);
  if (route().id !== id) return;
  tintPage(id);
  const meta = index.get(id);
  const body = h('div', {});
  const tabs: [Tab, string][] = [['lines', 'Lines'], ['words', 'Words'], ['gap', 'Fill the gap']];
  main.replaceChildren(
    h('header', { class: 'lr-head' }, cover(meta), h('div', {}, h('h1', {}, meta?.name ?? id),
      h('a', { class: 'lr-link', href: `play.html#${id}` }, 'Play the singer quiz'))),
    h('nav', { class: 'lr-tabs', 'aria-label': 'Ways to study' }, ...tabs.map(([t, label]) =>
      h('a', { class: 'nx-pill', href: t === 'lines' ? `#${id}` : `#${id}/${t}`, 'aria-current': t === tab ? 'page' : undefined }, label))),
    body,
  );
  if (tab === 'words') wordsTab(body, song, wanted);
  else if (tab === 'gap') gapTab(body, song);
  else linesTab(body, song);
}

function toggle(label: string, on: boolean, set: (on: boolean) => void): HTMLElement {
  const b = button('nx-pill', label, () => { on = !on; b.setAttribute('aria-pressed', String(on)); set(on); }, { 'aria-pressed': on });
  return b;
}

function rateButton(): HTMLElement {
  const label = () => (view.rate === 1 ? 'Full speed' : view.rate === 0.75 ? '¾ speed' : 'Half speed');
  const b = button('nx-pill', label(), () => {
    view.rate = RATES[(RATES.indexOf(view.rate) + 1) % RATES.length];
    player.setRate(view.rate);
    saveView();
    b.textContent = label();
  });
  return b;
}

function linesTab(body: HTMLElement, song: LearnSong): void {
  const rows = song.lines.map((l, i) => {
    const play = button('nx-round lr-play', '', () => void sing(song.id, l, play), { html: ICON.play, 'aria-label': `Hear line ${i + 1}` });
    const row = h('li', { class: 'lr-line' }, play, h('div', {},
      japanese(song.id, i, l.w), h('span', { class: 'lr-ro' }, l.ro), h('span', { class: 'lr-en' }, l.en)));
    // The words have their own tap; anywhere else on the row plays it. With a side hidden, the first tap shows it.
    row.addEventListener('click', (e) => {
      if ((e.target as Element).closest('button')) return;
      if ((!view.romaji || !view.english) && !row.classList.contains('shown')) row.classList.add('shown');
      else void sing(song.id, l, play);
    });
    return row;
  });
  const ol = h('ol', { class: 'lr-lines' }, ...rows);
  const hide = () => {
    ol.classList.toggle('no-ro', !view.romaji);
    ol.classList.toggle('no-en', !view.english);
    rows.forEach((r) => r.classList.remove('shown'));
    saveView();
  };
  const all = button('nx-pill lr-all', 'Play it all', async () => {
    const on = all.getAttribute('aria-pressed') === 'true';
    quiet();
    if (on || !await ready(song.id)) return;
    all.setAttribute('aria-pressed', 'true');
    let at = -1;
    follow = (time) => {
      const now = song.lines.findIndex((l) => time >= l.at[0] && time < l.at[1]);
      if (now < 0 || now === at) return;
      rows[at]?.classList.remove('now');
      at = now;
      rows[at].classList.add('now');
      rows[at].scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    player.setRate(view.rate);
    player.play(Math.max(0, song.lines[0].at[0] - 1));
  }, { 'aria-pressed': false });
  body.append(h('div', { class: 'lr-tools' }, all, rateButton(),
    toggle('Repeat', looping, (on) => { looping = on; }),
    toggle('Romaji', view.romaji, (on) => { view.romaji = on; hide(); }),
    toggle('English', view.english, (on) => { view.english = on; hide(); })), ol);
  hide();
}

function wordsTab(body: HTMLElement, song: LearnSong, wanted?: string): void {
  const first = new Map<string, { line: number; token: Token }>();
  song.lines.forEach((l, line) => l.w.forEach((token) => {
    if (token[2] && words[token[2]]?.k !== 'p' && !first.has(token[2])) first.set(token[2], { line, token });
  }));
  const section = (kind: 'e' | 's', title: string, lead: string) => h('section', {}, h('h2', {}, title), h('p', { class: 'lr-lead' }, lead),
    h('ul', { class: 'lr-words' }, ...[...first].filter(([w]) => words[w].k === kind).map(([w, { line, token }]) => {
      const li = h('li', { id: `w-${w}` });
      const draw = (): void => li.replaceChildren(
        button('lr-word', h('span', {}, h('b', { lang: 'ja' }, ...written(w, words[w].r)), h('span', {}, words[w].m)), () => openWord(song.id, line, token)),
        saveButton(w, song.id, line, draw));
      draw();
      return li;
    })));
  body.append(section('e', 'Everyday words', 'People say these all the time, so they are the ones to put in your cards.'),
    section('s', 'Song words', 'Good for following lyrics. They can sound odd in conversation.'));
  if (wanted) {
    const at = document.getElementById(`w-${wanted}`);
    at?.scrollIntoView({ block: 'center' });
    at?.classList.add('now');
  }
}

function gapTab(body: HTMLElement, song: LearnSong): void {
  const gaps = makeGaps(song, words, 10);
  let n = 0;
  let right = 0;
  const ask = (): void => {
    if (n === gaps.length) {
      quiet();
      body.replaceChildren(h('div', { class: 'lr-card' }, h('h2', {}, `${right} of ${gaps.length}`),
        button('nx-pill lr-go', 'Play again', () => { body.replaceChildren(); gapTab(body, song); })));
      return;
    }
    const gap: Gap = gaps[n];
    const line = song.lines[gap.line];
    const token = line.w[gap.token];
    const play = button('nx-round lr-play', '', () => void sing(song.id, line, play), { html: ICON.play, 'aria-label': 'Hear the line' });
    const jp = h('div', {}, japanese(song.id, gap.line, line.w, gap.token));
    const after = h('div', { class: 'lr-after', 'aria-live': 'polite' });
    const choices = gap.choices.map((c) => button('nx-pill', c, () => {
      const ok = c === token[0];
      if (ok) right++;
      choices.forEach((b) => { b.disabled = true; if (b.textContent === token[0]) b.classList.add('right'); });
      if (!ok) choices[gap.choices.indexOf(c)].classList.add('wrong');
      jp.replaceChildren(japanese(song.id, gap.line, line.w));
      const save = h('span', {});
      const drawSave = (): void => save.replaceChildren(saveButton(token[2], song.id, gap.line, drawSave));
      drawSave();
      const next = button('nx-pill lr-go', n + 1 < gaps.length ? 'Next' : 'See your score', () => { n++; ask(); });
      after.replaceChildren(h('p', {}, ok ? 'Right. ' : 'Not that one. ', h('b', { lang: 'ja' }, token[2]), `: ${words[token[2]].m}`),
        h('p', { class: 'lr-ro' }, line.ro), h('div', { class: 'lr-tools' }, save, next));
      next.focus({ preventScroll: true });
    }, { lang: 'ja' }));
    body.replaceChildren(h('div', { class: 'lr-card' },
      h('p', { class: 'lr-count' }, `${n + 1} of ${gaps.length}`),
      h('div', { class: 'lr-ask' }, play, jp), h('p', { class: 'lr-en' }, line.en),
      h('div', { class: 'lr-choices' }, ...choices), after),
    h('div', { class: 'lr-tools' }, rateButton()));
    void sing(song.id, line, play);
  };
  ask();
}

function cardsPage(): void {
  tintPage(null);
  const due = dueCards(cards, today());
  const total = Object.keys(cards).length;
  const word = due[0];
  if (!word) {
    main.replaceChildren(h('h1', {}, 'Cards'), h('div', { class: 'lr-card' },
      h('p', {}, total ? `Done for today. You have ${total} ${total === 1 ? 'card' : 'cards'}.` : 'No cards yet. Open a song, tap a word and add it.'),
      h('a', { class: 'nx-pill', href: '#' }, 'Songs')));
    return;
  }
  const card = cards[word];
  const note = words[word];
  const drop = () => { delete cards[word]; saveCards(); cardsPage(); };
  if (!note) { drop(); return; }
  void getSong(card.song).then((song) => {
    if (location.hash !== '#cards') return;
    // A rebuild can move a line, so look the word up again if it isn't there.
    const has = (l?: LearnLine) => !!l?.w.some((t) => t[2] === word);
    const at = has(song.lines[card.line]) ? card.line : song.lines.findIndex(has);
    const line = song.lines[at] as LearnLine | undefined;
    const play = line && button('nx-round lr-play', '', () => void sing(card.song, line, play!), { html: ICON.play, 'aria-label': 'Hear the line' });
    const mark = (knew: boolean) => { quiet(); cards[word] = answer(cards[word], knew, today()); saveCards(); cardsPage(); };
    const back = h('div', { class: 'lr-after' });
    const show = button('nx-pill lr-go', 'Show the answer', () => {
      say(note);
      back.replaceChildren(h('p', { class: 'lr-mean' }, h('span', { lang: 'ja' }, note.r), `: ${note.m}`),
        line ? h('p', { class: 'lr-en' }, line.en) : '',
        h('div', { class: 'lr-tools' }, button('nx-pill', 'Again', () => mark(false)), button('nx-pill lr-go', 'I knew it', () => mark(true)),
          button('lr-link', 'Take it out', drop)));
      back.querySelector<HTMLElement>('.lr-go')?.focus({ preventScroll: true });
    });
    back.append(show);
    main.replaceChildren(h('h1', {}, 'Cards'), h('div', { class: 'lr-card' },
      h('p', { class: 'lr-count' }, `${due.length} to go`),
      h('h2', { class: 'lr-big', lang: 'ja' }, word),
      line ? h('div', { class: 'lr-ask' }, play, h('span', { class: 'lr-jp', lang: 'ja' }, ...line.w.map((t) => (t[2] === word ? h('mark', {}, t[0]) : t[0])))) : null,
      back));
  }, failed);
}

function failed(err: unknown): void {
  console.error(err);
  main.replaceChildren(h('p', { class: 'lr-lead' }, "Couldn't load this. Check your connection and reload the page."));
}

function route(): { id: string; tab: Tab; word?: string } {
  const [id, tab, word] = location.hash.slice(1).split('/');
  return { id, tab: tab === 'words' || tab === 'gap' ? tab : 'lines', word: word && decodeURIComponent(word) };
}

function show(): void {
  quiet();
  if (sheet.matches(':popover-open')) sheet.hidePopover();
  drawBar();
  const { id, tab, word } = route();
  if (!word) window.scrollTo(0, 0);
  if (id === 'cards') cardsPage();
  else if (list.some((s) => s.id === id)) songPage(id, tab, word).catch(failed);
  else home();
}

export async function initLearnPage(): Promise<void> {
  initThemeToggle();
  loadView();
  cards = parseCards(getStorage('learn-cards'));
  player.initPlayer({ onTick, onEnd: quiet, onError: () => { quiet(); loaded = null; showNotice(AUDIO_FAILED); } });
  player.setVolume(prefs.volume.get());
  try {
    let menu: MenuSong[];
    [menu, list, words, kanji] = await Promise.all([loadIndex(), json<typeof list>('songs.json'), json<typeof words>('words.json'), json<Kanji>('kanji.json')]);
    index = new Map(menu.map((s) => [s.id, s]));
  } catch (err) { failed(err); return; }
  addEventListener('hashchange', show);
  show();
}
