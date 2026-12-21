import { normalize, rankSongs, SearchFields } from './menu-discovery';
import type { GuessSong } from './songguess-daily';

// Utadle's guess box. Plain words search titles (rankSongs); on top of that:
//   a group or subunit name ("aqours", "qu4rtz", "guilty kiss") keeps only its songs,
//   a year ("2021") keeps that year's releases,
//   /pattern/ is a case-insensitive regex over the English and Japanese titles and the album.
// Anything left after those is ranked as usual; with nothing left, the matches list A–Z.

/** A name that narrows to a group or subunit. Phrases are already normalized. */
export interface GroupWord {
  phrase: string;
  /** The group or subunit slug the song's group, top group or subunit must equal. */
  slug: string;
}

export interface ParsedQuery {
  regex: RegExp | null;
  slugs: string[];
  years: string[];
  /** What's left for the title search. */
  rest: string;
}

/** Up to this many when the query narrows (a group, a year, a regex); a plain search shows the best 8. */
export const NARROWED_LIMIT = 60;
const PLAIN_LIMIT = 8;

export function parseQuery(query: string, words: GroupWord[]): ParsedQuery {
  let regex: RegExp | null = null;
  let text = query;
  const m = /\/(.+?)\/([a-z]*)/.exec(text);
  if (m) {
    try {
      regex = new RegExp(m[1], m[2].replace(/[^imsu]/g, '').replace(/^(?!.*i)/, 'i'));
      text = text.replace(m[0], ' ');
    } catch { /* not a valid pattern: search it as words */ }
  }

  let norm = ` ${normalize(text)} `;
  const slugs: string[] = [];
  // Longest names first, so "saint aqours snow" isn't read as "aqours".
  for (const w of [...words].sort((a, b) => b.phrase.length - a.phrase.length)) {
    const at = norm.indexOf(` ${w.phrase} `);
    if (at < 0) continue;
    if (!slugs.includes(w.slug)) slugs.push(w.slug);
    norm = `${norm.slice(0, at)} ${norm.slice(at + w.phrase.length + 1)}`;
  }

  const years: string[] = [];
  norm = norm.replace(/(?<= )(19[89]\d|20\d\d)(?= )/g, (y) => { years.push(y); return ''; });
  return { regex, slugs, years, rest: norm.replace(/\s+/g, ' ').trim() };
}

export interface SearchContext {
  words: GroupWord[];
  topGroup: (slug: string) => string;
  fieldCache?: Map<string, SearchFields>;
}

export function searchGuesses(songs: GuessSong[], query: string, ctx: SearchContext): GuessSong[] {
  const q = parseQuery(query, ctx.words);
  const narrowed = !!q.regex || q.slugs.length > 0 || q.years.length > 0;
  if (!narrowed) return rankSongs(songs, query, undefined, ctx.fieldCache).map((r) => r.song as GuessSong).slice(0, PLAIN_LIMIT);

  // Two names ("qu4rtz diverdiva") mean either.
  const inGroup = (s: GuessSong) => q.slugs.length === 0
    || q.slugs.some((g) => s.group === g || ctx.topGroup(s.group) === g || s.subunit === g);
  const inYear = (s: GuessSong) => q.years.length === 0 || q.years.some((y) => s.released?.startsWith(y));
  const fits = (s: GuessSong) => !q.regex || [s.name, s.name_jp, s.album].some((t) => !!t && q.regex!.test(t));
  const pool = songs.filter((s) => inGroup(s) && inYear(s) && fits(s));

  const out = q.rest
    ? rankSongs(pool, q.rest, undefined, ctx.fieldCache).map((r) => r.song as GuessSong)
    : [...pool].sort((a, b) => a.name.localeCompare(b.name));
  return out.slice(0, NARROWED_LIMIT);
}

/** Names for each group and its subunits, plus the short forms people type. */
export function groupWords(groups: { slug: string; name: string; nameNative?: string; menuSections?: { id: string; label: string }[] }[]): GroupWord[] {
  const extra: Record<string, string[]> = { muse: ['muse', 'mus', 'myuzu'], nijigasaki: ['niji', 'nijigaku'], 'saint-aqours-snow': ['saint snow'] };
  const out: GroupWord[] = [];
  const add = (phrase: string, slug: string) => {
    const p = normalize(phrase);
    // "a zu na" is typed as "azuna" too.
    for (const form of [p, p.replace(/ /g, '')]) if (form && !out.some((w) => w.phrase === form)) out.push({ phrase: form, slug });
  };
  for (const g of groups) {
    for (const p of [g.slug.replace(/-/g, ' '), g.name, g.nameNative ?? '', ...(extra[g.slug] ?? [])]) add(p, g.slug);
    // Class years are shared names across groups, so they'd need the group too; left out.
    for (const s of g.menuSections ?? []) if (!/years$/.test(s.id)) { add(s.label, s.id); add(s.id.replace(/-/g, ' '), s.id); }
  }
  return out;
}
