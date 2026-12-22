import { CLOSE, ClientMessage, Member, ServerMessage, VersusScope } from './versus-protocol';

// The connection to a Versus room: opens it, keeps it open, and comes back by
// itself after a drop. The server sends the whole match each time, so there's
// nothing to replay.

const BASE = (import.meta.env.VITE_VERSUS_BASE as string | undefined) ?? 'https://bubudesuwho-versus.michael-ang-costa.workers.dev';
const KEY = 'versus-key';
const PING_MS = 20_000;
const RETRY_MS = [300, 1000, 2000, 4000, 8000];

export type Ended = keyof typeof CLOSE;

export interface Room {
  send(msg: ClientMessage): void;
  close(): void;
}

/** This tab's seat. Kept for the tab, so a reload returns to it while a second tab is a second player. */
function seatKey(): string {
  let key: string | null = null;
  try { key = sessionStorage.getItem(KEY); } catch { /* storage blocked: the key lasts for this page */ }
  if (!key) {
    key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try { sessionStorage.setItem(KEY, key); } catch { /* as above */ }
  }
  return key;
}

export async function createRoom(scope: VersusScope): Promise<string> {
  const r = await fetch(`${BASE}/new?scope=${scope}`, { method: 'POST' });
  if (!r.ok) throw new Error(`versus: new room answered ${r.status}`);
  return ((await r.json()) as { code: string }).code;
}

export interface RoomEvents {
  onMessage(msg: ServerMessage): void;
  /** Connected or not, for a "reconnecting" line. */
  onOnline(on: boolean): void;
  /** The server closed the match to us for good. */
  onEnded(why: Ended): void;
}

export function openRoom(code: string, member: () => Member, events: RoomEvents): Room {
  const key = seatKey();
  let ws: WebSocket | null = null;
  let tries = 0;
  let done = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let heard = 0;

  const connect = () => {
    clearTimeout(retry);
    if (done || (ws && ws.readyState <= WebSocket.OPEN)) return;
    const m = member();
    const query = new URLSearchParams({ key, group: m.group, member: String(m.id) });
    const mine = new WebSocket(`${BASE.replace(/^http/, 'ws')}/room/${code}?${query}`);
    ws = mine;
    mine.onmessage = (e) => {
      heard = Date.now();
      if (e.data === 'pong') return;
      tries = 0;
      events.onOnline(true);
      events.onMessage(JSON.parse(e.data as string) as ServerMessage);
    };
    mine.onclose = (e) => {
      if (ws !== mine || done) return;
      ws = null;
      const why = (Object.keys(CLOSE) as Ended[]).find((k) => CLOSE[k] === e.code);
      if (why) { stop(); events.onEnded(why); return; }
      events.onOnline(false);
      retry = setTimeout(connect, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    };
  };

  // A phone that slept can hold a dead socket that never says so.
  const ping = setInterval(() => {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (heard && Date.now() - heard > PING_MS * 2.5) { ws.close(); return; }
    ws.send('ping');
  }, PING_MS);
  const wake = () => {
    if (document.hidden) return;
    if (ws?.readyState === WebSocket.OPEN) ws.send('ping');
    else { tries = 0; connect(); }
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  function stop(): void {
    done = true;
    clearTimeout(retry);
    clearInterval(ping);
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('online', wake);
  }

  connect();
  return {
    send(msg) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); },
    close() { stop(); ws?.close(); },
  };
}
