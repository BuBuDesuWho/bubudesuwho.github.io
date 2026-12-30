// The Learn page's rules, apart from its drawing (src/learn.ts).

/** [as written, reading or '', dictionary form or '' for marks and English, form] */
export type Token = [string, string, string, string];
export interface LearnLine { ro: string; at: [number, number]; en: string; w: Token[] }
export interface LearnSong { id: string; lines: LearnLine[] }
/** r reading, m meaning, k everyday / song word / grammar, a recording, n note, in the songs that use it. */
export interface Word { r: string; m: string; k: 'e' | 's' | 'p'; a?: string; n?: string; in: string[] }

const KANJI = /[一-鿿々]/;

/** Furigana for one token: the reading goes over the kanji only, not over kana the word already spells out. */
export function ruby(text: string, reading: string): [string, string][] {
  if (!reading || !KANJI.test(text)) return [[text, '']];
  let head = 0;
  while (head < text.length && !KANJI.test(text[head]) && text[head] === reading[head]) head++;
  let tail = 0;
  while (tail < text.length - head && !KANJI.test(text[text.length - 1 - tail])
    && text[text.length - 1 - tail] === reading[reading.length - 1 - tail]) tail++;
  const out: [string, string][] = [];
  if (head) out.push([text.slice(0, head), '']);
  out.push([text.slice(head, text.length - tail), reading.slice(head, reading.length - tail)]);
  if (tail) out.push([text.slice(text.length - tail), '']);
  return out;
}

// ─── Cards ──────────────────────────────────────────────────────────
export interface Card { box: number; due: string; song: string; line: number }
export type Cards = Record<string, Card>;

/** Days until a card returns, by how many times in a row it was known. */
export const STEPS = [0, 1, 3, 7, 14, 30, 60];

export function dayAfter(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function answer(card: Card, knew: boolean, today: string): Card {
  const box = knew ? Math.min(card.box + 1, STEPS.length - 1) : 0;
  return { ...card, box, due: dayAfter(today, STEPS[box]) };
}

export function dueCards(cards: Cards, today: string): string[] {
  return Object.keys(cards).filter((w) => cards[w].due <= today).sort((a, b) => cards[a].due.localeCompare(cards[b].due));
}

/** Saved cards, dropping anything unreadable. */
export function parseCards(raw: string | null): Cards {
  try {
    const all = JSON.parse(raw ?? '{}') as Cards;
    return Object.fromEntries(Object.entries(all).filter(([, c]) =>
      Number.isInteger(c?.box) && /^\d{4}-\d\d-\d\d$/.test(c.due) && typeof c.song === 'string' && Number.isInteger(c.line)));
  } catch { return {}; }
}

// ─── Fill the gap ───────────────────────────────────────────────────
export interface Gap { line: number; token: number; choices: string[] }

function shuffled<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const isWord = (t: Token, words: Record<string, Word>): boolean => !!t[2] && words[t[2]]?.k !== 'p';

/** One missing word a line, from up to `count` lines, no word asked twice. The wrong choices are other words of the same song. */
export function makeGaps(song: LearnSong, words: Record<string, Word>, count: number, random = Math.random): Gap[] {
  const pool = new Map<string, string>();
  song.lines.forEach((l) => l.w.forEach((t) => { if (isWord(t, words)) pool.set(t[0], t[2]); }));
  const asked = new Set<string>();
  const out: Gap[] = [];
  for (const line of shuffled(song.lines.map((_, i) => i), random)) {
    if (out.length === count) break;
    const tokens = song.lines[line].w;
    const open = tokens.map((_, i) => i).filter((i) => isWord(tokens[i], words) && !asked.has(tokens[i][2]));
    // A line that is only the word gives nothing to work it out from.
    if (!open.length || tokens.filter((t) => t[2]).length < 2) continue;
    const token = open[Math.floor(random() * open.length)];
    const [text, , base] = tokens[token];
    const here = new Set(tokens.map((t) => t[2]));
    const wrong = shuffled([...pool].filter(([, b]) => b !== base && !here.has(b)).map(([t]) => t), random).slice(0, 3);
    if (wrong.length < 3) continue;
    asked.add(base);
    out.push({ line, token, choices: shuffled([text, ...wrong], random) });
  }
  return out;
}
