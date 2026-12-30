import { EASE, reducedMotion } from '../motion';
import { ICON } from '../nx/icons';
import { tintPage } from '../nx/tint';
import { button, h, written } from './dom';
import { wonPictures } from './album';
import { coverArt, someSongs } from './home';
import type { Keys } from './lines';
import { answer, dayAfter, dueCards, later, nextDue, singersOf, type LearnLine } from './logic';
import { standing } from './singers';
import { quiet, say, sing } from './sound';
import { getSong, saveCard, setKnown, store, today } from './store';

const main = document.getElementById('learn')!;

const when = (day: string): string => {
  if (day === dayAfter(today(), 1)) return 'tomorrow';
  const [y, m, d] = day.split('-').map(Number);
  return `on ${new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`;
};

/** The day's cards, one at a time. A missed one comes back after three others. */
export function cardsPage(failed: (e: unknown) => void): Keys {
  let queue = dueCards(store.cards, today()).filter((w) => store.words[w]);
  const total = queue.length;
  const again = new Set<string>();
  let keys: Keys = () => false;

  function finish(): void {
    quiet();
    tintPage(null);
    keys = () => false;
    const next = nextDue(store.cards, today());
    const none = !Object.keys(store.cards).length;
    main.replaceChildren(...[h('h1', {}, none ? 'No cards yet' : 'Done for today'),
      h('p', { class: 'lr-lead' }, none ? 'Open a song, tap a word and add it. Words you miss in Fill the gap come here too.'
        : [total > 0 && `You knew ${total - again.size} of ${total}.`, next && `The next review is ${when(next)}.`].filter(Boolean).join(' ')),
      wonPictures(), someSongs()].filter((x) => x !== null));
  }

  function ask(): void {
    const word = queue[0];
    if (!word) { finish(); return; }
    const card = store.cards[word];
    // Taken out in another tab.
    if (!card) { queue = queue.slice(1); ask(); return; }
    const note = store.words[word];
    void getSong(card.song).then((song) => {
      if (location.hash !== '#cards') return;
      tintPage(song.id);
      // A rebuild can move a line, so look the word up again if it isn't there.
      const has = (l?: LearnLine) => !!l?.w.some((t) => t[2] === word);
      const at = has(song.lines[card.line]) ? card.line : song.lines.findIndex(has);
      const line = song.lines[at] as LearnLine | undefined;
      const play = button('nx-round lr-play', '', () => line && void sing(song.id, line, play), { html: ICON.play, 'aria-label': 'Hear the line', title: 'Hear the line (R)' });
      const mark = (knew: boolean): void => {
        quiet();
        store.cards[word] = answer(card, knew, today());
        setKnown(word, knew);
        saveCard(word);
        queue = queue.slice(1);
        if (!knew) { again.add(word); queue = later(queue, word); }
        ask();
      };
      const drop = (): void => { quiet(); delete store.cards[word]; saveCard(word); queue = queue.slice(1); ask(); };

      const head = h('h2', { class: 'lr-big', lang: 'ja' }, word);
      const back = h('div', { class: 'lr-back' });
      const actions = h('div', { class: 'lr-acts' });
      const face = h('article', { class: 'lr-trade' }, h('div', { class: 'lr-art' }, coverArt(song.id), at >= 0 && standing(song, singersOf(song, at))),
        head, line && h('div', { class: 'lr-from' }, play, h('span', { class: 'lr-jp', lang: 'ja' }, ...line.w.map((t) => (t[2] === word ? h('mark', {}, t[0]) : t[0])))), back);
      const turn = (): void => {
        head.replaceChildren(...written(word, note.r));
        back.replaceChildren(h('p', { class: 'lr-mean' }, note.m), line ? h('p', { class: 'lr-en' }, line.en) : '');
        actions.replaceChildren(button('nx-pill', 'Again', () => mark(false), { title: '1' }), button('nx-go', 'I knew it', () => mark(true), { title: '2' }));
        if (!reducedMotion()) face.animate([{ transform: 'perspective(1200px) rotateY(70deg)' }, { transform: 'perspective(1200px) rotateY(0)' }], { duration: 300, easing: EASE.out });
        keys = (k) => {
          if (k === '1') mark(false);
          else if (k === '2' || k === ' ' || k === 'enter') mark(true);
          else if (k === 'r') play.click();
          else return false;
          return true;
        };
        say(note);
      };
      actions.append(button('nx-go', 'Show the answer', turn));
      keys = (k) => {
        if (k === ' ' || k === 'enter') turn();
        else if (k === 'r') play.click();
        else return false;
        return true;
      };
      main.replaceChildren(h('div', { class: 'lr-review' }, h('p', { class: 'lr-count' }, `${queue.length} to go`), face, actions,
        button('lr-link', 'Take it out of your cards', drop)));
      if (!reducedMotion()) face.animate([{ transform: 'translateX(60px) rotate(3deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: EASE.out });
    }, failed);
  }
  ask();
  return (k) => keys(k);
}
