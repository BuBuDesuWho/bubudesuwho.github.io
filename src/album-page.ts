import './album.css';
import { about, claimWins, gatherEvidence, girlWears, GROUP_ORDER, groupWears, has, howToWin, looksOf, picksIn, pictureUrl, singerName, undress, unpick, wearers, wearGirl, wearGroup, wonText, type HowTo, type Pick } from './album';
import { loadIndex } from './config';
import { button, h, type Kid } from './dom';
import type { Evidence } from './feats';
import { groupLabel } from './groups';
import { drawBand } from './nx/title-band';
import { getStorage } from './storage';
import { setCoverSrc } from './thumbs';
import type { MenuSong } from './types';
import { initThemeToggle } from './ui-about';
import { buildMenu } from './ui-menu';
import type { Outfit } from './wardrobe';

// album.html: every picture by group and girl, how to win the ones still
// missing, and what everybody wears once a song's singers are shown.

const main = document.getElementById('album')!;

let evidence: Evidence;
let songsById = new Map<string, MenuSong>();
const goal = (pic: string): HowTo | undefined => howToWin(pic, evidence);

/** Eager only where the picture is the point of what just opened. */
function picture(group: string, pic: string, eager = false): HTMLImageElement {
  const img = h('img', { width: 260, height: 420, alt: '', loading: eager ? undefined : 'lazy', decoding: 'async', class: has(pic) ? '' : 'locked' });
  img.src = pictureUrl(group, pic);
  return img;
}

function dialog(cls: string, label: string, closed: () => void, ...kids: Kid[]): void {
  const box = h('dialog', { class: `al-dialog ${cls}`, 'aria-label': label, click: (e: Event) => { if (e.target === box) box.close(); } },
    h('div', { class: 'al-sheet' }, button('al-close', '×', () => box.close(), { 'aria-label': 'Close' }), ...kids));
  box.addEventListener('close', () => {
    // Another page may already be up: closing is only heard about later.
    if (!box.isConnected) return;
    box.remove();
    closed();
  });
  main.append(box);
  box.showModal();
}

const WORN = 'Bubudle shows what you pick once the answer is out.';

/** One picture, large: wear it, or see how to win it. */
function openPicture(pic: string, closed: () => void): void {
  const { group, id, outfit } = about(pic);
  const who = `${group}/${id}`;
  const name = singerName(group, id);
  const acts = h('div', { class: 'al-acts' });
  const draw = (): void => {
    const on = girlWears(who) === pic;
    acts.replaceChildren(button(`btn ${on ? 'btn-default' : 'btn-primary'}`, on ? 'Stop wearing this' : 'Wear this', () => {
      wearGirl(who, on ? undefined : pic);
      draw();
      (acts.firstElementChild as HTMLElement).focus();
    }));
  };
  const how = has(pic) ? undefined : goal(pic);
  if (has(pic)) draw();
  else if (how) acts.append(h('a', { class: 'btn btn-primary', href: how.link }, how.label));
  dialog('one', name, closed, picture(group, pic, true), h('h2', {}, name), outfit && h('p', {}, outfit.name), how ? h('p', {}, how.text) : h('p', { class: 'al-lead' }, WORN), acts);
}

