// End-of-game stats dialog for the daily. Builds its own DOM on first open so
// bubudle.html only needs a button, and owns its countdown timer so it stops
// ticking the moment the dialog closes.

import '../css/bubudle-stats.css';
import { DailyStats } from './bubudle-stats';
import { MAX_ATTEMPTS } from './bubudle-share';
import { formatHms, msUntilNextEstMidnight } from './bubudle-daily';
import { trapTab } from './focus-trap';
import { shortcutAllowed } from './shortcuts';
import { CardSinger, buildHand, dealHand } from './bubudle-card';
import { EASE, countUp, reducedMotion } from './motion';

export interface StatsModalAnswer {
  singers: CardSinger[];
  groupLabel: string;
  song: { title: string; href: string; coverUrl?: string };
}

export interface StatsModalOptions {
  title: string;
  stats: DailyStats;
  /** Today's outcome: guesses used on a win, 'X' on a loss, null if unplayed. */
  outcome: number | 'X' | null;
  /** Only today's daily has a "next" to count down to. */
  showCountdown: boolean;
  /** Only once the daily on screen is finished: the card gives it away. */
  answer?: StatsModalAnswer;
  /** What this solve won for the album, or null. It takes its place once it's known. */
  won?: Promise<HTMLElement | null>;
  /** Deal the card and count the numbers up, right after an answer. */
  animate?: boolean;
  onShare?: (btn: HTMLButtonElement) => void;
  onPractice?: () => void;
  /** Left or right was pressed. Returns whether there was a day to turn to; the dialog closes if so. */
  onTurn?: (days: -1 | 1) => boolean;
  /** The practice button's text; Bubudle's names its Infinite mode. */
  practiceLabel?: string;
  /** A link to the site's other daily game, under the buttons. */
  crossLink?: { text: string; href: string };
}

let root: HTMLElement | null = null;
let onTurn: StatsModalOptions['onTurn'];
let timer: number | null = null;
let counts: number[] = [];
let returnFocus: HTMLElement | null = null;

export function isStatsModalOpen(): boolean {
  return !!root && !root.hidden;
}

function stopTimers(): void {
  if (timer !== null) { clearInterval(timer); timer = null; }
  counts.forEach(clearTimeout);
  counts = [];
}

export function closeStatsModal(): void {
  if (!root || root.hidden) return;
  root.hidden = true;
  stopTimers();
  returnFocus?.focus();
  returnFocus = null;
}

function ensureRoot(): HTMLElement {
  if (root) return root;
  root = document.createElement('div');
  root.id = 'bubudle-stats-modal';
  root.className = 'bbs-backdrop';
  root.hidden = true;
  root.addEventListener('click', (e) => { if (e.target === root) closeStatsModal(); });
  // Capture phase so keys never fall through to the game's own shortcuts
  // (Enter would re-check or advance behind the dialog). stopPropagation
  // leaves a focused button's native Enter/Space activation intact.
  document.addEventListener('keydown', (e) => {
    if (!isStatsModalOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeStatsModal();
    } else if (e.key === 'Tab') {
      trapTab(e, root!);
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.repeat && shortcutAllowed(e)) {
      if (onTurn?.(e.key === 'ArrowLeft' ? -1 : 1)) closeStatsModal();
    }
    e.stopImmediatePropagation();
  }, true);
  document.body.appendChild(root);
  return root;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function statTile(value: number | string, label: string): HTMLElement {
  const tile = el('div', 'bbs-stat');
  tile.append(el('div', 'bbs-stat-value', String(value)), el('div', 'bbs-stat-label', label));
  return tile;
}

function answerBlock({ singers, groupLabel, song }: StatsModalAnswer): { block: HTMLElement; hand: HTMLElement } {
  const block = el('div', 'bbs-answer');
  const hand = buildHand(singers, { groupLabel });
  const row = el('div', 'bbs-song');
  if (song.coverUrl) {
    const cover = el('img', 'bbs-song-cover');
    cover.alt = '';
    cover.onerror = () => cover.remove();
    cover.src = song.coverUrl;
    row.appendChild(cover);
  }
  const link = el('a', 'bbs-song-title', song.title);
  link.href = song.href;
  row.appendChild(link);
  block.append(hand, row);
  return { block, hand };
}

/** Numbers count up and bars grow, starting as the card lands. The dialog
 *  already shows the final values; this only plays over them. */
function animateStats(values: HTMLElement[], numbers: number[], bars: HTMLElement[], streak: HTMLElement | null): void {
  values.forEach((node, i) => {
    node.textContent = '0';
    counts.push(window.setTimeout(() => countUp(node, numbers[i], 600), 500 + 80 * i));
  });
  bars.forEach((bar, i) => {
    const delay = 700 + 50 * i;
    bar.animate([{ width: '8%' }, { width: bar.style.width }], { delay, duration: 450, easing: EASE.out, fill: 'backwards' });
    if (bar.classList.contains('bbs-hist-mine')) {
      bar.firstElementChild!.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }],
        { delay: delay + 450, duration: 260, easing: EASE.pop },
      );
    }
  });
  // Its number is the third to start and runs 600 ms.
  streak?.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
    { delay: 1260, duration: 300, easing: EASE.out },
  );
}

