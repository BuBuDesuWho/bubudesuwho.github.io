// Who hosts which page in the cast menu, in what the player picked for her in the
// album. The pictures here are ones every player starts with, so the menu never
// shows an outfit still to be won. They're listed here because outfits.json is too much to load on every page.

export interface Host { id: number; pic: string; colour: string }

export const SLOTS = ['songs', 'bubudle', 'utadle', 'versus', 'album'] as const;
export type Slot = (typeof SLOTS)[number];

type Person = [pic: string, colour: string];
/** By member id. Riko's and Eli's stage pictures are cut off at an arm, so they're in uniform. */
export const PEOPLE: Record<string, Record<number, Person>> = {
  aqours: {
    1: ['20010001', '#F0A20B'], 2: ['20050001', '#49B9F9'], 3: ['20020001n', '#E9A9E8'], 4: ['20070001', '#E6D617'], 5: ['20090001', '#FB75E4'],
    6: ['20060001', '#898989'], 7: ['20040001', '#F23B4C'], 8: ['20030001', '#13E8AE'], 9: ['20080001', '#AE58EB'],
  },
  nijigasaki: {
    1: ['30010003', '#ED7D95'], 2: ['30020003', '#E7D600'], 3: ['30030003', '#01B7ED'], 4: ['30040003', '#485EC6'], 5: ['30050003', '#FF5800'], 6: ['30060003', '#A664A0'],
    7: ['30070003', '#D81C2F'], 8: ['30080003', '#84C36E'], 9: ['30090003', '#9CA5B9'], 10: ['30100003', '#37B484'], 11: ['30110003', '#A9A898'], 12: ['30120003', '#F8C8C4'],
  },
  muse: {
    1: ['10010004', '#F28541'], 2: ['10020001n', '#00B2DC'], 3: ['10030004', '#8A9294'], 4: ['10040004', '#0D72BA'], 5: ['10050004', '#F6C62A'],
    6: ['10060004', '#CC1C36'], 7: ['10070004', '#935BAF'], 8: ['10080004', '#45AE4D'], 9: ['10090004', '#DD418A'],
  },
  liella: {
    1: ['40010001', '#FF7F27'], 2: ['40020001', '#A0FFF9'], 3: ['40030001', '#FF6E90'], 4: ['40040001', '#74F466'], 5: ['40050001', '#0000A0'], 6: ['40060001', '#FFF442'],
    7: ['40070001', '#FF3535'], 8: ['40080001', '#B2FFDD'], 9: ['40090001', '#FF51C4'], 10: ['40100001n', '#E49DFD'], 11: ['40110001n', '#76DDE9'],
  },
};

/** Songs and Versus have two. Picked so that no two neighbours share a colour. */
const HOSTS: Record<string, Record<Slot, number[]>> = {
  aqours: { songs: [1, 4], bubudle: [2], utadle: [9], versus: [7, 8], album: [5] },
  nijigasaki: { songs: [1, 9], bubudle: [3], utadle: [2], versus: [7, 5], album: [8] },
  muse: { songs: [1, 3], bubudle: [4], utadle: [5], versus: [6, 9], album: [8] },
  liella: { songs: [1, 2], bubudle: [3], utadle: [4], versus: [5, 7], album: [9] },
};

/** The group's hosts, with the player's favorite in front on Songs. `wear`: a picture by `group/member`. Null for a group with no pictures. */
export function castFor(group: string, favorite: { group: string; id: number } | null, wear: Record<string, string> = {}): Record<Slot, Host[]> | null {
  const people = PEOPLE[group];
  if (!people) return null;
  const lead = HOSTS[group].songs[0];
  const star = favorite?.group === group && favorite.id in people ? favorite.id : lead;
  // Whoever leads otherwise takes the favorite's place, so nobody is there twice.
  const swap = (id: number) => (id === lead ? star : id === star ? lead : id);
  return Object.fromEntries(SLOTS.map((slot) => [slot, HOSTS[group][slot].map(swap).map((id): Host => {
    const [pic, colour] = people[id];
    return { id, pic: wear[`${group}/${id}`] ?? pic, colour };
  })])) as Record<Slot, Host[]>;
}

const INK = '#24193f';
const NIGHT = '#130d24';
const AA = 4.5;

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, share: number): string =>
  `#${rgb(a).map((v, i) => Math.round(v * share + rgb(b)[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export interface Paint { back: string; text: string }

/** A colour to fill a block with and the text that reads on it, the fill darkened a little where neither does. */
export function paint(colour: string, dark = false): Paint {
  let back = dark ? mix(colour, NIGHT, 0.82) : colour;
  for (;;) {
    const text = contrast(back, '#ffffff') >= contrast(back, INK) ? '#ffffff' : INK;
    if (contrast(back, text) >= AA) return { back, text };
    back = mix(back, '#000000', 0.97);
  }
}
