import { loadIndex, loadBubudlePool, loadSongById, contentUrl } from './config';
import { buildMenu } from './ui-menu';
import { initThemeToggle } from './ui-about';
import { audioSources } from './game';
import * as player from './player';
import { setCoverSrc } from './thumbs';
import { rankSongs, SearchFields } from './menu-discovery';
import { currentDateEst, formatHms, msUntilNextEstMidnight, rolloverFor } from './bubudle-daily';
import { getStorage, setStorage } from './storage';
import { announce } from './notice';
import { trackSongGuessFinish, trackSongGuessStart } from './events';
import { CLIP_SECONDS, GAME_NAME, GAME_PAGE, GuessKind, KINDS, MAX_ATTEMPTS, parseKind } from './songguess-config';
import { GuessManifest, GuessSong, clipEnd, guessSongs, pickGuess } from './songguess-daily';
import { RoundState, RoundStatus, buildShareText, gradeGuess, loadRound, roundStatus, saveRound, streak, withGuess } from './songguess-round';
import './songguess.css';

// The guess-the-song page: two dailies (the intro, and a clip from somewhere
// in the song) answered from a search box that only takes songs in the game.

const KIND_KEY = 'songguess-kind';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Board {
  kind: GuessKind;
  date: string;
  song: GuessSong;
  start: number;
  round: RoundState;
}

let songs: GuessSong[] = [];
let manifest: GuessManifest = { intro: {}, place: {} };
let board: Board | null = null;
let clipStop: number | null = null;
let boardToken = 0;

const fieldCache = new Map<string, SearchFields>();
let selected: GuessSong | null = null;
let active = -1;
let shown: GuessSong[] = [];

// ─── Round start and finish ─────────────────────────────────────
// Everything that should happen when a round opens or ends goes in these two.

/** A daily's board is up, possibly with guesses already saved or the round already over. */
function startRound(b: Board): void {
  if (roundStatus(b.round) === 'playing') trackSongGuessStart(b.kind, b.date);
}

/** The round just ended (won, or lost by tries or giving up). Not called when a finished daily is only reopened. */
function finishRound(b: Board, status: RoundStatus): void {
  trackSongGuessFinish(b.kind, status === 'won', b.round.guesses.length);
}

// ─── Page ───────────────────────────────────────────────────────

export async function initSongGuessPage(): Promise<void> {
  document.title = `${GAME_NAME} – Daily Song Puzzle | BubuDesuWho`;
  $('sg-title').textContent = GAME_NAME;
  initThemeToggle();

  if (import.meta.env.VITE_APP_MODE === 'kpop') {
    notice('This game is Love Live only for now.');
    $('sg-board').querySelectorAll('.sg-clip, .sg-form').forEach((el) => ((el as HTMLElement).hidden = true));
    return;
  }

  player.initPlayer({
    onTick(time) {
      if (!board) return;
      if (clipStop !== null && time >= clipStop) {
        clipStop = null;
        player.pause();
        setPlaying(false);
      }
      showProgress(time);
    },
    onError: () => notice("Couldn't load the audio. Check your connection and try Play again."),
  });
  player.setPreload('metadata');

  const [index, pool, pins] = await Promise.all([loadIndex(), loadBubudlePool(), loadManifest()]);
  songs = guessSongs(index, pool);
  manifest = pins;
  buildMenu(index);

  buildTabs();
  wireForm();
  $('sg-play').addEventListener('click', togglePlay);
  $('sg-share').addEventListener('click', () => void share());
  const cover = $<HTMLImageElement>('sg-cover');
  cover.addEventListener('error', () => {
    cover.dataset.fails = String(Number(cover.dataset.fails ?? 0) + 1);
    if (Number(cover.dataset.fails) >= 2) cover.hidden = true;
  });
  tick();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  await openBoard(parseKind(new URLSearchParams(location.search).get('daily') ?? getStorage(KIND_KEY)), currentDateEst());
}

async function loadManifest(): Promise<GuessManifest> {
  try {
    const r = await fetch(contentUrl('songs/song-guess-manifest.json'));
    if (r.ok) return { intro: {}, place: {}, ...(await r.json() as Partial<GuessManifest>) };
  } catch { /* the pick falls back to the rotation without it */ }
  return { intro: {}, place: {} };
}

function notice(text: string): void {
  const el = $('sg-notice');
  el.textContent = text;
  el.hidden = !text;
}

// ─── Board ──────────────────────────────────────────────────────

