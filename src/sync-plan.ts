// What syncing does to a save, with no network or storage in it. A device
// remembers a fingerprint of each key as it last was on the account (`Base`), so
// a change can be told from an old copy: something taken away on one device
// stays away instead of coming back from the other.

import { isProgress, mergeSaves, type Save } from './save-merge';

export type Prints = Record<string, string>;

/** 53 bits of a string (cyrb53), written short. Tells changes apart; it is no secret. */
export function print(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export const prints = (save: Save): Prints => Object.fromEntries(Object.entries(save).map(([k, v]) => [k, print(v)]));

export function samePrints(a: Prints, b: Prints): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/** A song's picks and which were checked change hands together. */
const unitOf = (key: string): string => key.replace(/-(selections|checked)$/, '-picks');

/** This device's save and the account's, brought together. Whatever only one of them changed since `base` is taken
 *  as it is, gone included; what both changed is merged. */
export function bringTogether(mine: Save, account: Save, base: Prints): Save {
  const units = new Map<string, Set<string>>();
  for (const key of [...Object.keys(mine), ...Object.keys(account), ...Object.keys(base)]) {
    const unit = unitOf(key);
    if (!units.has(unit)) units.set(unit, new Set());
    units.get(unit)!.add(key);
  }
  const out: Save = {};
  for (const keys of units.values()) {
    const part = (save: Save): Save => Object.fromEntries([...keys].filter((k) => k in save).map((k) => [k, save[k]]));
    const changed = (save: Save): boolean => [...keys].some((k) => (k in save ? print(save[k]) : undefined) !== base[k]);
    Object.assign(out, !changed(mine) ? part(account) : !changed(account) ? part(mine) : mergeSaves(part(mine), part(account)));
  }
  return out;
}

/** The account's save split into what this version of the site syncs, and what a newer one put there and must get back. */
export function split(save: Save): { known: Save; rest: Save } {
  const known: Save = {};
  const rest: Save = {};
  for (const [k, v] of Object.entries(save)) (isProgress(k) ? known : rest)[k] = v;
  return { known, rest };
}

async function through(bytes: BlobPart, stream: GenericTransformStream): Promise<ArrayBuffer> {
  return new Response(new Blob([bytes]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer();
}

export async function pack(save: Save): Promise<string> {
  const bytes = new Uint8Array(await through(JSON.stringify(save), new CompressionStream('gzip')));
  let raw = '';
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}

export async function unpack(text: string): Promise<Save> {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const all: unknown = JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'))));
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('Bad save');
  return Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => typeof e[1] === 'string'));
}
