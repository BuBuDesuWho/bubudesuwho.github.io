import { afterEach, describe, expect, it, vi } from 'vitest';

describe('saved flag log', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ['null', false],
    ['{"tag":"x"}', false],
    ['[null]', false],
    ['[{"tag":"BAD TS","text":"a"}]', true],
  ])('reads %s', async (raw, has) => {
    vi.stubGlobal('localStorage', { getItem: () => raw });
    const { hasLogEntries } = await import('./bubudle-log');
    expect(hasLogEntries()).toBe(has);
  });
});
