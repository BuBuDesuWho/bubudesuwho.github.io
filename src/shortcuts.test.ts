import { describe, expect, it } from 'vitest';
import { shortcutAllowed } from './shortcuts';

describe('shortcutAllowed', () => {
  const on = (tagName: string, type = '', role: string | null = null) =>
    ({ tagName, type, isContentEditable: false, getAttribute: () => role }) as unknown as EventTarget;
  const press = (key: string, target = on('BODY'), mods: Partial<KeyboardEvent> = {}) =>
    shortcutAllowed({ key, target, metaKey: false, ctrlKey: false, altKey: false, ...mods });

  it('allows plain keys when nothing is focused', () => {
    expect(['Enter', 'c', ' '].map((k) => press(k))).toEqual([true, true, true]);
  });

  it('leaves browser shortcuts such as Cmd+C alone', () => {
    expect(press('c', on('BODY'), { metaKey: true })).toBe(false);
    expect(press('c', on('BODY'), { ctrlKey: true })).toBe(false);
    expect(press('Enter', on('BODY'), { altKey: true })).toBe(false);
  });

  it('never fires while typing', () => {
    expect(['Enter', 'c', ' '].map((k) => press(k, on('INPUT', 'text')))).toEqual([false, false, false]);
    expect(press('c', on('TEXTAREA'))).toBe(false);
  });

  it.each([['BUTTON', null], ['A', null], ['SPAN', 'button']])('leaves Enter and Space to a focused %s', (tag, role) => {
    const target = on(tag, '', role);
    expect(['Enter', ' '].map((k) => press(k, target))).toEqual([false, false]);
    expect(press('c', target)).toBe(true);
  });

  it('still works after dragging a slider', () => {
    expect(['Enter', 'c', ' '].map((k) => press(k, on('INPUT', 'range')))).toEqual([true, true, true]);
  });
});
