/** Switch a toggle button on or off, for the eye (`active`) and for screen readers. */
export function setPressed(el: Element | null | undefined, on: boolean): void {
  el?.classList.toggle('active', on);
  el?.setAttribute('aria-pressed', String(on));
}

/** Make a clickable icon or bare link work as a button from the keyboard and to
 *  screen readers. `label` is for elements with no text of their own. */
export function actAsButton(el: HTMLElement | null, label?: string): void {
  if (!el) return;
  el.removeAttribute('aria-hidden');
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  if (label) el.setAttribute('aria-label', label);
  // A mouse click doesn't move focus here: Space would then press this again
  // instead of playing or pausing.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();   // the page's own Space and Enter shortcuts
    if (!e.repeat) el.click();
  });
}
