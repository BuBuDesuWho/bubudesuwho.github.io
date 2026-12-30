import './account.css';
import { loadIndex } from './config';
import { button, h, type Kid } from './dom';
import { account, copies, deleteAccount, finishLogin, goBackTo, logOut, me, ServerError, startLogin, sync, syncedAt, type Copy } from './sync';
import { initThemeToggle } from './ui-about';
import { buildMenu } from './ui-menu';

// account.html: log in with Discord, see that this device is in step, go back
// to an earlier copy, and leave.

const main = document.getElementById('account')!;
const said = h('p', { class: 'ac-said', role: 'status' });
const say = (text: string): void => { said.textContent = text; };

const when = (at: number): string => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const why = (err: unknown): string => {
  console.error(err);
  if (err instanceof ServerError && err.status === 401) return 'You were logged out. Log in again to keep syncing.';
  if (err instanceof ServerError && err.status === 413) return 'Your progress is too big to sync. Nothing here was changed.';
  if (err instanceof DOMException && err.name === 'QuotaExceededError') return 'This browser is out of space, so nothing was changed.';
  return "Couldn't reach your account. Check your connection and try again.";
};

function show(...kids: Kid[]): void { main.replaceChildren(said, ...kids.filter((k): k is Node | string => !!k)); }

/** Runs one thing at a time, with the page's buttons held until it is done. */
async function busy(doing: string, work: () => Promise<string | void>): Promise<void> {
  say(doing);
  const held = [...main.querySelectorAll('button')];
  held.forEach((b) => { b.disabled = true; });
  try { say((await work()) ?? ''); } catch (err) { say(why(err)); }
  held.forEach((b) => { b.disabled = false; });
  if (!account() && main.querySelector('.ac-in')) loggedOut();
}

function loggedOut(): void {
  show(
    h('p', {}, 'Log in to keep your plays, dailies, streaks and pictures the same on every device.'),
    button('btn btn-primary', 'Log in with Discord', () => void busy('Opening Discord…', startLogin)),
    h('p', { class: 'ac-small' }, "The progress saved in this browser is added to your account. We keep your Discord ID, your name there and your progress. We don't ask for your email."),
    h('p', { class: 'ac-small' }, 'Without an account, ', h('a', { href: 'stats.html' }, 'the Stats page'), ' moves your progress by file.'),
  );
}

const KINDS: Record<Copy['kind'], string> = {
  first: 'A device before it joined',
  before: 'Before you went back to a copy',
  day: 'Your account',
};

/** A button that asks once more in its place before it does anything. */
function sure(label: string, ask: string, yes: string, act: () => void): HTMLElement {
  const box = h('div', { class: 'ac-acts' });
  const rest = (): void => box.replaceChildren(button('btn btn-default', label, () => {
    const no = button('btn btn-default', 'Cancel', () => { rest(); (box.firstElementChild as HTMLElement).focus(); });
    box.replaceChildren(h('p', {}, ask), button('btn btn-danger', yes, act), no);
    no.focus();
  }));
  rest();
  return box;
}

async function loggedIn(note = ''): Promise<void> {
  const who = account()!;
  const state = h('p', {});
  const list = h('div', {});
  const draw = (canSync: boolean): void => {
    const at = syncedAt();
    state.textContent = !canSync ? "Sync isn't on for your account." : at ? `This device was last synced ${when(at)}.` : 'This device has not synced yet.';
  };
  const drawCopies = async (): Promise<void> => {
    const all = await copies();
    list.replaceChildren(...(all.length ? [
      h('h2', {}, 'Earlier copies'),
      h('p', { class: 'ac-small' }, 'Going back changes your progress on every device. What you have now is kept as a copy.'),
      h('ul', { class: 'ac-copies' }, ...all.map((c) => h('li', {}, h('span', {}, h('b', {}, when(c.at)), ` ${KINDS[c.kind]}`),
        sure('Go back to this', 'Replace your progress with this copy?', 'Go back', () => void busy('Going back…', async () => {
          await goBackTo(c.id);
          draw(true);
          await drawCopies();
          return `Your progress is as it was on ${when(c.at)}.`;
        }))))),
    ] : []));
  };
  const syncIt = (): Promise<void> => busy('Syncing…', async () => {
    const { off, changed } = await sync();
    draw(!off);
    now.hidden = off;
    if (!off) await drawCopies();
    return off ? note : changed ? 'Synced. Progress from your other devices is here now.' : note || 'Synced.';
  });
  const now = button('btn btn-primary', 'Sync now', () => void syncIt());
  now.hidden = true;
  show(
    h('p', { class: 'ac-in' }, 'Logged in as ', h('b', {}, who.name)),
    state, now, list,
    h('h2', {}, 'Leave'),
    h('p', { class: 'ac-small' }, 'Either way, the progress in this browser stays in it.'),
    h('div', { class: 'ac-acts' }, button('btn btn-default', 'Log out', () => void busy('Logging out…', async () => { await logOut(); loggedOut(); return 'Logged out.'; })),
      sure('Delete account', 'Delete your account and every copy in it? This can\'t be undone.', 'Delete', () => void busy('Deleting…', async () => { await deleteAccount(); loggedOut(); return 'Your account is deleted.'; }))),
  );
  await syncIt();
  if (account() && !syncedAt()) draw((await me().catch(() => null))?.sync ?? true);
}

export async function initAccountPage(): Promise<void> {
  initThemeToggle();
  loadIndex().then(buildMenu).catch(console.error);
  const query = new URLSearchParams(location.search);
  if (query.has('code') || query.has('error')) {
    history.replaceState(null, '', location.pathname);
    say('Logging in…');
    show();
    try {
      if (!await finishLogin(query)) { loggedOut(); say('You were not logged in.'); return; }
    } catch (err) {
      loggedOut();
      console.error(err);
      say("That login didn't work. Try again.");
      return;
    }
  }
  if (account()) await loggedIn();
  else loggedOut();
}
