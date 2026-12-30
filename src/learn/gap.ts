import { EASE, reducedMotion } from '../motion';
import { ICON } from '../nx/icons';
import { penlightWave } from '../penlights';
import { getGroupColors } from '../game';
import { getStorage, setStorage } from '../storage';
import { nextPicture, wonPictures } from './album-page';
import { button, h, written } from './dom';
import type { Keys } from './lines';
import { later, makeGaps, missed, parseRound, shuffled, singersOf, type LearnSong, type Round } from './logic';
import { band, standing } from './singers';
import { quiet, rateButton, sing } from './sound';
import { progress, saveBest, saveCards, setKnown, store, today } from './store';
import { saveButton, setColumn, tokenNodes } from './word';

const ROUND = 10;
const SAVED = 'learn-round';

const move = (el: Element, frames: Keyframe[], duration: number, easing: string): void => {
  if (!reducedMotion()) el.animate(frames, { duration, easing });
};

/** Hear a line, pick its missing word. A miss comes back three questions later and goes into the cards. */
export function gapTab(stage: HTMLElement, song: LearnSong): Keys {
  setColumn(null);
  let keys: Keys = () => false;
  const fresh = (only?: string[]): Round => {
    const queue = makeGaps(song, store.words, only ? only.length : ROUND, { cards: store.cards, known: store.known, only });
    return { song: song.id, queue, marks: [], missed: [], combo: 0, of: queue.length };
  };
  let round = parseRound(getStorage(SAVED), song) ?? fresh();
  const keep = (): void => { setStorage(SAVED, round.queue.length ? JSON.stringify(round) : 'null'); };

  const strip = (): HTMLElement => h('div', { class: 'lr-strip', role: 'img', 'aria-label': `${round.marks.length} of ${round.of} answered` },
    ...Array.from({ length: round.of }, (_, i) => h('i', { class: round.marks[i] === undefined ? '' : round.marks[i] ? 'right' : 'wrong' })));

  function ask(): void {
    const gap = round.queue[0];
    if (!gap) { finish(); return; }
    const line = song.lines[gap.line];
    const token = line.w[gap.token];
    const word = store.words[token[2]];
    const singers = singersOf(song, gap.line);
    let answered = false;

    const play = button('nx-round lr-play', '', () => void sing(song.id, line, play), { html: ICON.play, 'aria-label': 'Hear the line', title: 'Hear the line (R)' });
    const rate = rateButton();
    const jp = h('span', { class: 'lr-jp', lang: 'ja' }, h('span', { class: 'lr-lit' }, ...tokenNodes(song.id, gap.line, line.w, gap.token)));
    const lit = jp.firstElementChild as HTMLElement;
    lit.style.setProperty('--lit', band(song.group, singers));
    const pips = h('div', {}, strip());
    const combo = h('span', { class: 'lr-combo', 'aria-live': 'polite' }, round.combo > 1 && `${round.combo} in a row`);
    const verdict = h('div', { class: 'lr-verdict', 'aria-live': 'polite' }, gap.again && h('p', {}, 'You missed this one earlier.'));
    const save = h('span', {});
    const next = button('nx-go lr-next', 'Next', () => ask(), { disabled: true });
    const card = h('div', { class: 'lr-ask' }, h('div', { class: 'lr-askline' }, jp, h('span', { class: 'lr-en' }, line.en)), standing(song, singers, innerWidth <= 760));

    const choices = gap.choices.map(([text, reading, base], i) => button('lr-choice', h('span', { lang: 'ja' }, ...written(text, reading)), () => {
      if (answered) return;
      answered = true;
      const ok = text === token[0];
      round.queue = round.queue.slice(1);
      if (!gap.again) round.marks.push(ok);
      round.combo = ok ? round.combo + 1 : 0;
      setKnown(token[2], ok);
      if (!ok) {
        if (!round.missed.includes(token[2])) round.missed.push(token[2]);
        store.cards[token[2]] = missed(store.cards[token[2]], song.id, gap.line, today());
        saveCards();
        round.queue = later(round.queue, { ...gap, choices: shuffled(gap.choices), again: true });
      }
      keep();

      choices.forEach((b, n) => {
        b.disabled = true;
        if (gap.choices[n][0] === token[0]) b.classList.add('right');
      });
      lit.replaceChildren(...tokenNodes(song.id, gap.line, line.w));
      const dropped = lit.querySelectorAll('.lr-w')[line.w.slice(0, gap.token).filter((t) => t[2]).length];
      dropped?.classList.add('filled');
      card.classList.add('done');
      pips.replaceChildren(strip());
      combo.textContent = round.combo > 1 ? `${round.combo} in a row` : '';
      if (ok) {
        if (dropped) move(dropped, [{ transform: 'translateY(46px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, EASE.pop);
        lit.style.setProperty('--p', '100%');
        if (round.combo > 1) move(combo, [{ transform: 'scale(1.7)' }, { transform: 'none' }], 320, EASE.pop);
        verdict.replaceChildren(h('p', {}, h('b', { lang: 'ja' }, token[2]), ` ${word.m}`));
      } else {
        choices[i].classList.add('wrong');
        move(card, [0, -9, 8, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 360, EASE.out);
        verdict.replaceChildren(h('p', {}, h('b', { lang: 'ja' }, token[2]), ` ${word.m}`),
          base === token[2] ? h('p', {}, 'Right word, different form: ', h('span', { lang: 'ja' }, text))
            : h('p', {}, 'You picked ', h('span', { lang: 'ja' }, text), `: ${store.words[base].m}`));
        void sing(song.id, line, play);
      }
      const drawSave = (): void => save.replaceChildren(saveButton(token[2], song.id, gap.line, drawSave));
      drawSave();
      next.disabled = false;
      if (!round.queue.length) next.textContent = 'See your score';
      next.focus({ preventScroll: true });
    }));

    stage.replaceChildren(h('div', { class: 'lr-quiz' },
      h('div', { class: 'lr-qtop' }, pips, combo),
      card,
      h('div', { class: 'lr-tools' }, play, rate),
      h('div', { class: 'lr-choices' }, ...choices),
      h('div', { class: 'lr-foot-row' }, verdict, save, next)));
    stage.scrollTop = 0;
    move(card, [{ transform: 'translateX(28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, EASE.out);
    keys = (k) => {
      if (/^[1-4]$/.test(k)) choices[Number(k) - 1]?.click();
      else if (k === 'r') play.click();
      else if (k === 's') rate.click();
      else if ((k === ' ' || k === 'enter') && answered) next.click();
      else if (k !== ' ') return false;
      return true;
    };
    void sing(song.id, line, play);
  }

  function finish(): void {
    quiet();
    keep();
    const right = round.marks.filter(Boolean).length;
    const full = round.of === ROUND;
    const before = store.best[song.id];
    const record = full && right > (before ?? 0);
    if (record) { store.best[song.id] = right; saveBest(); }
    const lost = round.missed;
    const next = nextPicture(song.id, progress(song.id).known);
    const again = (only?: string[]) => () => { round = fresh(only); keep(); ask(); };
    const list = h('ul', { class: 'lr-tiles' }, ...lost.map((w) => {
      const li = h('li', {});
      const line = store.cards[w]?.line ?? 0;
      const draw = (): void => li.replaceChildren(h('span', { class: 'lr-word' }, h('span', {}, h('b', { lang: 'ja' }, ...written(w, store.words[w].r)), h('span', {}, store.words[w].m))),
        saveButton(w, song.id, line, draw));
      draw();
      return li;
    }));
    stage.replaceChildren(h('div', { class: 'lr-quiz lr-end' }, h('div', { class: 'lr-qtop' }, strip()),
      h('h2', { class: 'lr-score' }, String(right), h('small', {}, `of ${round.of}`)),
      full && h('p', { class: 'lr-lead' }, record && before !== undefined ? `Your best yet. It was ${before}.` : before !== undefined ? `Your best is ${store.best[song.id]}.` : null),
      h('div', { class: 'lr-tools' }, lost.length > 0 && button('nx-go', 'Try those again', again(lost)),
        button(lost.length ? 'nx-pill' : 'nx-go', 'Another round', again()), h('a', { class: 'nx-pill', href: `#${song.id}` }, 'Play the song')),
      wonPictures(), next && h('p', {}, next),
      lost.length > 0 && h('h3', {}, 'You missed'), lost.length > 0 && list));
    stage.scrollTop = 0;
    if (right === round.of || (record && before !== undefined)) {
      const singers = [...new Set(song.sung.flatMap((s) => s.p.flatMap((p) => p[2])))];
      penlightWave(singers.map((s) => getGroupColors(song.group)[s]).filter(Boolean), { firstTry: right === round.of });
    }
    keys = () => false;
  }

  ask();
  return (k) => keys(k);
}
