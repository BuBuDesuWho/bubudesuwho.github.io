import { describe, expect, it } from 'vitest';
import type { MenuSong } from '../types';
import { pickNextSong } from './results';

const s = (id: string, group = 'aqours', over: Partial<MenuSong> = {}): MenuSong => ({ id, name: id, group, ...over });
const songs = [s('a'), s('m', 'muse'), s('b'), s('h', 'aqours', { hidden: true }), s('c'), s('d', 'aqours-miku', { menu: 'aqours' })];
const from = (status: Record<string, string>) => (id: string) => status[id] ?? 'mastered';

describe('pickNextSong', () => {
  it('prefers an unplayed song from the same menu group, skipping hidden ones', () => {
    expect(pickNextSong(songs, 'a', from({ b: 'progress', m: 'unplayed', h: 'unplayed', d: 'unplayed' }))?.id).toBe('d');
  });
  it('falls back to one in progress, then to the one after, wrapping', () => {
    expect(pickNextSong(songs, 'b', from({ a: 'progress' }))?.id).toBe('a');
    expect(pickNextSong(songs, 'd', from({}))?.id).toBe('a');
  });
  it('is null for an unknown song or a group of one', () => {
    expect(pickNextSong(songs, 'zzz', from({}))).toBeNull();
    expect(pickNextSong(songs, 'm', from({}))).toBeNull();
  });
});
