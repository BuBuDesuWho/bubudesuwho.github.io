import { GROUP_ORDER } from './album';
import { initBuddy } from './buddy';
import { button, h } from './dom';
import { clearFavorite, favoriteIn, getFavorite, onFavorite, setFavorite } from './favorite';
import { getGroup, groupLabel } from './groups';
import { getStorage } from './storage';

// The account page's favorites: one from each group, whatever has been played.

export function favoritePicker(): HTMLElement {
  const tabs = h('div', { class: 'fav-tabs', role: 'group', 'aria-label': 'Group' });
  const faces = h('div', { class: 'fav-faces', role: 'group', 'aria-label': 'Singer' });
  const none = button('btn btn-default', 'No favorite', () => { picking = true; clearFavorite(group); });
  let group = [getFavorite()?.group, getStorage('group')].find((g) => g && GROUP_ORDER.includes(g)) ?? GROUP_ORDER[0];

  /** A pick made here stays on its group. One from another device brings its own up. */
  let picking = false;

  /** The buddy is mounted for whoever was the favorite when the page opened. */
  onFavorite(() => {
    document.getElementById('buddy')?.remove();
    initBuddy();
    if (!picking) group = getFavorite()?.group ?? group;
    picking = false;
    drawFaces();
  });
  function mark(): void {
    const fav = favoriteIn(group);
    for (const b of tabs.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.group === group));
    for (const b of faces.children) b.setAttribute('aria-pressed', String(fav?.id === Number((b as HTMLElement).dataset.id)));
    none.setAttribute('aria-pressed', String(!fav));
  }
  function drawFaces(): void {
    faces.replaceChildren(...(getGroup(group)?.members ?? []).map((m) => button('fav-face', h('span', {}, h('img', { alt: '', width: 200, height: 200, src: `css/images/members/${group}/${m.id}.webp` })),
      () => { picking = true; setFavorite(group, m.id); }, { 'data-id': m.id, style: `--c:${m.color}` })));
    [...faces.children].forEach((b, i) => b.append(getGroup(group)!.members[i].name));
    mark();
  }
  tabs.append(...GROUP_ORDER.map((g) => button('btn btn-default', groupLabel(g), () => { group = g; drawFaces(); }, { 'data-group': g })));
  drawFaces();
  return h('section', { class: 'fav-pick nx-only', 'aria-labelledby': 'fav-title' }, h('h2', { id: 'fav-title' }, 'Your favorites'), tabs, faces, none);
}
