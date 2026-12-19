import { afterEach, describe, expect, it, vi } from 'vitest';

describe('kofi', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sets up when the browser blocks session storage', async () => {
    const blocked = () => { throw new DOMException('denied', 'SecurityError'); };
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    vi.stubGlobal('performance', { getEntriesByType: () => [{ type: 'reload' }] });
    vi.stubGlobal('document', {
      getElementById: () => ({ addEventListener() {}, querySelector: () => null, hidden: false }),
      querySelector: (sel: string) => (sel === '.kofi-button-wrap' ? { hidden: false } : null),
      addEventListener() {},
    });
    const { initKofi } = await import('./kofi');
    expect(initKofi).not.toThrow();
  });
});