/** An outfit on everybody who has it, and whose songs to wear it in. */
function openOutfit(group: string, outfit: Outfit, closed: () => void): void {
  const acts = h('div', { class: 'al-acts' });
  const note = h('p', { class: 'al-lead', 'aria-live': 'polite' });
  const all = wearers(group, outfit);
  const next = Object.values(outfit.wear).find((pic) => !has(pic));
  const how = next ? goal(next) : undefined;
  const draw = (): void => {
    acts.replaceChildren(...(how ? [h('a', { class: 'btn btn-primary', href: how.link }, how.label)] : []), ...all.flatMap(({ who, name, ids }) => {
      const on = groupWears(who) === outfit.id;
      if (!on && ids.some((id) => !has(outfit.wear[id]))) return [];
      return [button('btn btn-default', on ? `Stop wearing in ${name} songs` : `Wear in ${name} songs`, () => {
        wearGroup(who, on ? undefined : outfit.id);
        draw();
        acts.querySelector<HTMLElement>(`[data-who="${who}"]`)?.focus();
      }, { 'data-who': who })];
    }));
    const apart = Object.keys(outfit.wear).map(Number).filter((id) => all.some((a) => groupWears(a.who) === outfit.id && a.ids.includes(id)) && (girlWears(`${group}/${id}`) ?? outfit.wear[id]) !== outfit.wear[id]);
    note.textContent = apart.length ? `${apart.map((id) => singerName(group, id)).join(', ')} will wear what you picked for them.` : '';
  };
  draw();
  dialog('all', outfit.name, closed, h('h2', {}, outfit.name), h('ul', { class: 'al-lineup' }, ...Object.entries(outfit.wear).map(([id, pic]) =>
    h('li', {}, picture(group, pic, true), h('span', {}, singerName(group, Number(id)))))), how ? h('p', {}, how.text) : h('p', { class: 'al-lead' }, WORN), acts, note);
}

const count = (pics: string[]): string => `${pics.filter(has).length} of ${pics.length}`;

/** Back to the tile a dialog was opened from, which has been drawn again since. */
const focusOn = (key: string): void => main.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });

const groupTabs = (group: string): HTMLElement => h('nav', { class: 'al-groups', 'aria-label': 'Group' }, ...GROUP_ORDER.map((g) =>
  h('a', { class: 'btn btn-default', href: `#${g}`, 'aria-current': g === group ? 'page' : undefined }, groupLabel(g))));

let news = '';

/** The cover for a song, the singer in it for anything else. */
function pickPicture(group: string, p: Pick): HTMLImageElement | undefined {
  const cover = p.kind === 'songs' && songsById.get(p.who.slice(group.length + 1))?.cover;
  if (!cover) return p.pic ? picture(group, p.pic) : undefined;
  const img = h('img', { class: 'cover', alt: '', decoding: 'async' });
  setCoverSrc(img, cover);
  return img;
}

/** Everything picked for this group, each with its way off. */
function wornList(group: string, redraw: () => void): HTMLElement {
  const picks = picksIn(group, (id) => songsById.get(id)?.name);
  const rows = picks.map((p, i) => h('li', {}, h('span', { class: 'al-mini' }, pickPicture(group, p)),
    h('span', { class: 'al-who' }, p.link ? h('a', { href: p.link }, p.name) : h('b', {}, p.name), h('span', { class: 'al-got' }, p.what)),
    button('btn btn-default', 'Stop wearing', () => {
      unpick(p);
      redraw();
      const left = main.querySelectorAll<HTMLElement>('.al-worn li button');
      (left[Math.min(i, left.length - 1)] ?? main.querySelector<HTMLElement>('.al-groups [aria-current]'))?.focus({ preventScroll: true });
    }, { 'aria-label': `Stop wearing: ${p.name}` })));
  return h('section', { class: 'al-worn' }, h('h2', {}, 'What you picked'),
    picks.length ? h('ul', {}, ...rows) : h('p', { class: 'al-lead' }, 'Every song has its default outfits. Open a singer or an outfit to pick your own.'),
    picks.length > 0 && button('btn btn-default', 'Use the default outfits for everything', () => { undress(group); redraw(); }));
}

