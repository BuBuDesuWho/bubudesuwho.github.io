import { describe, expect, it } from 'vitest';
import { fitSize, isNormal, NORMAL, parseSizes, stepSize } from './play-size';

describe('play screen sizes', () => {
  it('starts normal, whatever is in storage', () => {
    for (const raw of [null, '', 'nope', 'null', '[]', '{"pad":"big"}']) expect(parseSizes(raw)).toEqual(NORMAL);
  });
  it('keeps what was saved, inside the limits', () => {
    expect(parseSizes('{"side":9999,"song":0.3,"text":0.1}')).toEqual({ side: 420, song: 0.3, pad: 1, text: 0.8 });
  });
  it('puts the lyric sheet away when it is squeezed shut', () => {
    expect(fitSize('song', 0.05)).toBe(0);
    expect(fitSize('song', 0.15)).toBe(0.2);
    expect(parseSizes('{"song":0}').song).toBe(0);
  });
  it('steps by tenths and stops at the ends', () => {
    expect(stepSize('text', 1, 1)).toBe(1.1);
    expect(stepSize('text', 0.8, -1)).toBe(0.8);
    expect(stepSize('pad', 1.234, 1)).toBe(1.3);
  });
  it('knows when there is nothing to reset', () => {
    expect(isNormal({ ...NORMAL })).toBe(true);
    expect(isNormal({ ...NORMAL, pad: 1.2 })).toBe(false);
  });
});
