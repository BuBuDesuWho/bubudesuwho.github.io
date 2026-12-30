import { reducedMotion, EASE } from '../motion';
import { ICON } from '../nx/icons';
import { loopStart } from '../play-results';
import * as player from '../player';
import { button, h, written } from './dom';
import { lineAt, lineBeside, spanOf, type LearnSong, type Piece } from './logic';
import { painter, standing } from './singers';
import { getDeck, hushVoice, isLoaded, quiet, rateButton, ready, setDeck, TAIL, type Deck } from './sound';
import { saveView, store } from './store';
import { closeWord, drawIdle, openWord, setColumn, songStarted, tokenNodes } from './word';

// The whole song to follow along with: each piece fills with its singers'
// colours as they sing it, any line plays from there, any line loops.

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export type Keys = (key: string) => boolean;

export function linesTab(stage: HTMLElement, column: HTMLElement, dock: HTMLElement, cast: (ids: number[] | null) => void, song: LearnSong): Keys {
  const { sung } = song;
  const { view } = store;
  let at = -1;
  let loop = -1;
  let following = true;
  let starting = false;
  let stand: HTMLElement | null = null;
  let standKey = '';

  const singersIn = (i: number) => [...new Set(sung[i].p.flatMap((p) => p[2]))];

  const rows = sung.map((s, i) => {
    const line = s.l === undefined ? null : song.lines[s.l];
    const jp = h('span', { class: 'lr-jp', lang: 'ja' });
    const ro = h('span', { class: 'lr-ro' });
    const paints: ReturnType<typeof painter>[] = [];
    const part = (box: HTMLElement, pieces: Piece[], ...kids: (Node | string)[]) => {
      const el = h('span', { class: 'lr-lit' }, ...kids);
      paints.push(painter(el, pieces, song.group));
      box.append(el);
    };
    if (!line) part(jp, s.p, s.t ?? s.p.map((p) => p[3]).join(' '));
    else {
      const tokens = tokenNodes(song.id, s.l!, line.w);
      if (s.p.every((p) => p[4] !== undefined)) {
        let from = 0;
        for (const p of s.p) part(jp, [p], ...tokens.slice(from, from += p[4]!));
      } else part(jp, s.p, ...tokens);
      s.p.forEach((p, n) => { if (n) ro.append(' '); part(ro, [p], p[3]); });
    }
    const play = button('nx-round lr-play', '', () => press(i), { html: ICON.play, 'aria-label': `Play from line ${i + 1}` });
    const again = button('nx-round lr-loop', '', () => toggleLoop(i), { html: ICON.loop, 'aria-pressed': false, 'aria-label': `Loop line ${i + 1}`, title: 'Loop this line (L)' });
    const el = h('li', { class: line ? 'lr-line' : 'lr-line plain' }, play, h('div', {}, jp, line && ro, line && h('span', { class: 'lr-en' }, line.en)), again);
    el.addEventListener('click', (e) => {
      // The path, not the target: a pressed button has already swapped the icon that was clicked.
      if (e.composedPath().some((n) => n instanceof HTMLButtonElement)) return;
      const t = e.target as Element;
      // Hidden text shows itself first; anywhere else plays from here.
      const hidden = t.closest('.lr-ro, .lr-en');
      if (hidden && getComputedStyle(hidden).opacity === '0') { el.classList.add('shown'); return; }
      void playFrom(i);
    });
    return { el, play, again, paint: (time: number | null) => paints.forEach((f) => f(time)) };
  });

  const ol = h('ol', { class: 'lr-lines' }, ...rows.map((r) => r.el));
  const hide = (): void => {
    ol.classList.toggle('no-ro', !view.romaji);
    ol.classList.toggle('no-en', !view.english);
    rows.forEach((r) => r.el.classList.remove('shown'));
    saveView();
  };
  const toggle = (label: string, key: 'romaji' | 'english') => {
    const b = button('nx-chip', label, () => { view[key] = !view[key]; b.setAttribute('aria-pressed', String(view[key])); hide(); }, { 'aria-pressed': view[key] });
    return b;
  };

  const pp = button('nx-round lr-pp', '', playPause, { title: 'Play or pause (Space)' });
  const prev = button('nx-round lr-step', '', () => step(-1), { html: ICON.back, 'aria-label': 'Previous line', title: 'Previous line (↑)' });
  const next = button('nx-round lr-step next', '', () => step(1), { html: ICON.back, 'aria-label': 'Next line', title: 'Next line (↓)' });
  const loopBtn = button('nx-round', '', () => toggleLoop(Math.max(0, at)), { html: ICON.loop, 'aria-pressed': false, 'aria-label': 'Loop this line', title: 'Loop this line (L)' });
  const rate = rateButton();
  const length = Math.ceil(spanOf(sung[sung.length - 1])[1]);
  const marks = h('span', { class: 'marks' });
  const seek = h('input', { type: 'range', min: 0, max: length, step: 0.1, value: 0, 'aria-label': 'Position in the song' });
  const seekBar = h('div', { class: 'lr-seek' }, marks, h('span', { class: 'head' }), seek);
  const timeText = h('span', { class: 'lr-time' }, '0:00');
  const back = button('nx-pill lr-follow', 'Back to the song', () => { following = true; bring(); }, { hidden: true });
  const after = h('a', { class: 'nx-pill lr-follow', href: `#${song.id}/gap`, hidden: true }, 'Fill the gap from this song');
  dock.replaceChildren(back, after, seekBar, h('div', { class: 'lr-tp' }, prev, pp, next, timeText, loopBtn, rate));

  function measure(total: number): void {
    seek.max = String(total);
    marks.replaceChildren(...sung.map((s) => {
      const [from, to] = spanOf(s);
      const i = h('i');
      i.style.cssText = `left:${(from / total) * 100}%;width:${((to - from) / total) * 100}%`;
      return i;
    }));
  }
  function place(time: number): void {
    seekBar.style.setProperty('--at', `${(time / Number(seek.max)) * 100}%`);
    timeText.textContent = clock(time);
  }

  function bring(smooth = true): void {
    back.hidden = true;
    const el = rows[at]?.el;
    if (!el) return;
    const top = el.offsetTop - (stage.clientHeight - el.offsetHeight) * 0.45;
    stage.scrollTo({ top, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }

  function putStand(): void {
    const ids = at < 0 ? [] : singersIn(at);
    const small = innerWidth <= 760 || sung[at]?.l === undefined;
    const key = `${small} ${ids.join()}`;
    const same = key === standKey && !!stand;
    if (!same) { stand?.remove(); stand = standing(song.group, ids, small); standKey = key; }
    if (!stand || at < 0) return;
    rows[at].el.append(stand);
    if (!same && !reducedMotion()) {
      stand.animate([{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE.out });
    }
  }

  function select(i: number, smooth = true): void {
    if (i === at) return;
    rows[at]?.el.classList.remove('now');
    rows[at]?.paint(null);
    at = i;
    rows[at]?.el.classList.add('now');
    putStand();
    drawIdle();
    if (at >= 0 && at !== view.line) { view.line = at; saveView(); }
    if (following) bring(smooth);
  }

  function light(time: number): void {
    rows[at]?.paint(time);
    const live = sung[at]?.p.filter((p) => time >= p[0] && time < p[1]) ?? [];
    const ids = live.flatMap((p) => p[2]);
    cast(ids.length || !live.length ? ids : null);
    stand?.querySelectorAll<HTMLElement>('[data-singer]').forEach((el) =>
      el.classList.toggle('rest', ids.length > 0 && !ids.includes(Number(el.dataset.singer))));
  }

  function settle(): void {
    const on = player.isPlaying() || starting;
    pp.classList.toggle('starting', starting);
    const icon = on ? ICON.pause : ICON.play;
    if (pp.innerHTML !== icon) pp.innerHTML = icon;
    pp.setAttribute('aria-label', on ? 'Pause' : 'Play');
    rows.forEach((r, i) => {
      const here = on && i === at;
      if (r.play.classList.contains('on') !== here) {
        r.play.classList.toggle('on', here);
        r.play.innerHTML = here ? ICON.pause : ICON.play;
        r.play.setAttribute('aria-label', here ? 'Pause' : `Play from line ${i + 1}`);
      }
      r.again.setAttribute('aria-pressed', String(i === loop));
    });
    loopBtn.setAttribute('aria-pressed', String(loop >= 0));
    if (!on) {
      cast(null);
      stand?.querySelectorAll('.rest').forEach((el) => el.classList.remove('rest'));
    }
  }

  async function start(time?: number): Promise<void> {
    hushVoice();
    songStarted();
    after.hidden = true;
    starting = !player.isPlaying();
    settle();
    const ok = await ready(song.id);
    if (getDeck() !== mine) return;
    if (!ok) { starting = false; settle(); return; }
    // Paused again before the sound was ready.
    if (!starting && !player.isPlaying()) return;
    player.setRate(view.rate);
    player.play(time);
  }
  function playFrom(i: number): Promise<void> {
    if (loop >= 0 && loop !== i) loop = -1;
    following = true;
    select(i);
    back.hidden = true;
    rows[i].paint(null);
    const span = spanOf(sung[i]);
    return start(loop === i ? loopStart(span) : span[0]);
  }
  function press(i: number): void {
    if ((player.isPlaying() || starting) && i === at) halt();
    else void playFrom(i);
  }
  function halt(): void {
    starting = false;
    quiet();
  }
  function playPause(): void {
    if (player.isPlaying() || starting) { halt(); return; }
    following = true;
    if (at < 0) void playFrom(0);
    else { bring(); void start(isLoaded(song.id) && player.getCurrentTime() > 0 ? undefined : spanOf(sung[at])[0]); }
  }
  function toggleLoop(i: number): void {
    if (loop === i) { loop = -1; settle(); return; }
    loop = i;
    if (player.isPlaying() && at === i) settle();
    else void playFrom(i);
  }
  function step(by: 1 | -1): void { void playFrom(lineBeside(sung, at, by, player.isPlaying() ? player.getCurrentTime() : 0)); }
  function seekTo(time: number): void {
    loop = -1;
    following = true;
    const t = Math.max(0, time);
    select(lineAt(sung, t));
    rows[at]?.paint(null);
    place(t);
    void start(t);
  }
  seek.addEventListener('input', () => place(Number(seek.value)));
  seek.addEventListener('change', () => seekTo(Number(seek.value)));
  const letGo = (): void => {
    if (!player.isPlaying() || !following) return;
    following = false;
    back.hidden = false;
  };
  stage.addEventListener('wheel', letGo, { passive: true });
  stage.addEventListener('touchmove', letGo, { passive: true });

  const mine: Deck = {
    tick(time) {
      if (!player.isPlaying()) return;
      if (loop >= 0 && time >= spanOf(sung[loop])[1] + TAIL) { rows[loop].paint(null); player.play(loopStart(spanOf(sung[loop]))); return; }
      const was = at;
      if (loop < 0) select(lineAt(sung, time));
      if (starting || at !== was || !pp.classList.contains('live')) { starting = false; pp.classList.add('live'); settle(); }
      light(time);
      const total = player.getDuration();
      if (total && Math.abs(total - Number(seek.max)) > 0.5) measure(total);
      if (!seek.matches(':active')) { seek.value = String(time); place(time); }
    },
    settle() { pp.classList.remove('live'); settle(); },
    resume() { void start(); },
    ended() { select(-1); after.hidden = false; seek.value = '0'; place(0); },
  };
  setDeck(mine);

  setColumn(column, () => {
    const l = sung[at]?.l;
    const seen = new Set<string>();
    const tokens = l === undefined ? [] : song.lines[l].w.filter((t) => t[2] && store.words[t[2]].k !== 'p' && !seen.has(t[2]) && seen.add(t[2]));
    if (!tokens.length) return [h('p', { class: 'lr-lead' }, 'Tap a line to play from there. Tap a word to see what it means.')];
    return [h('h2', {}, 'In this line'), h('ul', { class: 'lr-inline' }, ...tokens.map((t) => h('li', {},
      button('lr-word', h('span', {}, h('b', { lang: 'ja' }, ...written(t[2], store.words[t[2]].r)), h('span', {}, store.words[t[2]].m)), (e) => openWord(song.id, l!, t, e.currentTarget as Element)))))];
  });
  stage.replaceChildren(h('div', { class: 'lr-tools' }, toggle('Romaji', 'romaji'), toggle('English', 'english')), ol);
  measure(length);
  hide();
  settle();
  const left = view.song === song.id ? view.line : 0;
  view.song = song.id;
  view.line = 0;
  if (left > 0 && left < sung.length) { select(left, false); place(spanOf(sung[left])[0]); }
  saveView();
  void ready(song.id);

  return (key) => {
    if (key === ' ') playPause();
    else if (key === 'arrowup') step(-1);
    else if (key === 'arrowdown') step(1);
    else if (key === 'arrowleft' || key === 'arrowright') { if (isLoaded(song.id)) seekTo(player.getCurrentTime() + (key === 'arrowleft' ? -2 : 2)); }
    else if (key === 'l') toggleLoop(Math.max(0, at));
    else if (key === 's') rate.click();
    else if (key === 'escape') closeWord();
    else return false;
    return true;
  };
}
