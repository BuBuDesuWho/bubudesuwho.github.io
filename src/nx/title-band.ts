import { GROUP_ORDER, groupFront, loadAlbum, looksOf, ownPicture, pictureUrl } from '../album';
import { ensureGroups } from '../config';
import { h } from '../dom';
import { getFavorite, onFavorite } from '../favorite';
import { faceClass } from '../front-girls';
import { memberName } from '../groups';
import { pageColours, type Who } from '../page-colours';

// The art on a page's title band. The band itself is there from the first paint
// (partials/page-colours.ts and pages.css), so this only ever fills it in.

const MEMBERS = 'css/images/members/';

function cutout(group: string, id: number): HTMLImageElement {
  const pic = ownPicture(group, id)!;
  return h('img', { class: faceClass(pic), alt: '', width: 260, height: 420, decoding: 'async', src: pictureUrl(group, pic) });
}

/** One singer and her signature. Someone with no cutout has no signature either: a portrait and a printed name stand in. */
function single({ group, id }: Who): HTMLElement[] {
  if (looksOf(group).pictures[id] && ownPicture(group, id)) {
    return [h('img', { class: 'band-sig', alt: '', src: `${MEMBERS}${group}/${id}-signature.webp` }), h('span', { class: 'band-her' }, cutout(group, id))];
  }
  const face = h('img', { alt: '', width: 200, height: 200, src: `${MEMBERS}${group}/${id}.webp` });
  face.onerror = () => face.remove();
  return [h('span', { class: 'band-name' }, memberName(group, id) ?? ''), h('span', { class: 'band-her band-face' }, face)];
}

const several = (who: Who[]): HTMLElement[] => [h('span', { class: `band-crowd n${who.length}` }, ...who.map((w) => cutout(w.group, w.id)))];

/** Everyone's page: one from each group. */
const EVERYONE: Who[] = GROUP_ORDER.map((group) => ({ group, id: 1 }));

function art(who: Who | null): HTMLElement[] {
  if (who?.id) return single(who);
  if (!who) return several(EVERYONE);
  const fav = getFavorite();
  return several(groupFront(who.group, fav?.group === who.group ? fav.id : undefined).map((id) => ({ group: who.group, id })));
}

/** Colour the page for someone and stand them on its band. */
export function drawBand(who: Who | null): void {
  pageColours()?.paint(who);
  const row = document.querySelector('.navbar-title-row');
  if (!row) return;
  const box = row.querySelector('.band-art') ?? row.appendChild(h('span', { class: 'band-art nx-only', 'aria-hidden': 'true' }));
  box.replaceChildren(...art(who));
}

let draw: (() => void) | null = null;
let group: string | null = null;
/** Stats: one group's band while it shows only them. */
export function bandGroup(slug: string | null): void {
  if (slug === group) return;
  group = slug;
  draw?.();
}

/** For a page that belongs to nobody in particular. */
export async function mountTitleBand(): Promise<void> {
  await ensureGroups();
  loadAlbum();
  draw = () => drawBand(group ? { group, id: 0 } : pageColours()?.who() ?? null);
  draw();
  onFavorite(draw);
}
