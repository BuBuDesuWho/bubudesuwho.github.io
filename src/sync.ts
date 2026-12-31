// Keeps this browser's progress in step with the account, and speaks to its
// server (workers/accounts). The rules for bringing two saves together are in
// sync-plan.ts. Loaded only on the account page and for someone logged in.

import { FAVORITE_KEY, tellFavorite } from './favorite';
import { isProgress, type Save } from './save-merge';
import { bringTogether, pack, prints, samePrints, split, unpack, type Prints } from './sync-plan';

const BASE = (import.meta.env.VITE_ACCOUNTS_BASE as string | undefined) ?? 'https://bubudesuwho-accounts.michael-ang-costa.workers.dev';
const CLIENT_ID = '1587942584007925812';
const AUTHORIZE = (import.meta.env.VITE_DISCORD_AUTHORIZE as string | undefined) ?? 'https://discord.com/oauth2/authorize';

// None of these are in a backup file: they belong to this browser.
const ACCOUNT = 'account';
const SYNCED = 'account-synced';
const ASKED = 'account-login';

interface Account { token: string; id: string; name: string }
/** The account's save as this browser last saw it. `rest` is what a newer version of the site put there: sent back untouched. */
interface Synced { id: string; rev: number; at: number; prints: Prints; rest: Save }
export interface Me {
  id: string; name: string; sync: boolean;
  gift: boolean;
  /** Whether sync can be bought right now. */
  selling: boolean;
  /** `ending`: cancelled, but paid up to `paidUntil`. `late`: the last payment failed. */
  pay: '' | 'on' | 'ending' | 'late'; paidUntil: number;
}
export interface Copy { id: number; kind: 'first' | 'before' | 'day'; at: number }

export class ServerError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function stored<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
}
const store = (key: string, value: unknown): void => localStorage.setItem(key, JSON.stringify(value));

export const account = (): Account | null => stored<Account>(ACCOUNT);
export const syncedAt = (): number => {
  const last = stored<Synced>(SYNCED);
  return last && last.id === account()?.id ? last.at : 0;
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = account()?.token;
  const r = await fetch(BASE + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = await r.json().catch(() => ({})) as T & { error?: string };
  if (r.ok) return answer;
  // Logged out from elsewhere, or the account is gone.
  if (r.status === 401 && token && account()?.token === token) localStorage.removeItem(ACCOUNT);
  throw new ServerError(r.status, answer.error ?? `accounts: ${r.status}`);
}

// ─── Logging in ─────────────────────────────────────────────────────

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Off to Discord, which sends them back to /account with a code. */
export async function startLogin(): Promise<void> {
  const [state, verifier] = [random(), random()];
  // Not sessionStorage: a phone can come back from Discord in a new tab.
  store(ASKED, { state, verifier });
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  location.assign(`${AUTHORIZE}?${new URLSearchParams({
    client_id: CLIENT_ID, response_type: 'code', scope: 'identify', redirect_uri: `${location.origin}/account`,
    state, code_challenge: challenge, code_challenge_method: 'S256',
  })}`);
}

/** Back from Discord. False when they said no there. */
export async function finishLogin(query: URLSearchParams): Promise<boolean> {
  const asked = stored<{ state: string; verifier: string }>(ASKED);
  localStorage.removeItem(ASKED);
  const code = query.get('code');
  if (!code) return false;
  if (!asked || query.get('state') !== asked.state) throw new Error('This login did not start here');
  const { token, id, name } = await call<Me & { token: string }>('POST', '/login', { code, verifier: asked.verifier });
  store(ACCOUNT, { token, id, name });
  return true;
}

function forget(): void {
  localStorage.removeItem(ACCOUNT);
  localStorage.removeItem(SYNCED);
}

/** What this browser has saved stays in it. */
export async function logOut(): Promise<void> {
  await call('POST', '/logout').catch(() => {});
  forget();
}
export async function deleteAccount(): Promise<void> {
  await call('DELETE', '/me');
  forget();
}
export const me = (): Promise<Me> => call<Me>('GET', '/me');
/** Off to Stripe: to pay, or to change or cancel a payment. */
export const pay = async (plan: 'month' | 'year'): Promise<void> => location.assign((await call<{ url: string }>('POST', '/checkout', { plan })).url);
export const managePayment = async (): Promise<void> => location.assign((await call<{ url: string }>('POST', '/billing')).url);
export const copies = (): Promise<Copy[]> => call<Copy[]>('GET', '/copies');

// ─── Syncing ────────────────────────────────────────────────────────

function here(): Save {
  const save: Save = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (isProgress(key)) save[key] = localStorage.getItem(key)!;
  }
  return save;
}