function headline(outcome: StatsModalOptions['outcome']): string {
  if (outcome === null) return 'Your daily record';
  if (outcome === 'X') return 'Not this time. Tomorrow is a new song.';
  if (outcome === 1) return 'First try!';
  return `Solved in ${outcome}/${MAX_ATTEMPTS}`;
}

export function openStatsModal(opts: StatsModalOptions): void {
  const host = ensureRoot();
  stopTimers();
  const { stats, outcome } = opts;
  onTurn = opts.onTurn;
  if (!isStatsModalOpen() && document.activeElement instanceof HTMLElement) returnFocus = document.activeElement;

  const dialog = el('div', 'bbs-dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'bbs-title');

  const close = el('button', 'bbs-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', closeStatsModal);

  const title = el('h3', 'bbs-title', opts.title);
  title.id = 'bbs-title';

  const answer = opts.answer && opts.answer.singers.length > 0 ? answerBlock(opts.answer) : null;

  const tiles = el('div', 'bbs-stats');
  const numbers = [stats.played, stats.winPct, stats.currentStreak, stats.maxStreak];
  tiles.append(
    statTile(stats.played, 'Played'),
    statTile(stats.winPct, 'Win %'),
    statTile(stats.currentStreak, 'Daily streak'),
    statTile(stats.maxStreak, 'Best daily streak'),
  );

  const hist = el('div', 'bbs-hist');
  hist.setAttribute('aria-label', 'Guess distribution');
  const buckets: [string, number, boolean][] = stats.distribution.map((n, i) => [String(i + 1), n, outcome === i + 1]);
  buckets.push(['X', stats.losses, outcome === 'X']);
  const peak = Math.max(1, ...buckets.map(([, n]) => n));
  for (const [label, n, mine] of buckets) {
    const row = el('div', 'bbs-hist-row');
    const bar = el('div', `bbs-hist-bar${mine ? ' bbs-hist-mine' : ''}${label === 'X' ? ' bbs-hist-x' : ''}`);
    bar.appendChild(el('span', 'bbs-hist-count', String(n)));
    // A floor keeps zero rows readable instead of collapsing to nothing.
    bar.style.width = `${Math.max(8, (n / peak) * 100)}%`;
    row.append(el('span', 'bbs-hist-label', label), el('div', 'bbs-hist-track'));
    row.lastElementChild!.appendChild(bar);
    hist.appendChild(row);
  }

  dialog.append(close, title, el('p', 'bbs-headline', headline(outcome)), ...(answer ? [answer.block] : []), tiles,
    el('h4', 'bbs-subhead', 'Guess distribution'), hist);
  void opts.won?.then((won) => { if (won) tiles.before(won); });

  if (stats.archivePlayed > 0) {
    const past = stats.archivePlayed === 1 ? '1 past day' : `${stats.archivePlayed} past days`;
    dialog.appendChild(el('p', 'bbs-note', `Includes ${past}. Streaks only count dailies played on the day.`));
  }

  const footer = el('div', 'bbs-footer');
  if (opts.showCountdown) {
    const cd = el('div', 'bbs-countdown');
    const value = el('span', 'bbs-countdown-value');
    cd.append(el('span', 'bbs-countdown-label', 'Next daily in'), value);
    footer.appendChild(cd);
    const tick = () => { value.textContent = formatHms(msUntilNextEstMidnight()); };
    tick();
    timer = window.setInterval(tick, 1000);
  }
  const actions = el('div', 'bbs-actions');
  if (opts.onShare && outcome !== null) {
    const share = el('button', 'btn btn-info bbs-share', 'Share');
    share.type = 'button';
    share.addEventListener('click', () => opts.onShare!(share));
    actions.appendChild(share);
  }
  if (opts.onPractice) {
    const practice = el('button', 'btn btn-default bbs-practice', opts.practiceLabel ?? 'Keep playing (Infinite)');
    practice.type = 'button';
    practice.title = 'Random clips that never touch your daily stats';
    practice.addEventListener('click', () => { closeStatsModal(); opts.onPractice!(); });
    actions.appendChild(practice);
  }
  footer.appendChild(actions);
  dialog.appendChild(footer);
  if (opts.crossLink) {
    const p = el('p', 'bbs-cross');
    const a = el('a', '', opts.crossLink.text);
    a.href = opts.crossLink.href;
    p.appendChild(a);
    dialog.appendChild(p);
  }

  host.replaceChildren(dialog);
  host.hidden = false;
  // On a screen too short for the whole dialog, focusing Share would scroll
  // the card out of view as it is dealt.
  (dialog.querySelector<HTMLElement>('.bbs-share') ?? close).focus({ preventScroll: !!answer });

  const animate = !!opts.animate && !reducedMotion();
  if (answer) dealHand(answer.hand, { outcome: outcome === 'X' ? 'loss' : 'win', animate });
  if (animate) {
    const wonToday = typeof outcome === 'number' && opts.showCountdown && stats.currentStreak > 0;
    animateStats(
      [...tiles.querySelectorAll<HTMLElement>('.bbs-stat-value')],
      numbers,
      [...hist.querySelectorAll<HTMLElement>('.bbs-hist-bar')],
      wonToday ? tiles.children[2] as HTMLElement : null,
    );
  }
}
