import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';

// Some romaji was read off screenshots, and image reading mixes up letters that
// look alike: "0" for "o", "Ltsu" for "Itsu", "zettal" for "zettai".
const MISREAD = /(?<![\w.,])0(?= [a-z])|\b[a-z]+ 0$|\bL(?=ts|k[aeiou]|r[aeiou])|\bzettal\b|\b[JK](?=[SK][a-z])|(?:sh|ts|r)i{1,2}l\b/;

describe('romaji', () => {
  it('knows a misread from a word', () => {
    for (const bad of ['Kiseki 0 shinjite', 'De egaita mirai 0', 'Ltsuka', 'Lku', 'Lrotoridori', 'JSou', 'tamashiil']) expect(bad).toMatch(MISREAD);
    for (const good of ['Love Live!', '1.2.3!', 'Lights', 'Iku', 'Girl', 'KiRa-KiRa']) expect(good).not.toMatch(MISREAD);
  });

  it('has no misread letters in any song on the site', () => {
    const read = (path: string) => JSON.parse(readFileSync(new URL(`../songs/${path}`, import.meta.url), 'utf8'));
    const found: string[] = [];
    const look = (file: string, x: unknown): void => {
      if (Array.isArray(x)) x.forEach((y) => look(file, y));
      else if (x && typeof x === 'object') {
        for (const [key, v] of Object.entries(x)) {
          if (key === 'lyric' && typeof v === 'string' && MISREAD.test(v)) found.push(`${file}: ${v}`);
          else look(file, v);
        }
      }
    };
    for (const e of read('index.anime.json') as { file: string; hidden?: boolean }[]) if (!e.hidden) look(e.file, read(e.file).lines);
    expect(found).toEqual([]);
  });
});