async function openBoard(kind: GuessKind, date: string): Promise<void> {
  const token = ++boardToken;
  player.stop();
  clipStop = null;
  setStorage(KIND_KEY, kind);
  notice('');
  const pick = pickGuess(kind, date, songs, manifest);
  const label = KINDS.find((k) => k.kind === kind)!;
  $('sg-label').textContent = label.label;
  $('sg-date').textContent = date;
  document.querySelectorAll<HTMLElement>('#sg-tabs [role=tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.kind === kind)));
  if (!pick) { notice('No song to ask about today.'); return; }

  const round = loadRound(kind, date, pick.song.id);
  board = { kind, date, song: pick.song, start: pick.start, round };
  $('sg-streak').textContent = streakText(kind, date);
  resetInput();
  render();
  startRound(board);

  // The answer's song file gives the audio path; it isn't read for anything else.
  const full = await loadSongById(pick.song.id);
  if (token !== boardToken) return;
  if (!full) { notice("Couldn't load this song. Reload to try again."); return; }
  const src = audioSources(full);
  player.loadSong(src.ogg, src.m4a, src.fallback);
  showProgress(board.start);
}

function streakText(kind: GuessKind, date: string): string {
  const n = streak(kind, date);
  return n > 0 ? `Streak ${n}` : 'No streak yet';
}

function render(): void {
  const b = board!;
  const status = roundStatus(b.round);
  const byId = new Map(songs.map((s) => [s.id, s]));

  const tries = $('sg-tries');
  tries.replaceChildren(...Array.from({ length: MAX_ATTEMPTS }, (_, i) => {
    const li = document.createElement('li');
    const id = b.round.guesses[i];
    if (id) {
      const mark = gradeGuess(b.song.id, id);
      li.className = `sg-try sg-${mark}`;
      li.textContent = `${mark === 'hit' ? '✓' : '✗'} ${byId.get(id)?.name ?? id}`;
    } else {
      li.className = 'sg-try sg-empty';
      li.textContent = `Try ${i + 1}`;
    }
    return li;
  }));

  const over = status !== 'playing';
  $<HTMLFormElement>('sg-form').hidden = over;
  $('sg-result').hidden = !over;
  if (over) showAnswer(b, status);
}

function showAnswer(b: Board, status: RoundStatus): void {
  $('sg-verdict').textContent = status === 'won'
    ? `Got it in ${b.round.guesses.length} of ${MAX_ATTEMPTS}.`
    : 'Not this time. It was:';
  $('sg-song').textContent = b.song.name;
  $('sg-song-jp').textContent = b.song.name_jp ?? '';
  $<HTMLAnchorElement>('sg-open').href = `play.html#${b.song.id}`;
  const cover = $<HTMLImageElement>('sg-cover');
  cover.hidden = !b.song.cover;
  if (b.song.cover) {
    // Thumbnail, then the full cover; if both are missing the box would show a broken icon.
    cover.dataset.fails = '0';
    setCoverSrc(cover, b.song.cover);
  }
  $('sg-copied').textContent = '';
}

/** Apply a change to the round, save it, redraw, and report the end of the round once. */
function update(next: RoundState): void {
  const b = board!;
  if (next === b.round) return;
  const before = roundStatus(b.round);
  b.round = next;
  saveRound(b.kind, b.date, next);
  const after = roundStatus(next);
  render();
  $('sg-streak').textContent = streakText(b.kind, b.date);
  if (before === 'playing' && after !== 'playing') {
    player.stop();
    setPlaying(false);
    announce(after === 'won' ? `Correct: ${b.song.name}` : `The song was ${b.song.name}`);
    finishRound(b, after);
  } else if (after === 'playing') {
    const last = gradeGuess(b.song.id, next.guesses[next.guesses.length - 1]);
    announce(last === 'hit' ? 'Correct' : `Wrong. ${MAX_ATTEMPTS - next.guesses.length} tries left`);
  }
}

// ─── Clip ───────────────────────────────────────────────────────

function setPlaying(on: boolean): void {
  const btn = $('sg-play');
  btn.setAttribute('aria-label', on ? 'Pause the clip' : 'Play the clip');
  btn.firstElementChild!.textContent = on ? '❚❚' : '▶';
}

function togglePlay(): void {
  if (!board) return;
  if (player.isPlaying()) { player.pause(); clipStop = null; setPlaying(false); return; }
  clipStop = clipEnd(board.start);
  player.play(board.start);
  setPlaying(true);
}

function showProgress(time: number): void {
  if (!board) return;
  const into = Math.min(CLIP_SECONDS, Math.max(0, time - board.start));
  $('sg-fill').style.width = `${(into / CLIP_SECONDS) * 100}%`;
  $('sg-time').textContent = `0:${String(Math.floor(into)).padStart(2, '0')} / 0:${String(CLIP_SECONDS).padStart(2, '0')}`;
}

// ─── Tabs and countdown ─────────────────────────────────────────

function buildTabs(): void {
  const tabs = $('sg-tabs');
  for (const { kind, label, blurb } of KINDS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.kind = kind;
    b.title = blurb;
    b.textContent = label;
    b.addEventListener('click', () => void openBoard(kind, currentDateEst()));
    tabs.append(b);
  }
}

function tick(): void {
  $('sg-countdown').textContent = formatHms(msUntilNextEstMidnight());
  if (!board) return;
  const today = currentDateEst();
  const move = rolloverFor({ shown: board.date, today, pinned: false, guessed: board.round.guesses.length > 0 });
  if (move === 'roll') void openBoard(board.kind, today);
}

// ─── Guessing ───────────────────────────────────────────────────

function resetInput(): void {
  $<HTMLInputElement>('sg-input').value = '';
  choose(null);
  closeOptions();
}

function choose(song: GuessSong | null): void {
  selected = song;
  $<HTMLButtonElement>('sg-guess').disabled = !song;
}

function closeOptions(): void {
  const list = $('sg-options');
  list.hidden = true;
  list.replaceChildren();
  shown = [];
  active = -1;
  $('sg-input').setAttribute('aria-expanded', 'false');
  $('sg-input').removeAttribute('aria-activedescendant');
}

function openOptions(query: string): void {
  const made = board?.round.guesses ?? [];
  shown = rankSongs(songs, query, undefined, fieldCache).map((r) => r.song as GuessSong).filter((s) => !made.includes(s.id)).slice(0, 8);
  const list = $('sg-options');
  list.replaceChildren(...shown.map((s, i) => {
    const li = document.createElement('li');
    li.id = `sg-opt-${i}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', 'false');
    const name = document.createElement('span');
    name.className = 'sg-opt-name';
    name.textContent = s.name;
    li.append(name);
    const sub = [s.name_jp, s.album].filter(Boolean).join(' · ');
    if (sub) {
      const small = document.createElement('span');
      small.className = 'sg-opt-sub';
      small.textContent = sub;
      li.append(small);
    }
    // mousedown, so the pick lands before the input loses focus
    li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(s); });
    return li;
  }));
  list.hidden = shown.length === 0;
  $('sg-input').setAttribute('aria-expanded', String(shown.length > 0));
  mark(shown.length ? 0 : -1);
  if (shown.length === 0 && query.trim()) {
    list.hidden = false;
    const none = document.createElement('li');
    none.className = 'sg-opt-none';
    none.textContent = 'No song by that name in the game';
    list.append(none);
  }
}

function mark(i: number): void {
  active = i;
  shown.forEach((_, n) => $(`sg-opt-${n}`).setAttribute('aria-selected', String(n === i)));
  const input = $('sg-input');
  if (i >= 0) input.setAttribute('aria-activedescendant', `sg-opt-${i}`);
  else input.removeAttribute('aria-activedescendant');
}

function pick(song: GuessSong): void {
  $<HTMLInputElement>('sg-input').value = song.name;
  choose(song);
  closeOptions();
}

function submitGuess(): void {
  if (!board || !selected) return;
  const song = selected;
  resetInput();
  update(withGuess(board.round, song.id));
}

function wireForm(): void {
  const input = $<HTMLInputElement>('sg-input');
  input.addEventListener('input', () => {
    choose(null);
    if (input.value.trim()) openOptions(input.value); else closeOptions();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && shown.length) { e.preventDefault(); mark((active + 1) % shown.length); }
    else if (e.key === 'ArrowUp' && shown.length) { e.preventDefault(); mark((active - 1 + shown.length) % shown.length); }
    else if (e.key === 'Escape') closeOptions();
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown.length && active >= 0) pick(shown[active]);
      else submitGuess();
    }
  });
  input.addEventListener('blur', closeOptions);
  $<HTMLFormElement>('sg-form').addEventListener('submit', (e) => { e.preventDefault(); submitGuess(); });
  $('sg-giveup').addEventListener('click', () => {
    if (board && roundStatus(board.round) === 'playing') update({ ...board.round, gaveUp: true });
  });
}

// ─── Share ──────────────────────────────────────────────────────

async function share(): Promise<void> {
  if (!board) return;
  const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${GAME_PAGE}?daily=${board.kind}`;
  const text = buildShareText({
    kind: board.kind, date: board.date, round: board.round, url,
    streak: roundStatus(board.round) === 'won' ? streak(board.kind, board.date) : undefined,
  });
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    $('sg-copied').textContent = 'Copied to the clipboard';
  } catch {
    $('sg-copied').textContent = 'Could not copy; select the result and copy it by hand';
  }
}
