import { describe, it, expect } from 'vitest';
import { cutoutUrls, handLayout } from './bubudle-card';
import cardArt from './card-art.json';

// The card DOM is checked in the browser (no jsdom here); these are the pure parts.

describe('handLayout', () => {
  it('gives one singer a single, slightly tilted card', () => {
    expect(handLayout(1)).toEqual({ mode: 'cards', w: 100, h: 140, poses: [{ x: 0, y: 0, a: -2 }] });
  });
  it('fans two cards evenly, overlapping 16%', () => {
    const { mode, w, h, poses } = handLayout(2);
    expect([mode, w, h]).toEqual(['cards', 92, 129]);
    expect(poses.map((p) => p.a)).toEqual([-7, 7]);
    expect(poses[1].x).toBeCloseTo(-poses[0].x);
    expect((poses[1].x - poses[0].x) / w).toBeCloseTo(0.84);
  });
  it('holds three cards with the outer two a little lower', () => {
    const { w, h, poses } = handLayout(3);
    expect([w, h]).toEqual([84, 118]);
    expect(poses.map((p) => p.a)).toEqual([-10, 0, 10]);
    expect(poses.map((p) => p.y)).toEqual([5, 0, 5]);
    expect(poses[1].x).toBe(0);
  });
  it('shows four singers as one row of larger chips', () => {
    const { mode, w, poses } = handLayout(4);
    expect([mode, w, poses.length]).toEqual(['chips', 48, 4]);
    expect(new Set(poses.map((p) => p.y)).size).toBe(1);
  });
  it('splits nine over two centred rows', () => {
    const { poses } = handLayout(9);
    const rows = [...new Set(poses.map((p) => p.y))].map((y) => poses.filter((p) => p.y === y));
    expect(rows.map((r) => r.length)).toEqual([5, 4]);
    for (const row of rows) expect(row.reduce((sum, p) => sum + p.x, 0)).toBeCloseTo(0);
  });
  it('stops at ten chips, the last one left for "+N"', () => {
    expect(handLayout(10).poses).toHaveLength(10);
    expect(handLayout(12).poses).toHaveLength(10);
  });
});

describe('cutoutUrls', () => {
  it('goes through every card, one a day', () => {
    const cards = cardArt.aqours['1'];
    const days = cards.map((_, i) => cutoutUrls('/', 'aqours', 1, `2026-12-${18 + i}`)[0]);
    expect(new Set(days)).toEqual(new Set(cards.map((c) => `/css/images/thumbs/cutouts/aqours/${c}.webp`)));
  });
  it('picks the card the X video shows that day', () => {
    const i = (Date.UTC(2026, 11, 18) / 86_400_000 + 1) % cardArt.aqours['1'].length;
    expect(cutoutUrls('/', 'aqours', 1, '2026-12-18')[0]).toContain(`/${cardArt.aqours['1'][i]}.webp`);
  });
  it('has none for guests and groups without art', () => {
    expect(cutoutUrls('/', 'aqours', 10, '2026-12-18')).toEqual([]);
    expect(cutoutUrls('/', 'twice', 1, '2026-12-18')).toEqual([]);
    expect(cutoutUrls('/', 'saint-aqours-snow', 10, '2026-12-18')).toEqual([]);
  });
});
