// The achievements. Each one wins a whole outfit, and the pictures in no outfit
// come from getting enough of a girl's lines right. A line is right however many
// goes it took, unless its answer was shown first. `how` is all a player is
// told: what to do, and nothing about what isn't needed.

import { gradePlay, isLineRight, type PlayResolver } from './hist';
import type { HistRecord } from './storage';

/** One play of a song in Play, on an ISO day ('' when it can't be told). */
export interface Play { song: string; group: string; date: string; slots: HistRecord['slots']; shown?: number[] }

export interface Evidence {
  /** Oldest first. */
  plays: Play[];
  /** Songs ever cleared, including ones whose play the history has dropped. */
  cleared: Set<string>;
  songs: Map<string, { group: string; subunit?: string }>;
  /** Each group's own Bubudle dailies played on their day, oldest first: solved or not. */
  dailies: Record<string, boolean[]>;
  /** Groups with a song named in Utadle. */
  named: Set<string>;
  /** The longest Endless run on each group's songs. */
  endless: Record<string, number>;
  /** feat-marks.ts, with guest groups folded into the one they join. */
  marks: Set<string>;
  /** How many different lines of each girl's were right, by `group/member`. */
  lines: Record<string, number>;
}

export interface Feat { group: string; outfit: string; how: string; link: string; label: string; done: (e: Evidence) => boolean }

type Test = Feat['done'];
type Slot = HistRecord['slots'][number];

const same = (a: number[], b: number[]): boolean => a.length === b.length && b.every((x) => a.includes(x));

/** Whether every line of a play that `want` picks out is right, with at least `least` of them there. */
function allRight({ slots, shown = [] }: Play, want: (ans: number[]) => boolean, least = 1): boolean {
  const at = slots.flatMap(([, ans]: Slot, i) => (want(ans) ? [i] : []));
  return at.length >= least && at.every((i) => isLineRight(...slots[i]) && !shown.includes(i));
}

const whole = (p: Play, least = 2): boolean => allRight(p, () => true, least);
const solos = (p: Play, id: number, least = 1): boolean => allRight(p, (ans) => same(ans, [id]), least);
const inSong = (song: string, test: (p: Play) => boolean): Test => (e) => e.plays.some((p) => p.song === song && test(p));
const inGroup = (group: string, test: (p: Play) => boolean): Test => (e) => e.plays.some((p) => p.group === group && test(p));
const clear = (song: string): Test => (e) => e.cleared.has(song);
const mark = (name: string): Test => (e) => e.marks.has(name);

/** A right solo for each of these girls, whatever else she got wrong. */
const oneEach = (ids: number[]) => ({ slots, shown = [] }: Play): boolean =>
  ids.every((id) => slots.some((s, i) => same(s[1], [id]) && isLineRight(...s) && !shown.includes(i)));

/** Month and day, both ends included. */
const between = (p: Play, from: string, to: string): boolean => p.date.slice(5) >= from && p.date.slice(5) <= to;
const onMonday = (p: Play): boolean => p.date !== '' && new Date(`${p.date}T12:00:00`).getDay() === 1;

const threeInARow = (group: string): Test => (e) => (e.dailies[group] ?? []).some((_, i, all) => i > 1 && all[i] && all[i - 1] && all[i - 2]);

/** Cleared after a play that got less than half of it. */
const turnedAround = (group: string): Test => (e) => {
  const poor = new Set<string>();
  return e.plays.some((p) => {
    if (p.group !== group) return false;
    if (poor.has(p.song) && whole(p)) return true;
    if (p.slots.filter((s) => isLineRight(...s)).length * 2 < p.slots.length) poor.add(p.song);
    return false;
  });
};

/** Songs with every line right in one play, at any level, and none of them shown. `kept` are ones saved before the history dropped its oldest plays. */
export function clearedSongs<S extends { id: string; hidden?: boolean; name: string }>(hist: HistRecord[], resolve: PlayResolver<S>, kept: string[] = []): Set<string> {
  const out = new Set(kept);
  for (const rec of hist) {
    const { total, correct } = gradePlay(rec.slots);
    // Bubudle's single lines weren't always marked as such, and no song has just one line.
    if (rec.line !== undefined || rec.shown || total < 2 || correct < total) continue;
    const song = resolve(rec);
    if (song && !song.hidden) out.add(song.id);
  }
  return out;
}

// ─── The list ───────────────────────────────────────────────────────
type Row = [outfit: string, how: string, where: string, done: Test];

const song = (id: string): string => `play.html#${id}`;
const PLAY = 'play.html';
const UTADLE = 'utadle.html';
const VERSUS = 'versus.html';
const daily = (group: string): string => `bubudle.html?daily=${group}`;

