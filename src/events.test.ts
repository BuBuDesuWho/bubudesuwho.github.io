import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const LIVE = 'bubudesuwho.vercel.app';

function browser(over: { host?: string; webdriver?: boolean; referrer?: string; coarse?: boolean } = {}) {
  vi.stubGlobal('location', { hostname: over.host ?? LIVE });
  vi.stubGlobal('navigator', { webdriver: over.webdriver ?? false });
  vi.stubGlobal('document', { referrer: over.referrer ?? '' });
  vi.stubGlobal('matchMedia', () => ({ matches: over.coarse ?? false }));
}

async function load() {
  vi.resetModules();
  vi.stubEnv('VITE_SOUND_BASE', 'https://audio.example.workers.dev/');
  return import('./events');
}

describe('events', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(new Response(null));
    vi.stubGlobal('fetch', fetchMock);
    browser();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body as string);

  it('posts the event to /e on the audio worker with nothing identifying', async () => {
    browser({ referrer: 'https://t.co/abc?utm=1', coarse: true });
    const { trackDailyFinish } = await load();
    trackDailyFinish('aqours', true, 3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://audio.example.workers.dev/e');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', mode: 'no-cors', referrerPolicy: 'no-referrer' });
    expect(sent()).toEqual({
      event: 'daily_finish', site: 'anime', scope: 'aqours', device: 'phone', ref: 't.co', won: true, guesses: 3,
    });
  });

  it('leaves the referrer empty for in-site navigation and bad values', async () => {
    browser({ referrer: `https://${LIVE}/index.html` });
    const { trackShare } = await load();
    trackShare('all', false);
    expect(sent().ref).toBe('');
  });

  it('counts a daily start once per daily', async () => {
    const { trackDailyStart } = await load();
    trackDailyStart('aqours', 'group:aqours|2026-12-20');
    trackDailyStart('aqours', 'group:aqours|2026-12-20');
    trackDailyStart('muse', 'group:muse|2026-12-20');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends the Live and guess-the-song events', async () => {
    const m = await load();
    m.trackLiveStart('Nijigasaki');
    m.trackSongGuessStart('intro', '2026-12-20');
    m.trackSongGuessStart('intro', '2026-12-20');
    m.trackSongGuessStart('place', '2026-12-20');
    m.trackSongGuessFinish('intro', false, 4);
    expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).event)).toEqual([
      'live_start', 'song_guess_start', 'song_guess_start', 'song_guess_finish',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).scope).toBe('nijigasaki');
  });

  it.each([
    ['localhost', { host: 'localhost' }],
    ['an automated browser', { webdriver: true }],
    ['a preview host', { host: 'x-git-branch.vercel.app' }],
  ])('sends nothing from %s', async (_name, over) => {
    browser(over);
    const { trackLiveStart } = await load();
    trackLiveStart('aqours');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing without a worker URL or on the K-pop build', async () => {
    const m = await load();
    vi.unstubAllEnvs();
    vi.stubEnv('VITE_SOUND_BASE', '');
    m.trackLiveStart('aqours');
    vi.stubEnv('VITE_SOUND_BASE', 'https://w.example/');
    vi.stubEnv('VITE_APP_MODE', 'kpop');
    m.trackLiveStart('aqours');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('survives a rejected send, a throwing fetch and a throwing browser API', async () => {
    const { trackLiveStart } = await load();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(() => trackLiveStart('aqours')).not.toThrow();
    fetchMock.mockImplementationOnce(() => { throw new TypeError('blocked'); });
    expect(() => trackLiveStart('aqours')).not.toThrow();
    vi.stubGlobal('matchMedia', () => { throw new Error('no'); });
    expect(() => trackLiveStart('aqours')).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});
