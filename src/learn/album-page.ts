import { groupLabel } from '../groups';
import { EASE, reducedMotion } from '../motion';
import { setGroupBase, tintPage } from '../nx/tint';
import { about, albumGroups, anyPicked, girlWears, groupWears, has, howToWin, looksOf, pictureUrl, prizesOf, songsChoose, takeFresh, wearGirl, wearGroup, wearers } from './album';
import { button, h, type Kid } from './dom';
import { singerName } from './singers';
import { progress, titleOf } from './store';
import type { Goal, Outfit } from './wardrobe';

// The album: every picture by group and girl, how to win the ones still missing,
// and what everybody wears on the song pages.

const main = document.getElementById('learn')!;

/** Eager only where the picture is the point of what just opened. */
function picture(group: string, pic: string, eager = false): HTMLImageElement {
  const img = h('img', { width: 260, height: 420, alt: '', loading: eager ? undefined : 'lazy', decoding: 'async', class: has(pic) ? '' : 'locked' });
  img.src = pictureUrl(group, pic);
  return img;
}

const nameOf = (pic: string): string => { const { group, id } = about(pic); return singerName(group, id); };

const goalText = (g: Goal, song: string): string => (g.kind === 'words' ? `Know ${g.need} words from ${song}` : `Get ${g.need} of 10 in Fill the gap for ${song}`);

function dialog(cls: string, label: string, redraw: () => void, ...kids: Kid[]): HTMLDialogElement {
  const box = h('dialog', { class: `lr-dialog ${cls}`, 'aria-label': label, click: (e: Event) => { if (e.target === box) box.close(); } },
    h('div', { class: 'lr-sheet' }, button('nx-round lr-close', '×', () => box.close(), { 'aria-label': 'Close' }), ...kids));
  box.addEventListener('close', () => {
    // Another page may already be up: closing is only heard about later.
    if (!box.isConnected) return;
    box.remove();
    redraw();
  });
  main.append(box);
  box.showModal();
  return box;
}

/** One picture, large: wear it, or see how to win it. */
function openPicture(pic: string, redraw: () => void): void {
  const { group, id, outfit } = about(pic);
  const who = `${group}/${id}`;
  const name = singerName(group, id);
  const acts = h('div', { class: 'lr-tools' });
  const draw = (): void => {
    const on = girlWears(who) === pic;
    acts.replaceChildren(button(on ? 'nx-pill' : 'nx-go', on ? 'Stop wearing this' : 'Wear this', () => { wearGirl(who, on ? undefined : pic); draw(); (acts.firstElementChild as HTMLElement).focus(); }));
  };
  const prize = howToWin(pic);
  if (has(pic)) draw();
  else if (prize) acts.append(h('a', { class: 'nx-go', href: `#${prize.song}${prize.goal.kind === 'round' ? '/gap' : ''}` }, 'Open the song'));
  dialog('one', name, redraw, picture(group, pic, true), h('h2', {}, name), outfit && h('p', {}, outfit.name),
    !has(pic) && prize && h('p', {}, `${goalText(prize.goal, titleOf(prize.song))}. ${prize.goal.kind === 'words' ? `You know ${progress(prize.song).known}.` : ''}`), acts);
}

/** An outfit on everybody who has it, and whose songs to wear it in. */
function openOutfit(group: string, outfit: Outfit, redraw: () => void): void {
  const acts = h('div', { class: 'lr-tools' });
  const note = h('p', { class: 'lr-lead', 'aria-live': 'polite' });
  const all = wearers(group, outfit);
  const draw = (): void => {
    acts.replaceChildren(...all.map(({ who, name, ids }) => {
      const on = groupWears(who) === outfit.id;
      const b = button('nx-pill', on ? `Stop wearing in ${name} songs` : `Wear in ${name} songs`, () => {
        wearGroup(who, on ? undefined : outfit.id);
        draw();
        acts.querySelector<HTMLElement>(`[data-who="${who}"]`)?.focus();
      }, { 'data-who': who, disabled: !on && ids.some((id) => !has(outfit.wear[id])) });
      return b;
    }));
    const apart = Object.keys(outfit.wear).map(Number).filter((id) => all.some((a) => groupWears(a.who) === outfit.id && a.ids.includes(id)) && (girlWears(`${group}/${id}`) ?? outfit.wear[id]) !== outfit.wear[id]);
    note.textContent = apart.length ? `${apart.map((id) => singerName(group, id)).join(', ')} will wear what you picked for them.`
      : acts.querySelector(':disabled') ? 'Win everyone’s picture to wear it in their songs.' : '';
  };
  draw();
  dialog('all', outfit.name, redraw, h('h2', {}, outfit.name), h('ul', { class: 'lr-lineup' }, ...Object.entries(outfit.wear).map(([id, pic]) =>
    h('li', {}, picture(group, pic, true), h('span', {}, singerName(group, Number(id)))))), acts, note);
}

const count = (pics: string[]): string => `${pics.filter(has).length} of ${pics.length}`;

