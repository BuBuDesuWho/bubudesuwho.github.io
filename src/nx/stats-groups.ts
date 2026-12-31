import { h } from '../dom';
import { getGroup } from '../groups';
import { reducedMotion } from '../motion';
import { setStorage } from '../storage';
import type { GroupName } from '../types';
import { onUiMode, uiMode } from '../ui-mode';
import { menuGroups } from '../ui-menu';
import { setGroupPress, showMenuGroup } from './menu';
import { bandGroup } from './title-band';

// Stats for one group, or all of them. The address keeps the choice, so going
// to a song and back, or reloading, returns to it. Classic has only the whole.

export function mountStatsGroups(draw: (group: GroupName | null) => void): void {
  const row = document.getElementById('stats-groups');
  const page = document.querySelector<HTMLElement>('.stats-page');
  const groups = menuGroups();
  if (!row || !page || groups.length < 2) { draw(null); return; }

  const asked = (): GroupName | null => {
    const slug = location.hash.slice(1);
    return uiMode() !== 'classic' && groups.some((g) => g.slug === slug) ? slug : null;
  };
  const buttons = [null, ...groups].map((g) => {
    const b = h('button', { type: 'button' }, g ? h('img', { src: g.icon, alt: g.name }) : 'All');
    b.dataset.group = g?.slug ?? '';
    b.onclick = () => go(g?.slug ?? null);
    return b;
  });
  row.replaceChildren(...buttons);
  row.hidden = false;

  let shown: GroupName | null | undefined;
  function show(): void {
    const group = asked();
    if (group === shown) return;
    const first = shown === undefined;
    shown = group;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.group === (group ?? '')));
    page!.classList.toggle('one-group', !!group);
    for (const li of page!.querySelectorAll<HTMLElement>('#group-completion > li')) {
      let slug = li.dataset.group;
      while (slug && slug !== group && getGroup(slug)?.parent) slug = getGroup(slug)!.parent;
      li.hidden = !!group && slug !== group;
    }
    draw(group);
    bandGroup(group);
    showMenuGroup(group ?? '');
    if (first || reducedMotion()) return;
    for (const el of page!.children) if (el !== row) el.animate([{ opacity: 0, transform: 'translateY(8px)' }, {}], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
  function go(group: GroupName | null): void {
    if (group) setStorage('group', group);
    history.replaceState(null, '', group ? `#${group}` : location.pathname + location.search);
    show();
  }
  addEventListener('hashchange', show);
  onUiMode(show);
  setGroupPress(go);
  show();
}
