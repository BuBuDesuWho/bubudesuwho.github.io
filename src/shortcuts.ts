/** Whether Bubudle may act on this key press. Browser shortcuts (Cmd+C), text
 *  being typed, and Enter or Space on a focused control are left alone. */
export function shortcutAllowed(e: Pick<KeyboardEvent, 'key' | 'target' | 'metaKey' | 'ctrlKey' | 'altKey'>): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as HTMLInputElement | null;
  // A slider keeps focus after a drag but has no use for these keys.
  const typing = (el?.tagName === 'INPUT' && el.type !== 'range') || el?.tagName === 'TEXTAREA' || el?.isContentEditable;
  if (typing) return false;
  const control = el?.tagName === 'BUTTON' || el?.tagName === 'A' || el?.getAttribute?.('role') === 'button';
  return !(control && (e.key === 'Enter' || e.key === ' '));
}
