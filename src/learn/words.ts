import { ICON } from '../nx/icons';
import { button, h, written } from './dom';
import { singersOf, type LearnSong, type Token } from './logic';
import { singerFace } from './singers';
import { saveCards, store, today } from './store';
import { openWord, setColumn } from './word';

const PLUS = ICON.play.replace(/<path.*\/>/, '<path d="M12 5v14M5 12h14"/>');
const TICK = ICON.play.replace(/<path.*\/>/, '<path d="m5 12.5 4.5 4.5L19 7.5"/>');

export function wordsTab(stage: HTMLElement, column: HTMLElement, song: LearnSong, wanted?: string): void {
  const first = new Map<string, { line: number; token: Token; singers: number[] }>();
  song.lines.forEach((l, line) => l.w.forEach((token, i) => {
    if (token[2] && store.words[token[2]]?.k !== 'p' && !first.has(token[2])) first.set(token[2], { line, token, singers: singersOf(song, line, i) });
  }));
  const tile = (w: string, { line, token, singers }: { line: number; token: Token; singers: number[] }): HTMLElement => {
    const { r, m } = store.words[w];
    const li = h('li', { id: `w-${w}` });
    const save = button('nx-round lr-add', '', () => {
      if (w in store.cards) delete store.cards[w];
      else store.cards[w] = { box: 0, due: today(), song: song.id, line };
      saveCards();
      draw();
    });
    const draw = (): void => {
      const on = w in store.cards;
      save.innerHTML = on ? TICK : PLUS;
      save.setAttribute('aria-pressed', String(on));
      save.setAttribute('aria-label', on ? `Take ${w} out of your cards` : `Add ${w} to your cards`);
      save.title = on ? 'In your cards' : 'Add to cards';
    };
    draw();
    li.append(button('lr-word', h('span', {}, h('b', { lang: 'ja' }, ...written(w, r)), h('span', {}, m)), () => { openWord(song.id, line, token); draw(); }),
      h('span', { class: 'lr-side-by' }, singers.length === 1 && singerFace(song.group, singers[0]), save));
    return li;
  };
  const section = (kind: 'e' | 's', title: string, lead: string) => h('section', {}, h('h2', {}, title), h('p', { class: 'lr-lead' }, lead),
    h('ul', { class: 'lr-tiles' }, ...[...first].filter(([w]) => store.words[w].k === kind).map(([w, at]) => tile(w, at))));
  setColumn(column, () => [h('p', { class: 'lr-lead' }, 'Tap a word to see its kanji, its form in the song and where else it comes up.')]);
  stage.replaceChildren(section('e', 'Everyday words', 'People say these all the time, so they are the ones to put in your cards.'),
    section('s', 'Song words', 'Good for following lyrics. They can sound odd in conversation.'));
  if (wanted) {
    const at = document.getElementById(`w-${wanted}`);
    at?.scrollIntoView({ block: 'center' });
    at?.classList.add('now');
  }
}
