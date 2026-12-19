// Short messages to the player. Every page that uses these has a #status-line
// (role="status"), which screen readers announce as its text changes.

/** Say something to screen readers only. */
export function announce(text: string): void {
  const line = document.getElementById('status-line');
  if (line) line.textContent = text;
}

/** Fill the empty board when there is nothing to show in it. */
export function showLoadError(text: string): void {
  const slots = document.getElementById('slots');
  if (slots) slots.innerHTML = `<div class="text-center" style="padding:2em;opacity:0.6">${text}</div>`;
  announce(text);
}

const NOTICE_MS = 8000;
let noticeTimer: number | undefined;

function hideNotice(): void {
  const el = document.getElementById('page-notice');
  if (el) el.hidden = true;
}

/** Show a passing message at the foot of the page, for failures that would
 *  otherwise look like nothing happened. `said` is what to announce, when that
 *  has to carry more than the notice itself. */
export function showNotice(text: string, said = text): void {
  let el = document.getElementById('page-notice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'page-notice';
    document.body.appendChild(el);
    // The next thing the player does is usually the retry, which outdates it.
    document.addEventListener('pointerdown', hideNotice);
    document.addEventListener('keydown', hideNotice);
  }
  el.textContent = text;
  el.hidden = false;
  announce(said);
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(hideNotice, NOTICE_MS);
}

export const AUDIO_FAILED = "The audio couldn't load. Check your connection, then press play to try again.";
