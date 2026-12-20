/** How big the play screen's parts are, as the player left them. */
export interface Sizes {
  /** Cover column, px. */
  side: number;
  /** Lyric sheet's share of the room beside the cover; 0 is put away. */
  song: number;
  /** Singer buttons, against their normal size. */
  pad: number;
  /** Lyric text, against its normal size. */
  text: number;
}
export const NORMAL: Readonly<Sizes> = { side: 280, song: 0.36, pad: 1, text: 1 };

const RANGE: Record<keyof Sizes, [min: number, max: number]> = {
  side: [210, 420], song: [0.2, 0.6], pad: [0.8, 1.8], text: [0.8, 1.5],
};
/** Squeezed narrower than this, the sheet is put away altogether. */
const AWAY = 0.12;

export function fitSize(part: keyof Sizes, value: number): number {
  if (!Number.isFinite(value)) return NORMAL[part];
  if (part === 'song' && value < AWAY) return 0;
  const [min, max] = RANGE[part];
  const v = Math.min(max, Math.max(min, value));
  return part === 'side' ? Math.round(v) : Math.round(v * 1000) / 1000;
}

export function parseSizes(raw: string | null): Sizes {
  let saved: Partial<Record<keyof Sizes, unknown>> = {};
  try { saved = (JSON.parse(raw ?? '{}') ?? {}) as typeof saved; } catch { /* normal sizes */ }
  const read = (part: keyof Sizes) => (typeof saved[part] === 'number' ? fitSize(part, saved[part]) : NORMAL[part]);
  return { side: read('side'), song: read('song'), pad: read('pad'), text: read('text') };
}

export const isNormal = (s: Sizes): boolean => (Object.keys(NORMAL) as (keyof Sizes)[]).every((k) => s[k] === NORMAL[k]);

/** One press of a smaller/larger button, on tenths. */
export const stepSize = (part: 'pad' | 'text', value: number, dir: 1 | -1): number =>
  fitSize(part, Math.round(value * 10 + dir) / 10);
