import { describe, expect, it } from 'vitest';
import { keyOfSinger, singerOfKey } from './singer-keys';

describe('singer keys', () => {
  it('gives every singer of a group of 13 a key of their own', () => {
    const keys = Array.from({ length: 13 }, (_, i) => keyOfSinger(i + 1));
    expect(new Set(keys).size).toBe(13);
    expect(keys.map((k) => singerOfKey(k!))).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
  });

  it('leaves other keys and singers past the row alone', () => {
    expect(singerOfKey('c')).toBeNull();
    expect(singerOfKey('')).toBeNull();
    expect(keyOfSinger(14)).toBeNull();
  });
});
