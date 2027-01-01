import { singerName } from '../album';
import { getGroupColors } from '../game';
import { groupLabel, parentGroupOf } from '../groups';
import { GROUP_HEX, tintPage } from '../nx/tint';
import { getStorage, setStorage } from '../storage';
import { CALLS, LIGHT, LIGHT_NAMES } from './dome-calls';
import { CAST, DAYS, daysUntil, nagoyaText, roof, songOn, type DomeDay } from './dome-days';
import { button, h } from './dom';
import { coverArt } from './home';
import { singerFace } from './singers';
import { saved, store, titleOf, today } from './store';

// learn.html#dome: one song a day until the Tokyo Dome show. Every song finished lights a panel of the
// roof. No page links here; once opened, it stays in the Learn bar (domeOpened).

const DONE = 'learn-dome';
const SUNG = 'learn-dome-sung';
/** A Fill the gap round this good finishes a song by itself. */
const GOOD_ROUND = 8;

const ids = (key: string): string[] => {
  const all = saved<unknown>(key, []);
  return Array.isArray(all) ? all.filter((id) => typeof id === 'string') : [];
};

function toggle(key: string, id: string): void {
  const all = new Set(ids(key));
  if (!all.delete(id)) all.add(id);
  setStorage(key, JSON.stringify([...all]));
}

export const domeOpened = (): boolean => getStorage(DONE) !== null;

const byRound = (id: string): boolean => (store.best[id] ?? 0) >= GOOD_ROUND;
const groupOf = (id: string): string => {
  const group = store.index.get(id)?.group ?? '';
  return parentGroupOf(group) ?? group;
};
const learnable = (id: string): boolean => store.list.some((s) => s.id === id);
const linkTo = (id: string): string => (learnable(id) ? `#${id}` : `play.html#${id}`);
const cardOf = (id: string): string => `#dome/${id}`;
const dayText = (date: string): string => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The song's singers who are on stage that day, each with the penlight colour to hold up. */
function onStage(id: string): HTMLElement {
  const group = groupOf(id);
  const singers = store.list.find((s) => s.id === id)?.singers;
  const here = CAST[group].filter((m) => !singers || singers.includes(m));
  const colours = getGroupColors(group);
  return h('ul', { class: 'lr-lights', 'aria-label': 'Penlight colors' }, ...here.map((m) =>
    h('li', {}, singerFace(group, m), h('span', {}, h('b', {}, singerName(group, m)), h('small', {}, LIGHT_NAMES[group][m])), h('i', { style: `background:${/white/.test(LIGHT_NAMES[group][m]) ? '#fff' : colours[m]}` }))));
}

function dome(done: Set<string>, now: DomeDay): HTMLElement {
  const panels = roof();
  const svg = panels.map((points, i) => {
    const { id, date } = DAYS[i];
    const lit = done.has(id);
    return `<a href="${cardOf(id)}" class="${lit ? 'lit' : ''}"${lit ? ` style="--c:${GROUP_HEX[groupOf(id)]}"` : ''}>`
      + `<title>${dayText(date)}: ${titleOf(id).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title><polygon points="${points}"/></a>`;
  }).join('');
  return h('div', { class: 'lr-dome', html:
    `<svg viewBox="-4 -4 408 196" role="group" aria-label="The roof: ${done.size} of ${DAYS.length} panels lit">${svg}`
    + `<polygon class="now" points="${panels[DAYS.indexOf(now)]}"/>`
    + '<path class="wall" d="M0 154H400L388 188H12Z"/></svg>' });
}

function callsOf(id: string): (HTMLElement | false)[] {
  const song = CALLS[id];
  if (!song) return [];
  return [h('h3', {}, 'What to shout'),
    h('dl', { class: 'lr-calls' }, ...song.calls.flatMap(([cue, shout]) => [h('dt', {}, cue), h('dd', {}, shout)])),
    h('p', { class: 'lr-kind' }, 'From an unofficial ', h('a', { href: song.guide, target: '_blank', rel: 'noopener' }, 'fan guide'), '. Follow the people around you.')];
}

function todayCard(day: DomeDay, done: Set<string>, redraw: () => void): HTMLElement {
  const { id } = day;
  const group = groupOf(id);
  return h('section', { class: 'lr-today' }, h('a', { href: linkTo(id), 'aria-label': titleOf(id) }, coverArt(id)), h('div', {},
    h('h2', {}, titleOf(id)),
    h('p', { class: 'lr-kind' }, [groupLabel(group), nagoyaText(day.nagoya)].filter(Boolean).join(', ')),
    h('div', { class: 'lr-tools' },
      learnable(id) && h('a', { class: 'nx-go', href: `#${id}` }, 'Learn the words'),
      h('a', { class: learnable(id) ? 'nx-pill' : 'nx-go', href: `play.html#${id}` }, 'Play the singer quiz'),
      !byRound(id) && button('nx-pill lr-did', done.has(id) ? 'Finished' : 'Mark finished', () => { toggle(DONE, id); redraw(); }, { 'aria-pressed': done.has(id) })),
    h('h3', {}, 'Penlight colors'), LIGHT[id] && h('p', {}, LIGHT[id]), onStage(id), ...callsOf(id)));
}

function dayRow(day: DomeDay, done: Set<string>, now: DomeDay, over: boolean, redraw: () => void): HTMLElement {
  const { id, date } = day;
  const sung = ids(SUNG).includes(id);
  return h('li', { class: done.has(id) ? 'lit' : undefined, style: `--c:${GROUP_HEX[groupOf(id)]}`, 'aria-current': id === now.id ? 'date' : undefined },
    h('a', { href: cardOf(id) }, h('time', { datetime: date }, dayText(date)), h('i', { role: 'img', 'aria-label': done.has(id) ? 'Finished' : 'Not finished' }), h('b', {}, titleOf(id))),
    over && button('nx-pill', 'They sang it', () => { toggle(SUNG, id); redraw(); }, { 'aria-pressed': sung }));
}

/** `picked`: the song whose card to show in place of the day's. */
export function domePage(main: HTMLElement, picked?: string): void {
  if (!domeOpened()) setStorage(DONE, '[]');
  const draw = (): void => {
    const chosen = DAYS.find((d) => d.id === picked);
    const now = chosen ?? songOn(today());
    const left = daysUntil(today());
    const over = left <= 0;
    const ticked = new Set(ids(DONE));
    const done = new Set(DAYS.map((d) => d.id).filter((id) => ticked.has(id) || byRound(id)));
    const guessed = DAYS.filter((d) => ids(SUNG).includes(d.id)).length;
    tintPage(now.id);
    main.replaceChildren(
      h('div', { class: 'lr-road' },
        h('header', {}, h('h1', {}, left > 0 ? `${left} ${left === 1 ? 'day' : 'days'} to Tokyo Dome` : left === 0 ? 'Tokyo Dome is today' : 'Road to Tokyo Dome'),
          over ? h('p', { class: 'lr-lead' }, `They sang ${guessed} of these ${DAYS.length} songs.`) : null, dome(done, now)),
        (!over || chosen) && todayCard(now, done, draw)),
      h('ol', { class: 'lr-days' }, ...DAYS.map((d) => dayRow(d, done, now, over, draw))));
  };
  draw();
}
