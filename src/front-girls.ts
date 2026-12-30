/** Who stands for a group in a small picture, the middle one first: the favorite, then whoever the newest
 *  pictures were won of, then the group's usual faces. */
export function frontGirls(pictures: Record<string, string[]>, won: string[], usual: number[], favorite?: number, room = 3): number[] {
  const whose = (pic: string): number => Number(Object.keys(pictures).find((id) => pictures[id].includes(pic)));
  const order = [favorite, ...won.map(whose).reverse(), ...usual];
  return [...new Set(order)].filter((id): id is number => !!id && !!pictures[id]).slice(0, room);
}

/** Pictures with a raised arm or a tall hat, whose face sits too low for a crop from the top. */
const LOW = new Set(['10010016', '10050018', '10090013', '20010005', '20010007', '20020016n', '20070013', '20090011n', '20090016',
  '30010005', '30030005', '30030007', '30030010', '30070009', '30070011', '30070015', '30120010', '40010007', '40010008', '40020005', '40090011']);

/** The class that lifts such a picture's face into a head-and-shoulders crop. */
export const faceClass = (pic: string): string => (LOW.has(pic) ? 'low-face' : '');
