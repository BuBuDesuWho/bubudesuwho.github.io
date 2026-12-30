import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answer, dayAfter, dueCards, makeGaps, parseCards, ruby, type Card, type LearnSong, type Word } from './learn-logic';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../learn-data/${f}`, import.meta.url), 'utf8')) as T;
const songs = readdirSync(new URL('../learn-data/', import.meta.url))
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

describe('fill the gap', () => {
  it('asks ten different words, each with its answer among four different choices', () => {
    for (const song of songs) {
      const gaps = makeGaps(song, words, 10);
      expect(gaps).toHaveLength(10);
      expect(new Set(gaps.map((g) => song.lines[g.line].w[g.token][2])).size).toBe(10);
      for (const g of gaps) {
        expect(new Set(g.choices).size).toBe(4);
        expect(g.choices).toContain(song.lines[g.line].w[g.token][0]);
      }
    }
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
    const silent = Object.entries(words).filter(([, w]) => w.k !== 'p' && !existsSync(new URL(`../learn-data/audio/${w.a}.mp3`, import.meta.url)));
    expect(silent.map(([w]) => w)).toEqual([]);
  });
});
