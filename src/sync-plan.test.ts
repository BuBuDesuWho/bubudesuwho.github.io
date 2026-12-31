import { describe, expect, it } from 'vitest';
import { isProgress, type Save } from './save-merge';
import { bringTogether, pack, print, prints, samePrints, split, unpack, type Prints } from './sync-plan';

const play = (date: string, id: string) => [date, id, [[[1], [1]]], id];
const hist = (...ids: string[]) => JSON.stringify(ids.map((id, i) => play(`2026-12-${10 + i}`, id)));
const ids = (save: Save): string[] => (JSON.parse(save.hist) as [string, string][]).map((x) => x[1]);

describe('bringing a device and the account together', () => {
  it('adds up two histories the first time', () => {
    const out = bringTogether({ hist: hist('a', 'b') }, { hist: hist('c') }, {});
    expect(ids(out).sort()).toEqual(['a', 'b', 'c']);
  });
  it('takes what only the other device changed, and keeps what only this one did', () => {
    const was = { 'fav-songs': '["a"]', 'learn-known': '["x"]' };
    const out = bringTogether({ ...was, 'fav-songs': '["a","b"]' }, { ...was, 'learn-known': '["x","y"]' }, prints(was));
    expect(out).toEqual({ 'fav-songs': '["a","b"]', 'learn-known': '["x","y"]' });
  });
  it('keeps a favourite off once it is taken off, from either side', () => {
    const was = { 'fav-songs': '["a","b"]' };
    const off = { 'fav-songs': '["a"]' };
    expect(bringTogether(off, was, prints(was))).toEqual(off);
    expect(bringTogether(was, off, prints(was))).toEqual(off);
  });
  it('lets a key go when either side dropped it, unless the other changed it', () => {
    const was = { 'fav-songs': '["a"]' };
    expect(bringTogether({}, was, prints(was))).toEqual({});
    expect(bringTogether(was, {}, prints(was))).toEqual({});
    expect(bringTogether({}, { 'fav-songs': '["a","b"]' }, prints(was))).toEqual({ 'fav-songs': '["a","b"]' });
  });
  it("moves a song's picks and their checks together", () => {
    const was = { 's-selections': '{"0":[1]}', 's-checked': '{}' };
    const checked = { 's-selections': '{"0":[1]}', 's-checked': '{"0":true}' };
    expect(bringTogether(was, checked, prints(was))).toEqual(checked);
    expect(bringTogether({}, checked, prints(checked))).toEqual({});
  });
  it('ends the same on every device, whoever syncs and when', () => {
    let seed = 7;
    const rnd = (n: number): number => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let round = 0; round < 60; round++) {
      let account: Save = {};
      const devices = [0, 1, 2].map(() => ({ save: {} as Save, base: {} as Prints }));
      const sync = (d: typeof devices[number]): void => {
        d.save = bringTogether(d.save, account, d.base);
        account = { ...d.save };
        d.base = prints(account);
      };
      const played: string[] = [];
      for (let step = 0; step < 25; step++) {
        const d = devices[rnd(3)];
        if (rnd(3)) {
          const id = `${round}-${step}`;
          played.push(id);
          d.save.hist = JSON.stringify([...JSON.parse(d.save.hist ?? '[]'), play(`2026-12-${10 + (step >> 1)}`, id)]);
          d.save[`bubudle-daily-muse-2026-12-${10 + rnd(9)}`] = JSON.stringify({ guesses: [step], correct: !!rnd(2) });
        } else sync(d);
      }
      [...devices, ...devices].forEach(sync);
      expect(devices[1].save).toEqual(devices[0].save);
      expect(devices[2].save).toEqual(devices[0].save);
      expect(ids({ hist: '[]', ...account }).sort()).toEqual(played.sort());
    }
  });
});

describe('what travels', () => {
  it('is progress and the favorite singer, and no setting', () => {
    for (const key of ['hist', 'extra:hist', 'learn-album', 'feat-marks', 'learn-cards', 'favorite-member', 'a-song-checked', 'bubudle-daily-muse-2026-12-30', 'songguess-place-2026-12-30']) expect(isProgress(key), key).toBe(true);
    for (const key of ['theme', 'volume', 'ui', 'bubudle-mode', 'account', 'account-synced', 'whosings-settings']) expect(isProgress(key), key).toBe(false);
  });
  it('sets aside what this version of the site does not know', () => {
    expect(split({ hist: '[]', 'made-next-year': '1' })).toEqual({ known: { hist: '[]' }, rest: { 'made-next-year': '1' } });
  });
  it('comes back as it was packed, in any language and past one chunk', async () => {
    const save = { hist: hist(...Array.from({ length: 3000 }, (_, i) => `夢${Math.sin(i)}`)), 'fav-songs': '["光"]' };
    expect(await unpack(await pack(save))).toEqual(save);
  });
  it('tells saves apart', () => {
    expect(print('a')).not.toBe(print('b'));
    expect(samePrints(prints({ a: '1' }), prints({ a: '1' }))).toBe(true);
    expect(samePrints(prints({ a: '1' }), prints({ b: '1' }))).toBe(false);
  });
});
