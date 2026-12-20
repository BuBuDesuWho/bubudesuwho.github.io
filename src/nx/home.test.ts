import { describe, expect, it } from 'vitest';
import type { MenuSong } from '../types';
import type { SongProgress } from '../menu-discovery';
import { shelfSongs } from './home';

const song = (id: string, group = 'a', hasLyrics = true): MenuSong => ({ id, name: id, group, hasLyrics });
const prog = (best: number): SongProgress => ({ plays: 1, best, mastered: best === 100 });

describe('shelfSongs', () => {
  const songs = [...'123456'].map((n) => song(`a${n}`)).concat([...'123'].map((n) => song(`b${n}`, 'b')), song('old', 'a', false));

  const ids = (list: MenuSong[]) => list.map((s) => s.id);

  it('leads with a few unfinished songs, latest first, and leaves mastered ones off', () => {
    const progress = new Map([['a1', prog(40)], ['a2', prog(100)], ['b1', prog(10)]]);
    const { carryOn, fresh } = shelfSongs(songs, progress, ['b1', 'a2', 'a1'], 'd', ['a5']);
    expect(ids(carryOn)).toEqual(['b1', 'a1']);
    expect(fresh).toHaveLength(2);
    expect(ids(fresh)).not.toContain('a2');
  });

  it('keeps room for something new however many songs are unfinished', () => {
    const recent = ['a1', 'a2', 'a3', 'a4', 'a5'];
    const { carryOn, fresh } = shelfSongs(songs, new Map(recent.map((id) => [id, prog(20)])), recent, 'd');
    expect(ids(carryOn)).toEqual(['a1', 'a2', 'a3']);
    expect(fresh).toHaveLength(1);
  });

  it('gives a new player the starters that exist, topped up with a mix of groups', () => {
    const { carryOn, fresh } = shelfSongs(songs, new Map(), [], 'd', ['b2', 'gone', 'a3']);
    expect(carryOn).toEqual([]);
    expect(ids(fresh).slice(0, 2)).toEqual(['b2', 'a3']);
    expect(new Set(ids(fresh)).size).toBe(4);
  });

  it('mixes groups, only songs with lyrics, stable for the day', () => {
    const pick = (day: string) => shelfSongs(songs, new Map(), [], day, []).fresh;
    expect(new Set(pick('d').slice(0, 2).map((s) => s.group)).size).toBe(2);
    expect(pick('d')).toEqual(pick('d'));
    expect(ids(shelfSongs(songs.slice(-1), new Map(), [], 'd', []).fresh)).toEqual([]);
  });
});
