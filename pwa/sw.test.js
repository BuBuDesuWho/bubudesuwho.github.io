import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync(resolve(__dirname, 'sw.js'), 'utf8');
const ORIGIN = 'https://site.test';

/** Runs the worker against a cache and network that the test controls. */
function worker({ precache = [], put = async () => {} } = {}) {
  const handlers = {};
  const added = [];
  const cache = {
    match: async () => undefined,
    keys: async () => [],
    delete: async () => true,
    add: async (req) => { added.push(req); },
    put,
  };
  class FakeRequest {
    constructor(url, init) { this.url = url; this.cache = init?.cache ?? 'default'; }
  }
  runInNewContext(
    source.replace("'__SW_VERSION__'", '"test"').replace('__SW_PRECACHE__', JSON.stringify(precache)),
    {
      self: {
        addEventListener: (type, fn) => { handlers[type] = fn; },
        location: { origin: ORIGIN },
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      },
      caches: { open: async () => cache, keys: async () => [], delete: async () => true },
      fetch: async () => new Response('from the network'),
      Request: FakeRequest, Response, URL, Set, Map, console,
    },
  );
  const dispatch = async (type, request) => {
    const waits = [];
    let response;
    handlers[type]({ request, waitUntil: (p) => waits.push(p), respondWith: (p) => { response = p; } });
    const body = response && await (await response).text();
    await Promise.all(waits);
    return body;
  };
  return { added, dispatch };
}

const get = (path, mode = 'no-cors') => ({ url: ORIGIN + path, method: 'GET', mode, headers: new Headers() });

describe('service worker', () => {
  it.each([
    ['a cache-first script', get('/assets/main-abc.js')],
    ['a hashed song', get('/songs/aqours/a.json?v=0123456789')],
    ['a stale-while-revalidate stylesheet', get('/css/styles.css')],
    ['a page', get('/bubudle.html', 'navigate')],
  ])('still answers %s when storage is full', async (_name, req) => {
    const sw = worker({ put: async () => { throw new Error('QuotaExceededError'); } });
    expect(await sw.dispatch('fetch', req)).toBe('from the network');
  });

  it('precaches unhashed files from the network, so old pages cannot come from the HTTP cache', async () => {
    const sw = worker({ precache: ['/', '/bubudle.html', '/assets/main-abc.js', '/manifest.webmanifest'] });
    await sw.dispatch('install');
    expect(sw.added.map((r) => (typeof r === 'string' ? r : `${r.url} ${r.cache}`))).toEqual([
      '/ reload', '/bubudle.html reload', '/assets/main-abc.js', '/manifest.webmanifest reload',
    ]);
  });
});
