/** The number row, left to right: one key per singer, by their number in the group. */
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', '['];

export const keyOfSinger = (id: number): string | null => KEYS[id - 1] ?? null;

/** The singer a key stands for, or null when it isn't one of theirs. */
export function singerOfKey(key: string): number | null {
  const at = KEYS.indexOf(key);
  return at < 0 ? null : at + 1;
}
