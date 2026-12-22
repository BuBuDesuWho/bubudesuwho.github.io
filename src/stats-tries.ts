// Stats page: answer speed and first tries. The figures and how many answers
// each one needs are in try-stats.ts.
import '../css/stats-tries.css';
import { canonicalMember, getGroup, groupLabel, isExcludedFrom, memberName } from './groups';
import { drawInOnView } from './stats-progress';
import { loadTries, type TryPlay } from './storage';
import type { MenuSong } from './types';
import {
  accuracy, median, MIN_TIMES, MIN_TRIES, mixUps, singerSpeeds, speedTries, timeline, trend,
  type GroupTry, type SingerRef, type SingerSpeed, type Trend,
} from './try-stats';

const secs = (s: number) => `${s.toFixed(1)} s`;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const nameOf = (s: SingerRef) => memberName(s.group, s.id) ?? '?';

function make(tag: string, cls: string, text = ''): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

/** Every line with its song's group; songs no longer listed, and groups left out of Stats, are skipped. */
export function withGroups(plays: TryPlay[], songs: MenuSong[]): GroupTry[] {
  const groupOf = new Map(songs.filter((s) => !s.hidden && !isExcludedFrom(s.group, 'stats')).map((s) => [s.id, s.group]));
  return plays.flatMap(({ songId, lines }) => {
    const group = groupOf.get(songId);
    return group ? lines.map((l) => ({ ...l, group })) : [];
  });
}

export function renderTries(songs: MenuSong[]): void {
  const body = document.getElementById('tries-body');
  if (!body) return;
  const tries = withGroups(loadTries(), songs);
  const right = accuracy(tries);
  if (!right) {
    const so = tries.length ? `${tries.length} so far.` : "Earlier plays didn't save this.";
    body.replaceChildren(make('p', 'tries-note', `Shows up once you've checked ${MIN_TRIES} lines on the play page. Pick while the song plays to have your speed counted. ${so}`));
    return;
  }

  const times = speedTries(tries).map((t) => t.seconds);
  const timed = times.length >= MIN_TIMES;
  const ribbon = make('div', 'stats-ribbon');
  const cell = (num: string, label: string) => {
    if (ribbon.childElementCount) {
      const rule = make('span', 'stat-rule');
      rule.setAttribute('aria-hidden', 'true');
      ribbon.append(rule);
    }
    const c = make('div', 'stat-cell');
    c.append(make('span', 'stat-num', num), make('span', 'stat-label', label));
    ribbon.append(c);
  };
  if (timed) cell(secs(median(times)), 'Typical answer time');
  cell(pct(right.first), 'Right first try');
  cell(pct(right.final), 'Right in the end');
  body.replaceChildren(ribbon);

  if (!timed) {
    body.append(make('p', 'tries-note', `Answer time needs ${MIN_TIMES} solo lines picked while the song plays and right first try. ${times.length} so far.`));
  } else {
    body.append(make('p', 'tries-note', 'Time runs from the start of a line to your first pick, on solo lines you got right first try.'));
    const change = trend(times);
    if (change) body.append(...trendBlock(change, timeline(times)));
  }

  const columns = make('div', 'tries-columns');
  const speeds = singerSpeeds(tries, canonicalMember);
  if (speeds) {
    const most = Math.max(...speeds.slowest.map((s) => s.seconds));
    columns.append(speedBlock('Quickest to recognise', speeds.fastest, most), speedBlock('Slowest to recognise', speeds.slowest, most));
  }
  const pairs = mixUps(tries, canonicalMember);
  if (pairs.length) {
    const list = make('ul', 'mixups');
    for (const p of pairs) {
      const li = make('li', '');
      const words = make('span', '');
      words.append('Picked ', make('b', '', nameOf(p.picked)), ' when it was ', make('b', '', nameOf(p.was)));
      li.append(words, make('span', 'group-row-count', `${p.times} of ${p.of} lines`));
      list.append(li);
    }
    columns.append(block('Mixed up most', list));
  }
  if (columns.childElementCount) body.append(columns);
  drawInOnView([...body.querySelectorAll<HTMLElement>('.group-row')]);
}

function block(title: string, content: HTMLElement): HTMLElement {
  const box = make('div', 'tries-block');
  box.append(make('h3', 'ach-category', title), content);
  return box;
}

function trendBlock(t: Trend, bars: number[]): HTMLElement[] {
  const verdict = { faster: "You're getting faster.", slower: "You're getting slower.", same: 'About the same.' }[t.way];
  const out = [
    make('h3', 'ach-category', 'Over time'),
    make('p', 'tries-trend', `Last ${t.span} answers: ${secs(t.now)}. The ${t.span} before: ${secs(t.before)}. ${verdict}`),
  ];
  if (bars.length) {
    const chart = make('div', 'tries-chart');
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', `Typical answer time, oldest to newest: ${bars.map(secs).join(', ')}`);
    const most = Math.max(...bars);
    for (const b of bars) {
      const col = make('span', 'col');
      const bar = make('i', '');
      bar.style.setProperty('--share', String(b / most));
      col.append(make('span', '', b.toFixed(1)), bar);
      chart.append(col);
    }
    const ends = make('div', 'tries-ends');
    ends.append(make('span', '', 'Oldest'), make('span', '', 'Newest'));
    const box = make('div', 'tries-chart-box');
    box.append(chart, ends);
    out.push(box);
  }
  return out;
}

function speedBlock(title: string, singers: SingerSpeed[], most: number): HTMLElement {
  const list = make('ul', 'group-completion');
  for (const s of singers) {
    const li = make('li', 'group-row');
    const bar = make('span', 'group-row-bar');
    const fill = make('span', '');
    fill.style.width = `${(s.seconds / most) * 100}%`;
    fill.style.background = getGroup(s.group)?.members.find((m) => m.id === s.id)?.color ?? '';
    bar.append(fill);
    li.title = `${nameOf(s)} (${groupLabel(s.group)}): ${secs(s.seconds)} over ${s.answers} lines`;
    li.append(make('span', 'group-row-name', nameOf(s)), bar, make('span', 'group-row-count', secs(s.seconds)));
    list.append(li);
  }
  return block(title, list);
}
