import { dayAfter } from './logic';

// Road to Tokyo Dome: one song a day up to LoveLive! Fes Encore, Day 2. The first 29 were sung at the Nagoya
// shows in November 2026 (setlists: https://pylonport.bandainamcomusiclive.co.jp/report/955); the rest are
// songs the Encore's cast can sing, for the days spent travelling.

export const START = '2027-01-01';
export const SHOW = '2027-02-14';

/** Which of the two Nagoya shows had it; 0 for neither. */
type Nagoya = 0 | 1 | 2 | 'both';
export interface DomeDay { id: string; nagoya: Nagoya; date: string }

const SONGS: [id: string, nagoya: Nagoya][] = [
  ['snow-halation', 'both'],
  ['open-the-g-te', 'both'],
  ['colorful-dreams-colorful-smiles', 'both'],
  ['smile-smile-ship-start', 'both'],
  ['mirai-yohou-hallelujah', 'both'],
  ['borarara', 'both'],
  ['tokimeki-runners', 2],
  ['kimikoko', 'both'],
  ['watashi-no-symphony', 'both'],
  ['ryouran-victory-road', 2],
  ['todohoshi', 2],
  ['mirai-harmony', 2],
  ['miraboku', 2],
  ['suki-for-you-dream-for-you', 2],
  ['landing', 2],
  ['just-believe', 1],
  ['start', 1],
  ['wake-up-challenger', 1],
  ['aozora', 1],
  ['wachu-gonna-do', 1],
  ['hop-step-waai', 1],
  ['nonfiction', 2],
  ['no-brand-girls', 'both'],
  ['kira-kira-sensation', 2],
  ['sore-wa-bokutachi-no-kiseki', 2],
  ['aspire', 2],
  ['yume-no-tobira', 1],
  ['bokuima', 1],
  ['sds', 'both'],
  ['live-with-a-smile', 0],
  ['yume-ga-koko-kara-hajimaru-yo', 0],
  ['neo-sky-neo-map', 0],
  ['4-seasons', 0],
  ['start-true-dreams', 0],
  ['waterblue', 0],
  ['monster-girls', 0],
  ['mirai-wa-kaze-no-you-ni', 0],
  ['swinging', 0],
  ['hapitore', 0],
  ['nijiiro-passions', 0],
  ['dancing-heart-la-pa-pa-pa', 0],
  ['not-sad', 0],
  ['day1', 0],
  ['thank-you-friends', 0],
];

export const DAYS: DomeDay[] = SONGS.map(([id, nagoya], i) => ({ id, nagoya, date: dayAfter(START, i) }));

/** Who is on stage on Day 2, by member id. */
export const CAST: Record<string, number[]> = {
  muse: [1, 3, 5, 6],
  aqours: [1, 2, 3, 4, 6],
  nijigasaki: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  liella: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const days = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86400000;
export const daysUntil = (today: string): number => days(SHOW) - days(today);

/** The day's song: the first before the road starts, the last once it's over. */
export const songOn = (today: string): DomeDay => DAYS[Math.max(0, Math.min(DAYS.length - 1, days(today) - days(START)))];

export const nagoyaText = (n: Nagoya): string => (n === 0 ? '' : n === 'both' ? 'sung both days in Nagoya' : `sung on day ${n} in Nagoya`);

// ─── The roof ───────────────────────────────────────────────────────
/** Panels in each ring of the dome, from the top down. One for every song. */
const RINGS = [6, 9, 13, 16];

/** Each panel's outline on a roof 400 wide and 150 tall, in the songs' order: bottom ring first. */
export function roof(): string[] {
  const at = (r: number, turn: number): string =>
    `${(200 - Math.cos(turn) * r * 200).toFixed(1)},${(150 - Math.sin(turn) * r * 150).toFixed(1)}`;
  const out: string[] = [];
  for (let ring = RINGS.length - 1; ring >= 0; ring--) {
    const [inner, outer] = [0.22 + ring * 0.195, 0.22 + (ring + 1) * 0.195];
    for (let i = 0; i < RINGS[ring]; i++) {
      const edge = (r: number, from: number, to: number): string[] =>
        [0, 1, 2, 3].map((k) => at(r, (Math.PI * (from + ((to - from) * k) / 3)) / RINGS[ring]));
      out.push([...edge(outer, i, i + 1), ...edge(inner, i + 1, i)].join(' '));
    }
  }
  return out;
}