function groupPage(group: string): void {
  const { sets, pictures } = looksOf(group);
  const outfitTile = (o: Outfit): HTMLElement => {
    const pics = Object.values(o.wear);
    // The ones they have come first, so a started outfit shows its colours.
    const front = [...pics.filter(has), ...pics.filter((p) => !has(p))].slice(0, 3);
    const on = wearers(group, o).filter((w) => groupWears(w.who) === o.id).map((w) => w.name);
    const missing = pics.find((p) => !has(p));
    const text = on.length ? `Worn in ${on.join(', ')} songs` : (missing && goal(missing)?.text) ?? count(pics);
    return h('li', {}, button('al-tile', h('span', {}, h('span', { class: 'al-trio' }, ...front.map((p) => picture(group, p))), h('b', {}, o.name),
      h('span', { class: 'al-got' }, text)), () => openOutfit(group, o, () => { draw(); focusOn(o.id); }), { 'data-key': o.id }));
  };
  const draw = (): void => main.replaceChildren(
    groupTabs(group),
    h('p', { class: 'al-lead', role: 'status' }, news),
    h('div', { class: 'al-head' }, h('p', { class: 'al-lead' }, `You have ${count(Object.values(pictures).flat())} pictures.`)),
    wornList(group, draw),
    h('h2', {}, 'Singers'),
    h('ul', { class: 'al-girls' }, ...Object.entries(pictures).map(([id, pics]) => {
      const mine = girlWears(`${group}/${id}`);
      return h('li', {}, h('a', { class: 'al-tile', href: `#${group}/${id}` }, picture(group, mine ?? pics.filter(has).slice(-1)[0] ?? pics[0]),
        h('b', {}, singerName(group, Number(id))), h('span', { class: 'al-got' }, count(pics))));
    })),
    h('h2', {}, 'Outfits'), h('ul', { class: 'al-outfits' }, ...sets.map(outfitTile)));
  draw();
}

function girlPage(group: string, id: number): void {
  const pics = looksOf(group).pictures[id];
  const name = singerName(group, id);
  /** The nearest to being won first. */
  const missing = (): string[] => pics.filter((p) => !has(p)).map((p) => ({ p, left: goal(p)?.left ?? Infinity })).sort((a, b) => (a.left === b.left ? 0 : a.left - b.left)).map(({ p }) => p);
  const draw = (): void => {
    const worn = girlWears(`${group}/${id}`);
    main.replaceChildren(
      groupTabs(group),
      h('h2', {}, name),
      h('div', { class: 'al-head' }, h('p', { class: 'al-lead' }, `You have ${count(pics)} pictures.`),
        worn && button('btn btn-default', 'Use her default outfits', () => { wearGirl(`${group}/${id}`); draw(); })),
      h('ul', { class: 'al-pics' }, ...[...pics.filter(has), ...missing()].map((pic) => {
        const text = has(pic) ? (pic === worn ? 'Wearing' : about(pic).outfit?.name) : goal(pic)?.text;
        return h('li', {}, button(`al-tile${pic === worn ? ' on' : ''}`, h('span', {}, picture(group, pic), h('span', { class: 'al-got' }, text)), () => openPicture(pic, () => { draw(); focusOn(pic); }),
          { 'data-key': pic, 'aria-label': `${name}: ${text ?? 'picture'}` }));
      })));
  };
  draw();
}

function show(): void {
  const [first, member, pic] = location.hash.slice(1).split('/');
  const usual = getStorage('group') ?? '';
  const group = GROUP_ORDER.find((g) => g === first) ?? GROUP_ORDER.find((g) => g === usual) ?? GROUP_ORDER[0];
  drawBand({ group, id: 0 });
  scrollTo(0, 0);
  const id = Number(member);
  if (!looksOf(group).pictures[id]) { groupPage(group); return; }
  girlPage(group, id);
  if (pic && looksOf(group).pictures[id].includes(pic)) {
    // Closing it leaves her page, so opening the same link again works.
    openPicture(pic, () => { history.replaceState(null, '', `#${group}/${id}`); girlPage(group, id); focusOn(pic); });
  }
}

export async function initAlbumPage(): Promise<void> {
  initThemeToggle();
  const songs = await loadIndex();
  buildMenu(songs);
  evidence = gatherEvidence(songs);
  songsById = new Map(songs.map((s) => [s.id, s]));
  const won = claimWins(evidence);
  if (won.outfits.length || won.pics.length) news = `You won ${wonText(won)}.`;
  addEventListener('hashchange', show);
  show();
}
