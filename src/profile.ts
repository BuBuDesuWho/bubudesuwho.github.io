// The profile backup on the stats page: everything worth taking to another
// browser, in one file. What two saves make together is save-merge.ts's rule.

import { parseAlbum, ALBUM_KEY } from './album-save';
import { MARKS_KEY } from './feat-marks';
import { mergeSaves, type Save } from './save-merge';
import { hasLocalStorage, isHistTuple, parseTryTuples, setStorage, TRIES_KEY, writeHistTuples, writeTryTuples, type HistTuple } from './storage';

// Keys NOT listed (mastery-cache, buddy-pos/side/size/anim, bubudle-current-*,
// bubudle-flags, sessionStorage) are intentionally excluded because they're
// either derived, device-specific, or ephemeral.
const PROFILE_STATIC_KEYS = new Set<string>([
  // Player progress
  'hist',
  TRIES_KEY,
  'whosings-results',
  'favorite-member',
  'bubudle-streak', 'bubudle-open',
  'play-cleared', MARKS_KEY, ALBUM_KEY,
  // Game preferences (play.html)
  'autoscroll', 'arrows-seek', 'themed', 'hints', 'inline', 'diff', 'calls', 'callSFX', 'jpLyrics', 'both-scripts', 'lyrics',
  'playbackRate',
  // App-wide preferences
  'theme', 'palette', 'volume', 'ui', 'nx-menu', 'nx-sidebar',
  // Menu state
  'group', 'sort', 'groupBy', 'groupBySubunit', 'menu-filter', 'fav-songs', 'select-layout', 'select-preview', 'nx-sizes',
  // Learn page
  'learn-cards', 'learn-view', 'learn-known', 'learn-best', 'learn-dome', 'learn-dome-sung',
  // Bubudle settings
  'bubudle-mode', 'bubudle-diff', 'bubudle-sdiff', 'bubudle-daily-scope', 'bubudle-infinite-all',
  'bubudle-count-progress',
  'whosings-settings',
  // Utadle settings
  'songguess-kind', 'songguess-run-filter', 'songguess-howto-seen',
  // The extra page's own (see extra.ts)
  'extra:hist', 'extra:group', 'extra:menu-filter', 'extra:fav-songs',
]);

function shouldExportKey(key: string): boolean {
  if (PROFILE_STATIC_KEYS.has(key)) return true;
  if (key.endsWith('-selections')) return true;          // <songId>-selections
  if (key.endsWith('-checked')) return true;             // <songId>-checked
  if (key.startsWith('bubudle-daily-')) return true;     // bubudle-daily-<scope>-<date>
  if (key.startsWith('bubudle-subunits-')) return true;  // bubudle-subunits-<group>
  return /^songguess-(intro-|place-|best-)/.test(key);   // songguess-<kind>-<date>, songguess-best-<run>
}

/** What this browser has saved, as far as a backup goes. */
function currentSave(): Save {
  const data: Save = {};
  if (!hasLocalStorage()) return data;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !shouldExportKey(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) data[key] = value;
  }
  return data;
}

export interface ProfileExport {
  kind: 'bubudesuwho-profile';
  version: 1;
  exportedAt: string;
  mode: 'anime' | 'kpop';
  keyCount: number;
  data: Record<string, string>;
}

export function exportProfileDoc(mode: 'anime' | 'kpop'): ProfileExport {
  const data = currentSave();
  return {
    kind: 'bubudesuwho-profile',
    version: 1,
    exportedAt: new Date().toISOString(),
    mode,
    keyCount: Object.keys(data).length,
    data,
  };
}

/** Which device and when, on its own clock, so backups from two devices can be told apart in one folder. */
export function backupName(mode: 'anime' | 'kpop', agent: string, touchPoints: number, at: Date): string {
  // An iPad says it's a Mac, but no Mac has a touch screen.
  const device = /Android/.test(agent) ? 'android' : /iPhone|iPod/.test(agent) ? 'iphone' : /iPad/.test(agent) || (/Mac/.test(agent) && touchPoints > 1) ? 'ipad'
    : /Mac/.test(agent) ? 'mac' : /Windows/.test(agent) ? 'windows' : /CrOS/.test(agent) ? 'chromebook' : /Linux/.test(agent) ? 'linux' : 'device';
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  return `${mode === 'kpop' ? 'whoranghae' : 'bubudesuwho'}-${device}-${day}-${two(at.getHours())}${two(at.getMinutes())}.json`;
}

export interface ProfileImportResult {
  histAdded: number;
  histSkipped: number;
  /** Plays whose first tries were new to this device. */
  triesAdded: number;
  picturesAdded: number;
  /** Everything else that changed: settings, dailies, a song's picks. */
  prefsReplaced: number;
  ignored: number;
}

const plays = (raw: string | undefined): HistTuple[] => {
  try { const all: unknown = JSON.parse(raw ?? '[]'); return Array.isArray(all) ? all.filter(isHistTuple) : []; } catch { return []; }
};

// Restore a profile backup: progress is added to what's here, and a setting is
// taken only where this browser has none of its own. Throws, before writing
// anything, on a file that doesn't fit so the UI can surface a useful error.
export function importProfileDoc(doc: unknown): ProfileImportResult {
  if (!doc || typeof doc !== 'object') throw new Error('File is not a JSON object.');
  const obj = doc as { kind?: unknown; data?: unknown };
  if (obj.kind !== 'bubudesuwho-profile') throw new Error('Not a BubuDesuWho profile file.');
  if (!obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) {
    throw new Error('Missing "data" object.');
  }
  const all = Object.entries(obj.data as Record<string, unknown>);
  const incoming = Object.fromEntries(all.filter((e): e is [string, string] => typeof e[1] === 'string' && shouldExportKey(e[0])));
  const here = currentSave();
  const merged = mergeSaves(here, incoming);

  const histNow = plays(merged.hist);
  const triesNow = parseTryTuples(merged[TRIES_KEY] ?? null);
  const histAdded = histNow.length - plays(here.hist).length;
  const triesAdded = triesNow.length - parseTryTuples(here[TRIES_KEY] ?? null).length;
  const pictures = (save: Save): number => parseAlbum(save[ALBUM_KEY]).won.length;
  const result: ProfileImportResult = {
    histAdded, histSkipped: plays(incoming.hist).length - histAdded, triesAdded, picturesAdded: pictures(merged) - pictures(here),
    prefsReplaced: 0, ignored: all.length - Object.keys(incoming).length,
  };

  // Smallest first: the play history is what fills a browser up, and it trims itself to fit.
  let full = false;
  for (const [key, value] of Object.entries(merged)) {
    if (value === here[key] || key === 'hist' || key === TRIES_KEY) continue;
    if (!setStorage(key, value)) full = true;
    else if (key !== ALBUM_KEY) result.prefsReplaced++;
  }
  if (triesAdded && !writeTryTuples(triesNow)) throw new Error('Not enough storage space to save the imported answer times.');
  if (histAdded && !writeHistTuples(histNow)) throw new Error('Not enough storage space to save the imported plays.');
  if (full) throw new Error('Not enough storage space to save everything in the file.');
  return result;
}