/** True when that changed anything. Throws once the browser is full, with everything it had put back. */
function putHere(save: Save): boolean {
  const was = here();
  const gone = Object.keys(was).filter((k) => !(k in save));
  const news = Object.entries(save).filter(([k, v]) => was[k] !== v);
  try {
    for (const key of gone) localStorage.removeItem(key);
    for (const [key, value] of news) localStorage.setItem(key, value);
  } catch (err) {
    for (const [key] of news) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(was)) localStorage.setItem(key, value);
    throw err;
  }
  if (was[FAVORITE_KEY] !== save[FAVORITE_KEY]) tellFavorite();
  return gone.length + news.length > 0;
}

/** `changed`: something came in from another device. `off`: this account can't sync. */
export interface Outcome { off: boolean; changed: boolean }

async function run(): Promise<Outcome> {
  let changed = false;
  for (let tries = 0; tries < 4; tries++) {
    const who = account();
    if (!who) return { off: true, changed };
    let last = stored<Synced>(SYNCED);
    if (last?.id !== who.id) last = null;

    // Set aside by an older version of the site and known to this one: time to take it in.
    const takeIn = !!last && Object.keys(last.rest).some(isProgress);
    const now = await call<{ rev: number; save: string | null; sync: boolean }>('GET', `/save?have=${last && !takeIn ? last.rev : -1}`);
    if (!now.sync) return { off: true, changed };
    const mineAtFirst = here();
    if (!last && Object.keys(mineAtFirst).length) await call('POST', '/copies', { kind: 'first', save: await pack(mineAtFirst) });

    if (!last || takeIn || now.rev !== last.rev) {
      const { known, rest } = split(now.save ? await unpack(now.save) : {});
      // From here to the write nothing waits, so a game can't save in between.
      if (putHere(bringTogether(here(), known, last?.prints ?? {}))) changed = true;
      last = { id: who.id, rev: now.rev, at: last?.at ?? 0, prints: prints(known), rest };
      store(SYNCED, last);
    }

    const mine = here();
    const sent = prints(mine);
    if (samePrints(sent, last.prints)) {
      store(SYNCED, { ...last, at: Date.now() });
      return { off: false, changed };
    }
    try {
      const { rev } = await call<{ rev: number }>('PUT', '/save', { rev: last.rev, save: await pack({ ...last.rest, ...mine }) });
      store(SYNCED, { ...last, rev, at: Date.now(), prints: sent });
      return { off: false, changed };
    } catch (err) {
      // Another device saved first: fetch that and go again.
      if (!(err instanceof ServerError && err.status === 409)) throw err;
    }
  }
  throw new Error('The account kept changing');
}

/** One tab at a time. */
export function sync(): Promise<Outcome> {
  return navigator.locks ? navigator.locks.request('account-sync', run) : run();
}

/** Progress as it was in a copy, here and then on every device. What is here now is kept as a copy too. */
export async function goBackTo(id: number): Promise<void> {
  await sync();
  const { save } = await call<{ save: string }>('GET', `/copies/${id}`);
  const { known } = split(await unpack(save));
  await call('POST', '/copies', { kind: 'before', save: await pack(here()) });
  putHere(known);
  await sync();
}