/** Pictures just won, shown the once. Nothing when there are none. */
export function wonPictures(): HTMLElement | null {
  const pics = takeFresh();
  if (!pics.length) return null;
  const shown = pics.slice(0, 6);
  const tiles = shown.map((pic) => h('li', {}, button('lr-pic', h('span', {}, picture(about(pic).group, pic, true), h('b', {}, nameOf(pic))), () => openPicture(pic, () => {}))));
  if (!reducedMotion()) {
    tiles.forEach((t, i) => t.animate([{ transform: 'perspective(900px) translateY(24px) rotateY(80deg)', opacity: 0 }, { transform: 'perspective(900px)', opacity: 1 }],
      { duration: 480, delay: 150 + i * 90, easing: EASE.out, fill: 'backwards' }));
  }
  return h('section', { class: 'lr-won' }, h('h2', {}, pics.length > 1 ? `You won ${pics.length} pictures` : 'You won a picture'), h('ul', { class: 'lr-pics' }, ...tiles),
    pics.length > shown.length && h('a', { class: 'lr-link', href: `#album/${about(pics[0]).group}` }, 'See them all in your album'));
}

/** What still wins a picture in this song, nearest first; null once it's all won. */
export function nextPicture(song: string, known: number): string | null {
  const next = prizesOf(song).find((p) => !p.done && p.pics.some((pic) => !has(pic)));
  if (!next) return null;
  const names = [...new Set(next.pics.filter((pic) => !has(pic)).map(nameOf))];
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const more = next.goal.need - known;
  return next.goal.kind === 'round' ? `Get ${next.goal.need} of 10 to win ${names.length > 1 ? 'pictures' : 'a picture'} of ${who}.`
    : `Know ${more} more ${more === 1 ? 'word' : 'words'} from this song to win ${names.length > 1 ? 'pictures' : 'a picture'} of ${who}.`;
}

/** Back to the tile a dialog was opened from, which has been drawn again since. */
const focusOn = (key: string): void => main.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });

function groupPage(group: string): void {
  const { sets, pictures } = looksOf(group);
  const outfitTile = (o: Outfit): HTMLElement => {
    const pics = Object.values(o.wear);
    // The ones they have come first, so a started outfit shows its colours.
    const front = [...pics.filter(has), ...pics.filter((p) => !has(p))].slice(0, 3);
    const on = wearers(group, o).filter((w) => groupWears(w.who) === o.id).map((w) => w.name);
    return h('li', {}, button('lr-outfit', h('span', {}, h('span', { class: 'trio' }, ...front.map((p) => picture(group, p))), h('b', {}, o.name),
      h('span', { class: 'lr-got' }, on.length ? `Worn in ${on.join(', ')} songs` : count(pics))), () => openOutfit(group, o, () => { draw(); focusOn(o.id); }), { 'data-key': o.id }));
  };
  const draw = (): void => main.replaceChildren(
    h('div', { class: 'lr-hero' }, h('h1', {}, 'Album'), h('nav', { class: 'lr-filter', 'aria-label': 'Group' }, ...albumGroups().map((g) =>
      h('a', { class: 'nx-pill', href: `#album/${g}`, 'aria-current': g === group ? 'page' : undefined }, groupLabel(g))))),
    h('div', { class: 'lr-head' }, h('p', { class: 'lr-lead' }, `You have ${count(Object.values(pictures).flat())} pictures. Learning words and playing Fill the gap wins more.`),
      anyPicked(group) && button('nx-pill', 'Let each song choose the outfits', () => { songsChoose(group); draw(); })),
    h('ul', { class: 'lr-girls' }, ...Object.entries(pictures).map(([id, pics]) => {
      const mine = girlWears(`${group}/${id}`);
      return h('li', {}, h('a', { class: 'lr-pic', href: `#album/${group}/${id}` }, picture(group, mine ?? pics.filter(has).slice(-1)[0] ?? pics[0]),
        h('b', {}, singerName(group, Number(id))), h('span', { class: 'lr-got' }, count(pics))));
    })),
    h('h2', {}, 'Outfits'), h('ul', { class: 'lr-outfits' }, ...sets.map(outfitTile)));
  draw();
}

function girlPage(group: string, id: number): void {
  const all = looksOf(group).pictures[id];
  const pics = all.filter((pic) => has(pic) || howToWin(pic));
  const later = all.length - pics.length;
  const name = singerName(group, id);
  const draw = (): void => {
    const worn = girlWears(`${group}/${id}`);
    main.replaceChildren(
      h('div', { class: 'lr-hero' }, h('h1', {}, name), h('a', { class: 'nx-pill', href: `#album/${group}` }, `All of ${groupLabel(group)}`)),
      h('p', { class: 'lr-lead' }, `You have ${count(all)} pictures.${later ? ` ${later} more can be won once there are new songs.` : ''}`),
      h('ul', { class: 'lr-pics' }, ...pics.map((pic) => {
        const prize = has(pic) ? undefined : howToWin(pic);
        const text = has(pic) ? (pic === worn ? 'Wearing' : about(pic).outfit?.name) : prize && goalText(prize.goal, titleOf(prize.song));
        return h('li', {}, button(`lr-pic${pic === worn ? ' on' : ''}`, h('span', {}, picture(group, pic), h('span', { class: 'lr-got' }, text)), () => openPicture(pic, () => { draw(); focusOn(pic); }),
          { 'data-key': pic, 'aria-label': `${name}: ${text ?? 'picture'}` }));
      })));
  };
  draw();
}

export function albumPage(path: string[], usual: string): void {
  const groups = albumGroups();
  const group = groups.find((g) => g === path[0]) ?? groups.find((g) => g === usual) ?? groups[0];
  tintPage(null);
  setGroupBase(group);
  const id = Number(path[1]);
  if (looksOf(group).pictures[id]) girlPage(group, id);
  else groupPage(group);
}
