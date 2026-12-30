// The Learn page's rules, apart from its drawing (src/learn/).

/** [as written, reading or '', dictionary form or '' for marks and English, form] */
export type Token = [string, string, string, string];
export interface LearnLine { ro: string; at: [number, number]; en: string; w: Token[] }
/** When a piece of a line is sung, by whom, its romaji, and how many of the line's tokens it covers.
 *  Without a count, the Japanese doesn't split where the singers change. */
export type Piece = [from: number, to: number, singers: number[], romaji: string, tokens?: number];
/** One line as the song reaches it, repeats included. `l` is its place in `lines`; a line with no Japanese to learn has none. */
export interface Sung { p: Piece[]; l?: number; t?: string }
export interface LearnSong { id: string; group: string; lines: LearnLine[]; sung: Sung[] }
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

// ─── Playing through ────────────────────────────────────────────────
export const spanOf = (s: Sung): [number, number] => [Math.min(...s.p.map((p) => p[0])), Math.max(...s.p.map((p) => p[1]))];

/** The line the song is on: the last one to have started. -1 before the first. */
export function lineAt(sung: Sung[], time: number): number {
  let at = -1;
  sung.forEach((s, i) => { if (spanOf(s)[0] <= time) at = i; });
  return at;
}

/** Where the arrow keys go: the next line, or back to the start of this one if it's well under way. */
export function lineBeside(sung: Sung[], at: number, step: 1 | -1, time: number): number {
  const restart = step < 0 && at >= 0 && time - spanOf(sung[at])[0] > 1.5;
  return Math.max(0, Math.min(sung.length - 1, restart ? at : at + step));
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

/** Put something back in a queue, `gap` places on, so it returns after a few others. */
export function later<T>(rest: T[], item: T, gap = 3): T[] {
  return [...rest.slice(0, gap), item, ...rest.slice(gap)];
}

/** A missed word's card: back to the start, due tomorrow. */
export function missed(card: Card | undefined, song: string, line: number, today: string): Card {
  return { ...(card ?? { song, line }), box: 0, due: dayAfter(today, 1) };
}

/** The first day after `today` with a card due, or null. */
export function nextDue(cards: Cards, today: string): string | null {
  const days = Object.values(cards).map((c) => c.due).filter((d) => d > today).sort();
  return days[0] ?? null;
}

/** The words each song teaches: everything but grammar. */
export function wordsBySong(words: Record<string, Word>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [w, { k, in: songs }] of Object.entries(words)) {
    if (k === 'p') continue;
    for (const id of songs) {
      if (!out.has(id)) out.set(id, []);
      out.get(id)!.push(w);
    }
  }
  return out;
}

// ─── Fill the gap ───────────────────────────────────────────────────
export type Choice = [text: string, reading: string, word: string];
export interface Gap { line: number; token: number; choices: Choice[]; again?: boolean }
export interface Round { song: string; queue: Gap[]; marks: boolean[]; missed: string[]; combo: number; of: number }

export function shuffled<T>(list: T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const isWord = (t: Token, words: Record<string, Word>): boolean => !!t[2] && words[t[2]]?.k !== 'p';

/** How easily one word passes for another in the same gap. Being the only one in its form would give the answer away. */
function likeness(a: Token, b: Token): number {
  return (a[3] === b[3] ? 3 : a[3] && b[3] ? 2 : 0) + (a[2] === b[2] ? 1 : 0)
    + (KANJI.test(a[0]) === KANJI.test(b[0]) ? 1 : 0) + (Math.abs(a[0].length - b[0].length) < 2 ? 1 : 0);
}

/** Up to `count` lines with a word missing, no word asked twice. Everyday words come first, then missed
 *  and new ones, with enough chance in it that rounds differ. `only` asks just those words. */
export function makeGaps(
  song: LearnSong, words: Record<string, Word>, count: number,
  { cards = {}, known = new Set<string>(), only, random = Math.random }: { cards?: Cards; known?: Set<string>; only?: string[]; random?: () => number } = {},
): Gap[] {
  const pool = new Map<string, Token>();
  const open: { line: number; token: number; want: number }[] = [];
  song.lines.forEach((l, line) => {
    // A line that is only the word gives nothing to work it out from.
    const askable = l.w.filter((t) => t[2]).length > 1;
    l.w.forEach((t, token) => {
      if (!isWord(t, words)) return;
      pool.set(t[0], t);
      if (!askable || (only && !only.includes(t[2]))) return;
      const want = (words[t[2]].k === 'e' ? 2 : 0) + (cards[t[2]]?.box === 0 ? 1.5 : 0) + (known.has(t[2]) ? 0 : 1) + random() * 2.5;
      open.push({ line, token, want });
    });
  });
  const asked = new Set<string>();
  const lines = new Set<number>();
  const out: Gap[] = [];
  for (const { line, token } of open.sort((a, b) => b.want - a.want)) {
    if (out.length === count) break;
    const tokens = song.lines[line].w;
    const right = tokens[token];
    if (asked.has(right[2]) || (lines.has(line) && !only)) continue;
    const here = new Set(tokens.filter((_, i) => i !== token).flatMap((t) => [t[0], t[2]]));
    const wrong = [...pool.values()].filter((t) => t[0] !== right[0] && !here.has(t[0]) && !here.has(t[2]))
      .map((t) => ({ t, like: likeness(right, t) + random() * 1.5 })).sort((a, b) => b.like - a.like).slice(0, 3);
    if (wrong.length < 3) continue;
    asked.add(right[2]);
    lines.add(line);
    out.push({ line, token, choices: shuffled([right, ...wrong.map((w) => w.t)], random).map(([t, r, w]) => [t, r, w]) });
  }
  return shuffled(out, random);
}

/** A round left halfway, unless it no longer fits the song's lines. */
export function parseRound(raw: string | null, song: LearnSong): Round | null {
  try {
    const r = JSON.parse(raw ?? 'null') as Round | null;
    if (r?.song !== song.id || !r.queue.length || !Array.isArray(r.marks) || !Array.isArray(r.missed)) return null;
    return r.queue.every((g) => g.choices.some((c) => c[0] === song.lines[g.line]?.w[g.token]?.[0])) ? r : null;
  } catch { return null; }
}

/** Who sings a line, or one word of it, the first time it comes round. */
export function singersOf(song: LearnSong, line: number, token?: number): number[] {
  const row = song.sung.find((s) => s.l === line);
  if (!row) return [];
  if (token !== undefined && row.p.every((p) => p[4] !== undefined)) {
    let end = 0;
    for (const p of row.p) if (token < (end += p[4]!)) return p[2];
  }
  return [...new Set(row.p.flatMap((p) => p[2]))];
}