const LABELS: [start: string, label: string][] = [
  ['play.html#', 'Open the song'], [PLAY, 'Open Play'], ['bubudle.html', 'Open Bubudle'], [UTADLE, 'Open Utadle'], [VERSUS, 'Open Versus'],
];

const ROWS: Record<string, Row[]> = {
  muse: [
    ['snow', 'Get every line right in Snow halation on Insane.', song('snow-halation'), inSong('snow-halation', (p) => whole(p, 12))],
    ['rush', 'Get every line right in Wonderful Rush.', song('wonrush'), clear('wonrush')],
    ['mogyu', 'Get every line right in Mogyutto "love" de Sekkin Chuu!', song('mogyu'), clear('mogyu')],
    ['someday', 'Get every line right in a μ’s song you once got less than half of.', PLAY, turnedAround('muse')],
    ['yume', 'Get every Eli and Umi line right in Yume no Tobira.', song('yume-no-tobira'), inSong('yume-no-tobira', (p) => [2, 4].every((id) => allRight(p, (ans) => ans.includes(id))))],
    ['music', 'Get every Maki solo right in Music S.T.A.R.T!!', song('music-start'), inSong('music-start', (p) => solos(p, 6))],
    ['halloween', 'Get every line right in Dancing stars on me!', song('dancing-stars-on-me'), clear('dancing-stars-on-me')],
    ['plaid', 'Name a μ’s song in Utadle.', UTADLE, (e) => e.named.has('muse')],
    ['pajamas', 'Get every line right in a μ’s song after 10 pm.', PLAY, mark('late:muse')],
    ['practice', 'Get every line right on all the levels of one μ’s song in a day.', PLAY, mark('levels:muse')],
    ['animals', 'Solve three of μ’s Bubudle dailies in a row.', daily('muse'), threeInARow('muse')],
  ],
  aqours: [
    ['aozora', 'Get every Mari and Yoshiko solo right in Aozora Jumping Heart.', song('aozora'), inSong('aozora', (p) => solos(p, 9) && solos(p, 6))],
    ['aquarium', 'Get every You solo right in Koi ni Naritai AQUARIUM.', song('koiaqua'), inSong('koiaqua', (p) => solos(p, 2))],
    ['train', 'Get every Kanan solo right in HAPPY PARTY TRAIN.', song('hapitore'), inSong('hapitore', (p) => solos(p, 8))],
    ['waterblue', 'Get every line right in WATER BLUE NEW WORLD.', song('waterblue'), clear('waterblue')],
    ['festival', 'Get every line right in Sunshine Pikkapika Ondo.', song('ondo'), clear('ondo')],
    ['tailcoats', 'Get every line right in Dazzling White Town.', song('dazzling-white-town'), clear('dazzling-white-town')],
    ['parade', 'Name an Aqours song in Utadle.', UTADLE, (e) => e.named.has('aqours')],
    ['sailor', 'Get every Dia and Ruby solo right in a song where they have two or more each.', PLAY, inGroup('aqours', (p) => solos(p, 7, 2) && solos(p, 5, 2))],
    ['omoi', 'Get every duet right in Omoi yo Hitotsu ni Nare on Hard.', song('omoi'), inSong('omoi', (p) => allRight(p, (ans) => ans.length === 2))],
    ['winter', 'Tell You from Riko all the way through Misty Frosty Love.', song('misty-frosty-love'), clear('misty-frosty-love')],
    ['practice', 'Get every line right on all the levels of one Aqours song in a day.', PLAY, mark('levels:aqours')],
    ['cheer', 'Beat the CPU at Versus with Aqours songs after going into the last round behind.', VERSUS, mark('comeback:aqours')],
    ['neon', 'Solve three of Aqours’ Bubudle dailies in a row.', daily('aqours'), threeInARow('aqours')],
    ['spiders', 'Get every line right in an AZALEA song.', PLAY, (e) => [...e.cleared].some((id) => e.songs.get(id)?.subunit === 'azalea')],
    ['newyear', 'January 1 to 7: get every Dia solo right in a song where she has two or more.', PLAY, inGroup('aqours', (p) => between(p, '01-01', '01-07') && solos(p, 7, 2))],
  ],
  nijigasaki: [
    ['piano', 'Get a solo by each of the twelve girls right in Colorful Dreams! Colorful Smiles!', song('colorful-dreams-colorful-smiles'),
      inSong('colorful-dreams-colorful-smiles', oneEach([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))],
    ['blazers', 'Name a Nijigasaki song in Utadle.', UTADLE, (e) => e.named.has('nijigasaki')],
    ['suits', 'Beat the CPU at Versus with Nijigasaki songs.', VERSUS, mark('versus:nijigasaki')],
    ['chocolate', 'February 14 to 21: get every Lanzhu solo right in a song where she has two or more.', PLAY, inGroup('nijigasaki', (p) => between(p, '02-14', '02-21') && solos(p, 12, 2))],
    ['black', 'Name five Nijigasaki songs in a row in Utadle’s Endless.', `${UTADLE}?mode=endless`, (e) => e.marks.has('five:nijigasaki') || (e.endless.nijigasaki ?? 0) >= 5],
    ['kimono', 'Get every line right in New Year’s March!', song('new-years-march'), clear('new-years-march')],
    ['yukata', 'Tell Karin from Ai all the way through Saika -saika-.', song('saika--saika-'), clear('saika--saika-')],
    ['spring', 'Get every duet right in 4 SEASONS.', song('4-seasons'), inSong('4-seasons', (p) => allRight(p, (ans) => ans.length === 2))],
    ['summer', 'Get every line right in Waku Waku! Monday Morning on a Monday.', song('waku-waku-monday-morning'), inSong('waku-waku-monday-morning', (p) => onMonday(p) && whole(p))],
    ['practice', 'Solve three of Nijigasaki’s Bubudle dailies in a row.', daily('nijigasaki'), threeInARow('nijigasaki')],
    ['solo', 'Get every solo right in TOKIMEKI Runners.', song('tokimeki-runners'), inSong('tokimeki-runners', (p) => allRight(p, (ans) => ans.length === 1))],
    ['maids', 'Get a solo by each of Karin, Ai, Setsuna and Mia right in one song.', PLAY, inGroup('nijigasaki', oneEach([4, 5, 7, 11]))],
  ],
  liella: [
    ['cafe', 'Get every line right in Thank you Good morning before 9 am.', song('thank-you-good-morning'), mark('early:thank-you-good-morning')],
    ['mirai', 'Get every duet right in Mirai no Oto ga Kikoeru.', song('mirai-no-oto-ga-kikoeru'), inSong('mirai-no-oto-ga-kikoeru', (p) => allRight(p, (ans) => ans.length === 2))],
    ['chance', 'Get every line right in POP TALKING.', song('pop-talking'), clear('pop-talking')],
    ['jackets', 'Name a Liella! song in Utadle.', UTADLE, (e) => e.named.has('liella')],
    ['diner', 'Get every line right in a Liella! song with 40 lines or more.', PLAY, inGroup('liella', (p) => whole(p, 40))],
    ['robots', 'Beat the CPU at Versus with Liella! songs.', VERSUS, mark('versus:liella')],
    ['leopard', 'Get every Keke and Sumire duet right in Tokonatsu☆Sunshine.', song('tokonatsu-sunshine'), inSong('tokonatsu-sunshine', (p) => allRight(p, (ans) => same(ans, [2, 4])))],
    ['ribbons', 'Get every solo right in START!! True dreams.', song('start-true-dreams'), inSong('start-true-dreams', (p) => allRight(p, (ans) => ans.length === 1))],
    ['summer', 'Get every solo right in Summer Escape!!', song('summer-escape'), inSong('summer-escape', (p) => allRight(p, (ans) => ans.length === 1))],
    ['hoodies', 'Solve three of Liella!’s Bubudle dailies in a row.', daily('liella'), threeInARow('liella')],
  ],
};

export const FEATS: Feat[] = Object.entries(ROWS).flatMap(([group, rows]) => rows.map(([outfit, how, link, done]) =>
  ({ group, outfit, how, link, label: LABELS.find(([start]) => link.startsWith(start))![1], done })));

// ─── Pictures in no outfit ──────────────────────────────────────────
const STEPS = [10, 30, 75, 150];

/** Girls with few lines to get right need fewer: a share of STEPS. */
const FEWER: Record<string, Record<number, number>> = {
  nijigasaki: { 1: .6, 2: .6, 3: .6, 6: .6, 7: .5, 8: .6, 9: .6, 10: .2, 11: .2, 12: .2 },
  liella: { 6: .6, 7: .6, 8: .5, 9: .5, 10: .3, 11: .25 },
};

/** How many of her lines win the `at`th of her `of` pictures: four steps, with the pictures spread over them. */
export function linesFor(group: string, id: number, at: number, of: number): number {
  const need = STEPS[Math.floor((at * STEPS.length) / of)] * (FEWER[group]?.[id] ?? 1);
  return Math.max(5, Math.round(need));
}
