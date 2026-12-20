// Anonymous game events, sent to POST /e on the audio Worker (workers/audio-proxy/src/events.js).
// Sending is fire and forget: it never waits, throws or logs, and does nothing
// off the live sites, so dev, tests, smoke runs and automated browsers
// (navigator.webdriver, which includes twitter/gen_assets.mjs) add no counts.

const SEND_HOSTS = new Set([
  'bubudesuwho.vercel.app', 'whoranghae.vercel.app', 'bubudesuwho.github.io', 'whoranghae.github.io',
]);

type EventName =
  | 'daily_start' | 'daily_finish' | 'share' | 'live_start' | 'song_guess_start' | 'song_guess_finish';

interface EventBody {
  event: EventName;
  site: 'anime' | 'kpop';
  scope: string;
  device: 'phone' | 'desktop';
  ref: string;
  won?: boolean;
  guesses?: number;
}

// The K-pop worker has no /e route yet, so that build stays quiet.
function endpoint(): string | null {
  const base = import.meta.env.VITE_SOUND_BASE as string | undefined;
  if (!base || import.meta.env.VITE_APP_MODE === 'kpop') return null;
  return base.replace(/\/*$/, '/') + 'e';
}

/** A group slug or "all", cut down to what the Worker accepts. */
function cleanScope(scope: string): string {
  return scope.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+/, '').slice(0, 32) || 'all';
}

function referrerHost(): string {
  try {
    const host = new URL(document.referrer).hostname.toLowerCase();
    return host === location.hostname ? '' : host;
  } catch {
    return '';
  }
}

function send(event: EventName, scope: string, extra: { won?: boolean; guesses?: number } = {}): void {
  try {
    const url = endpoint();
    if (!url || !SEND_HOSTS.has(location.hostname) || navigator.webdriver) return;
    const body: EventBody = {
      event,
      site: 'anime',
      scope: cleanScope(scope),
      device: matchMedia('(pointer: coarse) and (max-width: 820px)').matches ? 'phone' : 'desktop',
      ref: referrerHost(),
      ...extra,
    };
    // no-cors + text/plain is a "simple" request: no preflight, and a Worker
    // without the route yet can't produce a console CORS error.
    void fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      credentials: 'omit',
      keepalive: true,
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body),
    }).catch(() => {});
  } catch {
    // measurement must never reach the game
  }
}

// One start per daily per page load; a reload of an unfinished daily counts again.
const startedDailies = new Set<string>();
const startedSongGuesses = new Set<string>();

/** Today's daily shown unfinished. `key` is scope + date, so a scope switch and back isn't a second start. */
export function trackDailyStart(scope: string, key: string): void {
  if (startedDailies.has(key)) return;
  startedDailies.add(key);
  send('daily_start', scope);
}

export const trackDailyFinish = (scope: string, won: boolean, guesses: number): void =>
  send('daily_finish', scope, { won, guesses });

export const trackShare = (scope: string, won: boolean): void => send('share', scope, { won });

/** Live (the rhythm mode) run begun; scope is the song's group. */
export const trackLiveStart = (scope: string): void => send('live_start', scope);

/** Guess-the-song page: an unfinished round shown. `scope` is the daily (intro or place), so a tab switch and back isn't a second start. */
export function trackSongGuessStart(scope: string, date: string): void {
  const key = `${scope}|${date}`;
  if (startedSongGuesses.has(key)) return;
  startedSongGuesses.add(key);
  send('song_guess_start', scope);
}

/** Guess-the-song page: a round ended, `guesses` used (0 when given up before guessing). */
export const trackSongGuessFinish = (scope: string, won: boolean, guesses: number): void =>
  send('song_guess_finish', scope, { won, guesses });
