import { pageColours } from '../page-colours';
import { setGroupBase, setPageBase } from './tint';

/** The group a page is filtered to gives it its colours; with none (null) it's the favorite's, or the last group's. */
export function setPageGroup(group: string | null): void {
  if (group) { setGroupBase(group); return; }
  const who = pageColours()?.who();
  const c = who && pageColours()!.of(who.group, who.id);
  setPageBase(c ? { ac: c[0], ti: c[1] } : null);
}
