import { tintPage } from '../nx/tint';
import { setCoverSrc } from '../thumbs';
import { h } from './dom';
import { dueCards } from './logic';
import { faces } from './singers';
import { progress, store, titleOf, today } from './store';

export function coverArt(id: string): HTMLElement {
  const img = h('img', { class: 'nx-jk', alt: '' });
  const cover = store.index.get(id)?.cover;
  if (cover) setCoverSrc(img, cover);
  return h('span', { class: 'nx-case' }, img);
}

export function covers(): HTMLElement {
  return h('div', { class: 'lr-songs', pointerleave: () => tintPage(null) }, ...store.list.map(({ id, group, singers }) => {
    const { known, of } = progress(id);
    return h('a', { class: 'lr-song', href: `#${id}`, pointerenter: () => tintPage(id) }, coverArt(id), h('b', {}, titleOf(id)), faces(group, singers),
      h('span', { class: 'lr-got' }, known ? `${known} of ${of} words` : `${of} words`));
  }));
}

export function home(main: HTMLElement): void {
  tintPage(null);
  const due = dueCards(store.cards, today()).length;
  const last = store.list.some((s) => s.id === store.view.song) ? store.view.song : '';
  main.replaceChildren(
    h('div', { class: 'lr-hero' }, h('h1', {}, 'Learn from the songs'), h('div', { class: 'lr-tools' },
      due > 0 && h('a', { class: 'nx-go', href: '#cards' }, `Review ${due} ${due === 1 ? 'card' : 'cards'}`),
      last && h('a', { class: due ? 'nx-pill' : 'nx-go', href: `#${last}` }, `Carry on with ${titleOf(last)}`))),
    covers(),
  );
}
