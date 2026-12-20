import { describe, expect, it } from 'vitest';
import { readableAccent } from './tint';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('readableAccent', () => {
  it('leaves a colour white text already reads on', () => {
    expect(readableAccent('#1d5c97')).toBe('#1d5c97');
  });
  it('darkens pale colours to 4.5:1 under white', () => {
    for (const hex of ['#ffe45c', '#ffffff', '#bacde2', '#f1b8c5']) {
      expect(1.05 / (lum(readableAccent(hex)) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('falls back to the plain accent on a value that is not a hex colour', () => {
    expect(readableAccent('red')).toBe('#7a5cc0');
  });
});
