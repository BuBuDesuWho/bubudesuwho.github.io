import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  answer, dayAfter, dueCards, later, lineAt, lineBeside, makeGaps, missed, nextDue, parseCards, parseRound, ruby, singersOf,
  type Card, type LearnSong, type Sung, type Word,
} from './logic';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../learn-data/${f}`, import.meta.url), 'utf8')) as T;
const songs = readdirSync(new URL('../../learn-data/', import.meta.url))
  .filter((f) => f.endsWith('.json') && !['words.json', 'kanji.json', 'songs.json'].includes(f)).map((f) => read<LearnSong>(f));
const words = read<Record<string, Word>>('words.json');

describe('ruby', () => {
  it('puts the reading over the kanji only', () => {
    expect(ruby('見つけた', 'みつけた')).toEqual([['見', 'み'], ['つけた', '']]);
    expect(ruby('お願い', 'おねがい')).toEqual([['お', ''], ['願', 'ねが'], ['い', '']]);
    expect(ruby('夢', 'ゆめ')).toEqual([['夢', 'ゆめ']]);
  });
  it('keeps kana between kanji inside one reading', () => {
    expect(ruby('通り雨', 'とおりあめ')).toEqual([['通り雨', 'とおりあめ']]);
  });
  it('adds nothing to kana', () => {
    expect(ruby('ステージ', 'すてーじ')).toEqual([['ステージ', '']]);
  });
});

describe('cards', () => {
  const card: Card = { box: 0, due: '2026-12-30', song: 'a', line: 0 };
  it('waits longer each time a word is known, and starts over when it is not', () => {
    const once = answer(card, true, '2026-12-30');
    expect(once).toMatchObject({ box: 1, due: '2026-12-31' });
    expect(answer(once, true, '2026-12-31')).toMatchObject({ box: 2, due: '2027-01-03' });
    expect(answer({ ...card, box: 5 }, false, '2027-01-03')).toMatchObject({ box: 0, due: '2027-01-03' });
    expect(answer({ ...card, box: 6 }, true, '2027-01-03').box).toBe(6);
  });
  it('crosses months and clock changes', () => {
    expect(dayAfter('2027-02-28', 1)).toBe('2027-03-01');
    expect(dayAfter('2027-03-13', 1)).toBe('2027-03-14');
  });
  it('lists what is due, oldest first', () => {
    expect(dueCards({ b: { ...card, due: '2026-12-30' }, a: { ...card, due: '2026-12-29' }, c: { ...card, due: '2027-01-01' } }, '2026-12-30')).toEqual(['a', 'b']);
  });
  it('drops unreadable saves', () => {
    expect(parseCards('nope')).toEqual({});
    expect(parseCards(JSON.stringify({ a: card, b: { box: 'x' }, c: null }))).toEqual({ a: card });
  });
});

describe('coming back', () => {
  it('returns a missed one after three others, or last when fewer are left', () => {
    expect(later([1, 2, 3, 4, 5], 9)).toEqual([1, 2, 3, 9, 4, 5]);
    expect(later([1], 9)).toEqual([1, 9]);
    expect(later([], 9)).toEqual([9]);
  });
  it('makes a missed word due tomorrow and keeps where its card came from', () => {
    expect(missed(undefined, 'b', 4, '2026-12-30')).toEqual({ song: 'b', line: 4, box: 0, due: '2026-12-31' });
    expect(missed({ box: 3, due: '2027-02-01', song: 'a', line: 1 }, 'b', 4, '2026-12-30')).toEqual({ song: 'a', line: 1, box: 0, due: '2026-12-31' });
  });
  it('finds the next day with cards', () => {
    const card = { box: 1, song: 'a', line: 0 };
    expect(nextDue({ a: { ...card, due: '2027-01-03' }, b: { ...card, due: '2026-12-31' }, c: { ...card, due: '2026-12-30' } }, '2026-12-30')).toBe('2026-12-31');
    expect(nextDue({}, '2026-12-30')).toBeNull();
  });
});

describe('fill the gap', () => {
  it('asks ten different words, each with its answer among four different choices', () => {
    for (const song of songs) {
      const gaps = makeGaps(song, words, 10);
      expect(gaps).toHaveLength(10);
      expect(new Set(gaps.map((g) => song.lines[g.line].w[g.token][2])).size).toBe(10);
      for (const g of gaps) {
        const texts = g.choices.map((c) => c[0]);
        expect(new Set(texts).size).toBe(4);
        expect(texts).toContain(song.lines[g.line].w[g.token][0]);
      }
    }
  });
  it('rarely leaves the answer as the only word in a changed form', () => {
    let changed = 0;
    let alone = 0;
    for (const song of songs) {
      const forms = new Map(song.lines.flatMap((l) => l.w).map((t) => [t[0], t[3]]));
      for (let i = 0; i < 10; i++) {
        for (const g of makeGaps(song, words, 10)) {
          const right = song.lines[g.line].w[g.token];
          if (!right[3]) continue;
          changed++;
          if (!g.choices.some((c) => c[0] !== right[0] && forms.get(c[0]))) alone++;
        }
      }
    }
    expect(alone / changed).toBeLessThan(0.05);
  });
  it('leans on everyday words, and on words not yet known', () => {
    const song = songs[0];
    const all = [...new Set(song.lines.flatMap((l) => l.w).map((t) => t[2]).filter((w) => w && words[w].k !== 'p'))];
    const share = (known: Set<string>, test: (w: string) => boolean) => {
      const got = Array.from({ length: 60 }, () => makeGaps(song, words, 10, { known })).flat().map((g) => song.lines[g.line].w[g.token][2]);
      return got.filter(test).length / got.length;
    };
    expect(share(new Set(), (w) => words[w].k === 'e')).toBeGreaterThan(all.filter((w) => words[w].k === 'e').length / all.length);
    const known = new Set(all.filter((_, i) => i % 2));
    expect(share(known, (w) => !known.has(w))).toBeGreaterThan(0.55);
  });
  it('can ask only the missed words', () => {
    const [a, b] = makeGaps(songs[0], words, 10).map((g) => songs[0].lines[g.line].w[g.token][2]);
    expect(new Set(makeGaps(songs[0], words, 10, { only: [a, b] }).map((g) => songs[0].lines[g.line].w[g.token][2]))).toEqual(new Set([a, b]));
  });
  it('picks up a round left halfway, but not one from another song or an older build', () => {
    const song = songs[0];
    const round = { song: song.id, queue: makeGaps(song, words, 3), marks: [true], missed: [], combo: 1, of: 10 };
    expect(parseRound(JSON.stringify(round), song)).toEqual(round);
    expect(parseRound(JSON.stringify({ ...round, song: 'x' }), song)).toBeNull();
    expect(parseRound(JSON.stringify({ ...round, queue: [{ ...round.queue[0], line: 999 }] }), song)).toBeNull();
    expect(parseRound('nope', song)).toBeNull();
  });
  it('knows who sings a word when singers share its line', () => {
    const song = { id: 'x', group: 'g', lines: [], sung: [{ p: [[0, 1, [1], 'a', 2], [1, 2, [2, 3], 'b', 1]], l: 0 }] } as LearnSong;
    expect([singersOf(song, 0, 1), singersOf(song, 0, 2), singersOf(song, 0), singersOf(song, 5)]).toEqual([[1], [2, 3], [1, 2, 3], []]);
  });
});

describe('the built data', () => {
  it('has a translation, a time and a note for every word of every line', () => {
    expect(songs.length).toBeGreaterThan(0);
    for (const l of songs.flatMap((s) => s.lines)) {
      expect(l.en).not.toBe('');
      expect(l.at[1]).toBeGreaterThan(l.at[0]);
      for (const t of l.w) if (t[2]) expect(words[t[2]], t[2]).toBeTruthy();
    }
  });
  it('has a recording for every word but grammar', () => {
    const silent = Object.entries(words).filter(([, w]) => w.k !== 'p' && !existsSync(new URL(`../../learn-data/audio/${w.a}.mp3`, import.meta.url)));
    expect(silent.map(([w]) => w)).toEqual([]);
  });
});

describe('playing through', () => {
  const sung: Sung[] = [{ p: [[10, 12, [1], 'a']] }, { p: [[13, 15, [2], 'b'], [12.5, 14, [3], 'c']] }, { p: [[20, 22, [1], 'd']] }];
  it('stays on a line until the next one starts', () => {
    expect([5, 10, 12.2, 12.6, 19, 30].map((t) => lineAt(sung, t))).toEqual([-1, 0, 0, 1, 1, 2]);
  });
  it('steps back to the start of a line that is under way, then to the one before', () => {
    expect(lineBeside(sung, 1, -1, 15)).toBe(1);
    expect(lineBeside(sung, 1, -1, 13)).toBe(0);
    expect(lineBeside(sung, 2, 1, 21)).toBe(2);
    expect(lineBeside(sung, -1, 1, 0)).toBe(0);
  });
  it('built songs: pieces cover their line exactly, and every line is sung', () => {
    for (const song of songs) {
      expect(new Set(song.sung.map((s) => s.l).filter((l) => l !== undefined)).size).toBe(song.lines.length);
      for (const s of song.sung) {
        if (s.l === undefined || s.p.some((p) => p[4] === undefined)) continue;
        expect(s.p.reduce((n, p) => n + p[4]!, 0)).toBe(song.lines[s.l].w.length);
      }
    }
  });
});
