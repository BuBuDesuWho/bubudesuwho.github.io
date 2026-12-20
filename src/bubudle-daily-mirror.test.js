// The X post is rendered from twitter/bubudle_daily.mjs, which re-implements the
// site's daily pick in plain Node, and the render aborts when the live page
// shows a different line. This runs both against the real catalog and manifest
// for every anime scope, across the spotlight cutover and two months past it,
// so a change to one side that the other doesn't copy fails here, not on a
// Sunday's render.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { registerGroup, clearGroups, isExcludedFrom } from './groups';
import { eligibleCandidates, poolCandidates } from './candidate-pool';
import { loadDailyManifest, pickDailyLine } from './bubudle-archive';
import { lineKey } from './bubudle-rotation';
import { SPOTLIGHT_START, shiftDate } from './bubudle-daily';
import { buildPool, shipSong } from '../scripts/ship-songs.js';

const SONGS = fileURLToPath(new URL('../songs', import.meta.url));
const read = (path) => readFileSync(`${SONGS}/${path}`, 'utf8');
const FILTERS = { clipDiff: 'all', songDiff: 'all', subunitInclude: [], subunitExclude: [] };
const TRAITS = { songOf: (c) => c.song.id, isSpot: (c) => c.song.spot?.includes(c.ordinal) ?? false };
const FIRST = shiftDate(SPOTLIGHT_START, -10);
const LAST = shiftDate(SPOTLIGHT_START, 60);

let mirror;
beforeAll(async () => {
  const manifest = read('daily-manifest.json');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(manifest, { status: 200 })));
  await loadDailyManifest();
  process.env.BUBUDLE_SONGS_DIR = SONGS;
  mirror = await import('../twitter/bubudle_daily.mjs');
  clearGroups();
  for (const slug of JSON.parse(read('groups.anime.json')).groups) registerGroup(JSON.parse(read(`${slug}/group.json`)));
});
afterAll(() => {
  vi.unstubAllGlobals();
  clearGroups();
  delete process.env.BUBUDLE_SONGS_DIR;
});

describe('twitter/bubudle_daily.mjs draws the same daily as the site', () => {
  const index = JSON.parse(read('index.anime.json'));
  const shipped = new Map(index.map((e) => [e.file, JSON.parse(shipSong(read(e.file)).body)]));
  const pool = JSON.parse(JSON.stringify(buildPool(index, (e) => shipped.get(e.file))));
  const keys = new WeakMap();
  const keyOf = (c) => {
    let k = keys.get(c);
    if (k === undefined) keys.set(c, k = lineKey(c.song.id, c.range));
    return k;
  };

  for (const raw of ['mode:anime', 'group:aqours', 'group:muse', 'group:liella', 'group:nijigasaki']) {
    it(`${raw}, ${FIRST} to ${LAST}`, () => {
      const scope = mirror.parseScope(raw);
      const include = (s) => {
        const menu = s.menu ?? s.group;
        return !isExcludedFrom(menu, 'bubudle') && (scope.kind === 'mode' || menu === scope.group);
      };
      const site = eligibleCandidates(poolCandidates(pool, include), FILTERS);
      const mirrorPool = mirror.buildPool(scope.kind === 'group' ? scope.group : null);
      let spotDays = 0;
      for (let date = FIRST; date <= LAST; date = shiftDate(date, 1)) {
        const s = pickDailyLine(site, keyOf, scope, date, false, TRAITS);
        const m = mirror.computeDaily(date, scope, mirrorPool);
        expect(`${m.songId}|${m.range[0]}|${m.range[1]}`, `${raw} ${date}`).toBe(keyOf(s));
        if (m.spotlight && TRAITS.isSpot(s)) spotDays++;
      }
      // The rule is live in this window, not silently off on one side.
      expect(spotDays).toBeGreaterThan(10);
    }, 120_000);
  }
});
