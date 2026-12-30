import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import anime from '../themes.anime.json';
import kpop from '../themes.kpop.json';
import { chroma, fromLab, GROUP_HEX, groundOf, groupColours, MIN_CHROMA, nightOf, readableAccent, toLab, vividPaper, type SongColours } from './tint';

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

describe('every song\'s colours', () => {
  const css = readFileSync('src/nx/nx.css', 'utf8');
  const mix = (a: string, b: string, part: number) => {
    const [x, y] = [toLab(a), toLab(b)];
    return fromLab([0, 1, 2].map((i) => x[i] * part + y[i] * (1 - part)) as [number, number, number], true)!;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  const nightGround = ({ ac }: SongColours) => mix(ac, nightOf(ac), 0.3);
  const coloursOf = (pair: string): SongColours => {
    const [paper, accent] = pair.split(' ');
    const ac = readableAccent(accent);
    return { ac, ti: vividPaper(paper, ac) };
  };
  const songs = [...Object.entries(anime.tints), ...Object.entries(kpop.tints)]
    .map(([id, pair]) => ({ id, ...coloursOf(pair) }));
  const failing = (ok: (c: SongColours) => boolean) => songs.filter((s) => !ok(s)).map((s) => s.id);

  // The mixes below copy nx.css. If one changes there, change it here and in groundOf.
  it('checks the mixes nx.css really uses', () => {
    for (const rule of [
      '--ground: color-mix(in oklab, color-mix(in oklab, var(--ti) 68%, #fff) 88%, var(--ac));',
      '--panel2: color-mix(in oklab, var(--ti) 18%, #fff);',
      '--ground: color-mix(in oklab, var(--ac) 30%, var(--night, #130d24));',
      '--panel: color-mix(in oklab, #fff 11%, var(--ground));',
      '--panel2: color-mix(in oklab, #fff 18%, var(--ground));',
      '--ink: #24193f; --ink2: #4d4367;', '--ink: #f5f1ff; --ink2: #c8c0dc;',
    ]) expect(css).toContain(rule);
  });

  it('are as strong on the page as a group\'s', () => {
    expect(failing((c) => chroma(groundOf(c)) >= MIN_CHROMA)).toEqual([]);
    const middle = songs.map((c) => chroma(groundOf(c))).sort((a, b) => a - b)[songs.length >> 1];
    const groups = Object.values(GROUP_HEX).map((hex) => chroma(groundOf(groupColours(hex)))).sort((a, b) => a - b);
    expect(middle).toBeGreaterThanOrEqual(groups[groups.length >> 1]);
  });

  it('keep their colour in dark mode', () => {
    expect(failing((c) => chroma(toLab(nightGround(c))) >= 0.03)).toEqual([]);
  });

  it('leave text and buttons readable in light mode', () => {
    expect(failing((c) => {
      const ground = fromLab(groundOf(c), true)!;
      return contrast('#ffffff', c.ac) >= 4.5 && contrast('#24193f', ground) >= 4.5 && contrast('#4d4367', ground) >= 4.5
        && contrast('#4d4367', mix(c.ti, '#ffffff', 0.18)) >= 4.5
        && contrast('#24193f', mix(c.ti, c.ac, 0.88)) >= 4.5;
    })).toEqual([]);
  });

  it('leave text and buttons readable in dark mode', () => {
    expect(failing((c) => {
      const ground = nightGround(c);
      const panel = mix('#ffffff', ground, 0.11);
      const raised = mix('#ffffff', ground, 0.18);
      if (contrast('#c8c0dc', raised) < 4.5) return false;
      return [ground, panel].every((under) => ['#f5f1ff', '#c8c0dc', mix(c.ti, c.ac, 0.75)]
        .every((text) => contrast(text, under) >= 4.5));
    })).toEqual([]);
  });

  it('are the song\'s own: a hand-made theme never comes out plain', () => {
    const plain = songs.filter((s) => s.ac === '#7a5cc0');
    expect(plain.map((s) => s.id)).toEqual([]);
  });
});
