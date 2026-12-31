import { loadIndex, loadBubudlePool, loadSongById, contentUrl } from './config';
import { buildMenu, menuGroups } from './ui-menu';
import { initThemeToggle } from './ui-about';
import { audioSources } from './game';
import * as player from './player';
import { coverThumbUrl, setCoverSrc } from './thumbs';
import { SearchFields, normalize } from './menu-discovery';
import { guessFields, searchGuesses } from './songguess-search';
import { currentDateEst, formatDailyDate, formatHms, msUntilNextEstMidnight, rolloverFor, shiftDate } from './bubudle-daily';
import { getStorage, setStorage } from './storage';
import { announce } from './notice';
import { trackSongGuessFinish, trackSongGuessStart } from './events';
import { getAllGroups, getGroup, groupLabel, isExcludedFrom, labelForAns, memberName, menuSectionLabel, parentGroupOf } from './groups';
import { penlightWave, clearPenlights } from './penlights';
import { shake } from './bubudle-reveal';
import { reducedMotion } from './motion';
import { setPageGroup } from './nx/page-base';
import { songColours, tintPage } from './nx/tint';
import { setWallWhenIdle } from './nx/cover-wall';
import { openStatsModal } from './bubudle-stats-modal';
import { CLIP_LENGTHS, CLIP_SECONDS, GAME_NAME, GAME_PAGE, GuessKind, KINDS, MAX_ATTEMPTS, TABS, Tab, parseKind, parseLength, parseTab } from './songguess-config';
import { GUESS_START, GuessManifest, GuessSong, guessSongs, pickGuess } from './songguess-daily';
import { RoundState, RoundStatus, buildShareText, dailyStats, gradeGuess, loadRound, roundStatus, saveRound, withGuess } from './songguess-round';
import {
  NO_UNITS, RunSettings, RunState, buildRunShareText, cycleUnit, loadBest, loadRun, newRun, nextSong, recordBest, runOver, runPool, runScore, sameSettings, saveRun,
} from './songguess-run';
import { addMarks } from './feat-marks';
import { startWin } from './win-start';
import { Strip, clipLevels, loadEnvelope, mountStrip } from './songguess-viz';
import './songguess.css';

// Utadle: two dailies (the intro, and a clip from somewhere in the song) and
// an endless run, all answered from a search box that only takes songs in the
// game.

const TAB_KEY = 'songguess-kind';
const RUN_FILTER_KEY = 'songguess-run-filter';
const HOWTO_KEY = 'songguess-howto-seen';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Board {
  tab: Tab;
  kind: GuessKind;
  /** The daily's date; today for an endless song. */
  date: string;
  song: GuessSong;
  start: number;
  /** Seconds the clip plays: the dailies' ten, or the run's length. */
  clip: number;
  round: RoundState;
  /** Seed of the clip strip's shape. */
  wave: string;
  /** What naming the song won for the album; only for a round solved on this visit. */
  won?: Promise<HTMLElement | null>;
}

let songs: GuessSong[] = [];
let byId = new Map<string, GuessSong>();
let manifest: GuessManifest = { intro: {}, place: {} };
let board: Board | null = null;
let run: RunState | null = null;
let runFilter: RunSettings = { kind: 'intro', group: 'all', length: 10, units: NO_UNITS };
/** The unit that sings each song, for the unit filter. */
let unitBySong = new Map<string, string | null>();
let clipStop: number | null = null;
let boardToken = 0;
let strip: Strip;

const fieldCache = new Map<string, SearchFields>();
let selected: GuessSong | null = null;
let active = -1;
let shown: GuessSong[] = [];

const topGroup = (slug: string): string => parentGroupOf(slug) ?? slug;

/** The page's look for this board: the group's colours in a filtered Endless, and a wall of the covers it could ask. */
function dressPage(b: Board): void {
  const group = b.tab === 'endless' && runFilter.group !== 'all' ? runFilter.group : null;
  setPageGroup(group);
  const pool = b.tab === 'endless' ? currentPool() : songs;
  const covers = pool.map((s) => s.cover).filter((c): c is string => !!c);
  setWallWhenIdle(group ?? 'all', covers);
}

/** Who sings it: the subunit ("QU4RTZ"), the singer of a solo, two or three names, or the group. */
function singers(s: GuessSong): string {
  // A few groups tag their songs with their own slug ("aqours-miku").
  if (s.subunit && s.subunit !== s.group) {
    const unit = menuSectionLabel(s.group, s.subunit);
    return /years$/i.test(s.subunit) ? `${groupLabel(s.group)} ${unit}` : unit;
  }
  const who = s.singers ?? [];
  const unit = who.length ? labelForAns(s.group, who) : null;
  if (unit) return /years$/i.test(unit) ? `${groupLabel(s.group)} ${unit}` : unit;
  const names = who.map((id) => memberName(s.group, id)).filter((n): n is string => !!n);
  if (names.length && names.length === who.length && names.length <= 3) return names.join(' & ');
  return groupLabel(s.group);
}

const NICKNAMES: Record<string, string[]> = { muse: ['muse'], nijigasaki: ['niji', 'nijigaku'], 'saint-aqours-snow': ['saint snow'] };

/** The words a song can also be found by in the guess box: who sings it, and their groups. */
function searchWho(s: GuessSong): string[] {
  const top = topGroup(s.group);
  const words = [singers(s), groupLabel(s.group), groupLabel(top), ...(NICKNAMES[s.group] ?? []), ...(NICKNAMES[top] ?? [])];
  if (s.subunit && s.subunit !== s.group) words.push(menuSectionLabel(s.group, s.subunit));
  for (const id of s.singers ?? []) { const n = memberName(s.group, id); if (n) words.push(n); }
  return words;
}
const isEndless = () => board?.tab === 'endless';

// ─── Round start and finish ─────────────────────────────────────
// Everything that should happen when a round opens or ends goes in these two.

/** Endless songs report under their own scope, so they don't mix with the dailies. */
const eventScope = (b: Board) => (b.tab === 'endless' ? `endless-${b.kind}` : b.kind);

/** A board is up, possibly with guesses already saved or the round already over. */
function startRound(b: Board): void {
  if (roundStatus(b.round) === 'playing') trackSongGuessStart(eventScope(b), b.date);
}

/** The round just ended (won, or lost by tries or giving up). Not called when a finished round is only reopened. */
function finishRound(b: Board, status: RoundStatus): void {
  trackSongGuessFinish(eventScope(b), status === 'won', b.round.guesses.length);
  if (status === 'won') {
    // The song's own accent, the colour the page has just turned.
    penlightWave([songColours(b.song.id).ac], { firstTry: b.round.guesses.length === 1 });
  }
  if (b.tab !== 'endless') {
    // The stats follow the reveal, like Bubudle's, once the cover has turned over.
    const token = boardToken;
    if (b.date === currentDateEst()) setTimeout(() => { if (token === boardToken) showStats(true); }, reducedMotion() ? 300 : 1500);
    return;
  }
  if (run && runOver(run)) recordBest(run, runScore(run));
  renderRunBar();
}

// ─── Page ───────────────────────────────────────────────────────

export async function initSongGuessPage(): Promise<void> {
  document.title = `${GAME_NAME} – Daily Song Puzzle | BubuDesuWho`;
  $('sg-title').textContent = GAME_NAME;
  initThemeToggle();
  strip = mountStrip($('sg-wave'), scrubTo, () => board?.clip ?? CLIP_SECONDS);

  if (import.meta.env.VITE_APP_MODE === 'kpop') {
    notice('This game is Love Live only for now.');
    document.querySelectorAll<HTMLElement>('.sg-clip, .sg-form, .sg-tabs, .sg-meta, .sg-tools').forEach((el) => (el.hidden = true));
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
  songs = guessSongs(index, pool, (g) => isExcludedFrom(g, 'bubudle'));
  byId = new Map(songs.map((s) => [s.id, s]));
  for (const s of songs) fieldCache.set(s.id, guessFields(s, searchWho(s)));
  unitBySong = new Map(songs.map((s) => [s.id, unitOf(s)]));
  manifest = pins;
  buildMenu(index);
  runFilter = loadRunFilter();
  run = loadRun(new Set(byId.keys()));
  if (run) runFilter = { kind: run.kind, group: run.group, length: run.length, units: run.units };

  buildTabs();
  buildRunFilters();
  wireForm();
  wireHowTo();
  $('sg-play').addEventListener('click', togglePlay);
  $('sg-share').addEventListener('click', () => void share().then((said) => { if (said) $('sg-copied').textContent = said; }));
  $('sg-again').addEventListener('click', advanceEndless);
  $('sg-stats').addEventListener('click', () => showStats(false));
  $('sg-show-stats').addEventListener('click', () => showStats(false));
  $('sg-prev').addEventListener('click', () => stepDay(-1));
  $('sg-next').addEventListener('click', () => stepDay(1));
  $('sg-today').addEventListener('click', () => { if (board) void openDaily(board.kind, currentDateEst()); });
  document.addEventListener('keydown', onKey);
  const cover = $<HTMLImageElement>('sg-cover');
  cover.addEventListener('error', () => {
    cover.dataset.fails = String(Number(cover.dataset.fails ?? 0) + 1);
    if (Number(cover.dataset.fails) >= 2) cover.hidden = true;
  });
  tick();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });

  const params = new URLSearchParams(location.search);
  const tab = parseTab(params.get('mode') === 'endless' ? 'endless' : params.get('daily') ?? getStorage(TAB_KEY));
  if (tab === 'endless') await openEndless();
  else await openDaily(tab, clampDate(params.get('date')));
  if (!getStorage(HOWTO_KEY)) openHowTo();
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

function clampDate(raw: string | null): string {
  const today = currentDateEst();
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return today;
  return raw < GUESS_START ? GUESS_START : raw > today ? today : raw;
}

// ─── Boards ─────────────────────────────────────────────────────

/** Show a song on the board and load its audio; `autoplay` starts the clip once it's loaded. */
async function showBoard(next: Board, autoplay = false): Promise<void> {
  const token = ++boardToken;
  player.stop();
  clipStop = null;
  setPlaying(false);
  clearPenlights();
  dressPage(next);
  tintPage(null);
  notice('');
  board = next;
  setStorage(TAB_KEY, next.tab);
  document.querySelectorAll<HTMLElement>('#sg-tabs [role=tab]').forEach((t) => {
    const on = t.dataset.tab === next.tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  });
  $('sg-daily-bar').hidden = next.tab === 'endless';
  $('sg-endless-bar').hidden = next.tab !== 'endless';
  $('sg-stats').hidden = next.tab === 'endless';
  strip.draw(next.wave);
  void loadEnvelope(next.song.id).then((env) => {
    if (env && token === boardToken) strip.levels(clipLevels(env, next.start, next.clip));
  });
  // Drop the last song's cover, and fetch this one's now, so the reveal flips to the right art without a wait.
  const cover = $<HTMLImageElement>('sg-cover');
  cover.removeAttribute('src');
  cover.hidden = false;
  showDiscCover(null, false);
  if (next.song.cover) new Image().src = coverThumbUrl(next.song.cover);
  resetInput();
  render(false);
  startRound(next);

  // The answer's song file gives the audio path; it isn't read for anything else.
  const full = await loadSongById(next.song.id);
  if (token !== boardToken) return;
  if (!full) { notice("Couldn't load this song. Reload to try again."); return; }
  const src = audioSources(full);
  player.loadSong(src.ogg, src.m4a, src.fallback);
  showProgress(next.start);
  if (autoplay && roundStatus(next.round) === 'playing') togglePlay();
}

async function openDaily(kind: GuessKind, date: string): Promise<void> {
  const pick = pickGuess(kind, date, songs, manifest);
  const today = currentDateEst();
  $('sg-date').textContent = formatDailyDate(date);
  $('sg-prev').toggleAttribute('disabled', date <= GUESS_START);
  $('sg-next').toggleAttribute('disabled', date >= today);
  $('sg-today').hidden = date === today;
  $('sg-archive').hidden = date === today;
  $('sg-next-in').hidden = date !== today;
  history.replaceState(null, '', `?daily=${kind}${date === today ? '' : `&date=${date}`}`);
  if (!pick) { notice('No song to ask about on this day.'); return; }
  await showBoard({ tab: kind, kind, date, song: pick.song, start: pick.start, clip: CLIP_SECONDS, round: loadRound(kind, date, pick.song.id), wave: `${kind}|${date}` });
  renderStreak();
}

function stepDay(by: number): void {
  if (!board || isEndless()) return;
  const date = shiftDate(board.date, by);
  if (date < GUESS_START || date > currentDateEst()) return;
  void openDaily(board.kind, date);
}

function renderStreak(): void {
  if (!board || isEndless()) return;
  const n = dailyStats(board.kind, currentDateEst()).currentStreak;
  $('sg-streak').textContent = n > 0 ? `Streak ${n}` : 'No streak yet';
}

async function openEndless(): Promise<void> {
  history.replaceState(null, '', '?mode=endless');
  const pool = currentPool();
  // A run with a filter that no longer matches the chips starts over.
  if (!run || !sameSettings(run, runFilter) || !pool.some((s) => s.id === run!.round.songId)) {
    run = newRun(runFilter, pool, Math.random, run);
    saveRun(run);
  }
  renderRunBar();
  if (!run) {
    board = null;
    notice(unitsActive() ? 'No songs match these units. Tap All to clear them.' : 'No songs in the game for this group yet.');
    return;
  }
  await showRunSong();
}

function currentPool(): GuessSong[] {
  return runPool(songs, runFilter, topGroup, (s) => unitBySong.get(s.id) ?? null);
}

async function showRunSong(autoplay = false): Promise<void> {
  const r = run!;
  const song = byId.get(r.round.songId)!;
  await showBoard({ tab: 'endless', kind: r.kind, date: currentDateEst(), song, start: r.start, clip: r.length, round: r.round, wave: `endless|${Math.random()}` }, autoplay);
  prepareUpcoming(r);
}

/** Warm the next song's clip, as Bubudle's Infinite does, so Next song starts without a wait. */
function prepareUpcoming(r: RunState): void {
  const up = r.upcoming;
  if (!up) return;
  const cover = byId.get(up.songId)?.cover;
  if (cover) new Image().src = coverThumbUrl(cover);
  void loadEnvelope(up.songId);
  void loadSongById(up.songId).then((full) => {
    if (!full || run?.upcoming?.songId !== up.songId || !isEndless()) return;
    const src = audioSources(full);
    player.prepare([{ ogg: src.ogg, m4a: src.m4a, at: up.start }]);
  });
}

function advanceEndless(): void {
  if (!run) return;
  if (runOver(run)) {
    run = newRun(runFilter, currentPool(), Math.random, run);
  } else {
    run = nextSong(run, currentPool());
  }
  saveRun(run);
  renderRunBar();
  // Next song / New run is a click, so the browser lets the next clip start on its own.
  if (run) void showRunSong(true).then(() => $('sg-input').focus());
}

function renderRunBar(): void {
  const score = run ? runScore(run) : 0;
  $('sg-run-score').textContent = String(score);
  // A run past the saved best is the best already, before it's over and saved.
  $('sg-run-best').textContent = String(Math.max(score, loadBest(runFilter)));
  document.querySelectorAll<HTMLElement>('#sg-groups button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === runFilter.group)));
  document.querySelectorAll<HTMLElement>('#sg-kinds button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === runFilter.kind)));
  document.querySelectorAll<HTMLElement>('#sg-lengths button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.length) === runFilter.length)));
  renderUnits();
}

/** One spelling per unit, whichever list names it: "A·ZU·NA" and "a-zu-na" are both "azuna". */
const unitKey = (name: string): string => normalize(name).replace(/ /g, '');

const unitsActive = () => runFilter.group !== 'all' && (runFilter.units.i.length > 0 || runFilter.units.e.length > 0);

/** The unit that sings a song: its subunit, a unit its singers make up, the full group ('group'), or null (a solo, a duet, a trio, a class year). */
function unitOf(s: GuessSong): string | null {
  if (s.subunit && s.subunit !== s.group && !/years$/i.test(s.subunit)) return unitKey(menuSectionLabel(s.group, s.subunit));
  const who = s.singers ?? [];
  if (!who.length) return null;
  const label = labelForAns(s.group, who);
  if (label && /years$/i.test(label)) return null;
  if (label && label !== groupLabel(s.group)) return unitKey(label);
  // The whole group as it was then: rosters grew, so a full-group song from an earlier year has fewer singers than today's group.
  return label || who.length >= 4 ? 'group' : null;
}

/** The unit chips for the picked group: its units that sing at least one song, and the full group. */
function renderUnits(): void {
  const box = $('sg-units');
  const group = runFilter.group;
  const inGroup = group === 'all' ? [] : songs.filter((s) => topGroup(s.group) === group);
  const found = new Set(inGroup.map((s) => unitBySong.get(s.id)).filter((u): u is string => !!u));
  const names = new Map<string, string>();
  for (const g of [group, ...getAllGroups().filter((g) => g.parent === group).map((g) => g.slug)]) {
    for (const u of getGroup(g)?.subunits ?? []) if (found.has(unitKey(u.name))) names.set(unitKey(u.name), u.name);
  }
  if (found.has('group')) names.set('group', `All of ${groupLabel(group)}`);
  box.hidden = names.size === 0;
  if (box.hidden) return;
  const chip = (label: string, title: string, onClick: () => void, state: 'on' | 'off' | 'out') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sg-chip sg-unit';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-pressed', String(state === 'on'));
    b.classList.toggle('sg-out', state === 'out');
    if (state === 'out') b.setAttribute('aria-label', `${label}, left out`);
    b.addEventListener('click', onClick);
    return b;
  };
  const { i, e } = runFilter.units;
  box.replaceChildren(
    chip('Every unit', 'Every song of the group', () => setRunFilter({ units: NO_UNITS }), unitsActive() ? 'off' : 'on'),
    ...[...names].map(([key, label]) => chip(label, 'Tap: only these, again: leave out, again: clear',
      () => setRunFilter({ units: cycleUnit(runFilter.units, key) }), i.includes(key) ? 'on' : e.includes(key) ? 'out' : 'off')),
  );
}

function loadRunFilter(): RunSettings {
  try {
    const raw = JSON.parse(getStorage(RUN_FILTER_KEY) ?? '{}') as Partial<RunSettings>;
    const u = raw.units;
    const units = u && Array.isArray(u.i) && Array.isArray(u.e) ? { i: u.i, e: u.e } : NO_UNITS;
    return { kind: parseKind(raw.kind ?? null), group: typeof raw.group === 'string' ? raw.group : 'all', length: parseLength(raw.length), units };
  } catch { return { kind: 'intro', group: 'all', length: 10, units: NO_UNITS }; }
}

function setRunFilter(change: Partial<RunSettings>): void {
  const next = { ...runFilter, ...change };
  // A unit filter belongs to its group.
  if (change.group && change.group !== runFilter.group) next.units = NO_UNITS;
  if (sameSettings(next, runFilter)) return;
  // Leaving a run part way still counts it toward the best.
  if (run) recordBest(run, runScore(run));
  runFilter = next;
  setStorage(RUN_FILTER_KEY, JSON.stringify(next));
  run = null;
  void openEndless();
}

// ─── Drawing the board ──────────────────────────────────────────

function render(justEnded: boolean): void {
  const b = board!;
  const status = roundStatus(b.round);
  const answerGroup = topGroup(b.song.group);

  $('sg-tries').replaceChildren(...Array.from({ length: MAX_ATTEMPTS }, (_, i) => {
    const li = document.createElement('li');
    const id = b.round.guesses[i];
    if (!id) {
      const gaveUp = b.round.gaveUp && i === b.round.guesses.length;
      li.className = `sg-try sg-empty${gaveUp ? ' sg-gaveup' : ''}`;
      li.textContent = gaveUp ? 'Gave up' : `Try ${i + 1}`;
      return li;
    }
    const guess = byId.get(id);
    const hit = gradeGuess(b.song.id, id) === 'hit';
    const close = !hit && !!guess && topGroup(guess.group) === answerGroup;
    li.className = `sg-try ${hit ? 'sg-hit' : close ? 'sg-close' : 'sg-miss'}`;
    const thumb = document.createElement('img');
    thumb.className = 'sg-thumb';
    thumb.alt = '';
    thumb.width = thumb.height = 40;
    thumb.loading = 'lazy';
    // Both the thumbnail and the full cover missing would leave a broken icon.
    let fails = 0;
    thumb.addEventListener('error', () => { if (++fails >= 2) thumb.hidden = true; });
    if (guess?.cover) setCoverSrc(thumb, guess.cover);
    else thumb.hidden = true;
    const words = document.createElement('span');
    words.className = 'sg-try-words';
    const name = document.createElement('span');
    name.className = 'sg-try-name';
    name.textContent = guess?.name ?? id;
    const sub = document.createElement('span');
    sub.className = 'sg-try-sub';
    sub.textContent = guess ? singers(guess) : '';
    words.append(name, sub);
    const badge = document.createElement('span');
    badge.className = 'sg-badge';
    badge.textContent = hit ? 'Correct' : close ? 'Same group' : 'Wrong';
    li.append(thumb, words, badge);
    return li;
  }));

  const over = status !== 'playing';
  $<HTMLFormElement>('sg-form').hidden = over;
  $('sg-result').hidden = !over;
  if (over) showAnswer(b, status, justEnded);
}

function showAnswer(b: Board, status: RoundStatus, animate: boolean): void {
  const endless = b.tab === 'endless';
  const lost = endless && status === 'lost';
  const tries = b.round.guesses.length;
  let verdict: string;
  if (endless && status === 'won') verdict = `Named it${tries === 1 ? ' first try' : ''}. ${runScore(run!)} in a row.`;
  else if (lost) {
    const score = runScore(run!);
    const best = loadBest(run!);
    verdict = score === 0 ? 'That one got away. It was:'
      : `Run over: ${score} in a row.${score > best ? ' A new best!' : ` Best ${best}.`} It was:`;
  } else verdict = status === 'won' ? (tries === 1 ? 'First try!' : `Got it in ${tries} of ${MAX_ATTEMPTS}.`) : 'Not this time. It was:';
  $('sg-verdict').textContent = verdict;
  $('sg-song').textContent = b.song.name;
  $('sg-song-jp').textContent = b.song.name_jp ?? '';
  $('sg-group').textContent = [singers(b.song), b.song.album].filter(Boolean).join(' · ');
  $<HTMLAnchorElement>('sg-open').href = `play.html#${b.song.id}`;
  $('sg-again').hidden = !endless;
  $('sg-again').textContent = lost ? 'New run' : 'Next song';
  $('sg-share').hidden = endless && !lost;
  $('sg-show-stats').hidden = endless;
  const cover = $<HTMLImageElement>('sg-cover');
  cover.hidden = !b.song.cover;
  if (b.song.cover) {
    // Thumbnail, then the full cover; if both are missing the box would show a broken icon.
    cover.dataset.fails = '0';
    setCoverSrc(cover, b.song.cover);
  }
  $('sg-copied').textContent = '';
  $('sg-won').replaceChildren();
  // Today's goes in the stats, which open by themselves; an older day's don't.
  if (endless || b.date !== currentDateEst()) void b.won?.then((won) => { if (won && board === b) $('sg-won').replaceChildren(won); });
  showDiscCover(b.song.cover ?? null, animate);
  tintPage(b.song.id);
  const result = $('sg-result');
  result.classList.remove('sg-reveal', 'sg-won');
  if (status === 'won') result.classList.add('sg-won');
  if (animate && !reducedMotion()) {
    void result.offsetWidth; // restart the animation on a board that's revealed twice in a row
    result.classList.add('sg-reveal');
  }
  if (animate && endless) setTimeout(() => $('sg-again').focus({ preventScroll: true }), 50);
}

/** Apply a change to the round, save it, redraw, and report the end of the round once. */
function update(next: RoundState): void {
  const b = board!;
  if (next === b.round) return;
  // A daily first played after its day is an archive play.
  if (b.tab !== 'endless' && b.date < currentDateEst() && b.round.guesses.length === 0 && !b.round.gaveUp) next = { ...next, archive: true };
  const before = roundStatus(b.round);
  b.round = next;
  if (b.tab === 'endless') {
    run = { ...run!, round: next };
    saveRun(run);
  } else {
    saveRound(b.kind, b.date, next);
  }
  const after = roundStatus(next);
  if (before === 'playing' && after === 'won') {
    if (b.tab === 'endless') {
      // The best is only saved once the run is over, so five in a row is noted as it happens.
      addMarks([`utadle:${b.song.group}`, ...(runScore(run!) >= 5 ? [`five:${run!.group}`] : [])]);
    }
    b.won = startWin(b);
  }
  render(before === 'playing' && after !== 'playing');
  renderStreak();
  if (before === 'playing' && after !== 'playing') {
    // The answer is out, so the song plays on past the clip instead of cutting off.
    clipStop = null;
    announce(after === 'won' ? `Correct: ${b.song.name}` : `The song was ${b.song.name}`);
    finishRound(b, after);
  } else if (after === 'playing') {
    const last = next.guesses[next.guesses.length - 1];
    const lastRow = $('sg-tries').children[next.guesses.length - 1] as HTMLElement | undefined;
    if (lastRow) shake(lastRow);
    const close = byId.get(last) && topGroup(byId.get(last)!.group) === topGroup(b.song.group);
    const left = MAX_ATTEMPTS - next.guesses.length;
    announce(`Wrong${close ? ', but the same group' : ''}. ${left} ${left === 1 ? 'try' : 'tries'} left`);
  }
}

// ─── Clip ───────────────────────────────────────────────────────

/** The disc's label: "?" while the round is on, the song's cover once it's revealed (turning over when `turn`). */
function showDiscCover(cover: string | null, turn: boolean): void {
  const disc = $('sg-play');
  const label = $('sg-disc-label');
  label.style.setProperty('--cover', cover ? `url("${coverThumbUrl(cover)}")` : 'none');
  disc.classList.toggle('sg-revealed', !!cover);
  label.classList.remove('sg-turn');
  if (cover && turn && !reducedMotion()) { void label.offsetWidth; label.classList.add('sg-turn'); }
}

function setPlaying(on: boolean): void {
  const btn = $('sg-play');
  btn.setAttribute('aria-label', on ? 'Pause the clip' : 'Play the clip');
  btn.classList.toggle('sg-playing', on);
  strip?.playing(on);
}

function togglePlay(): void {
  if (!board) return;
  if (player.isPlaying()) { player.pause(); clipStop = null; setPlaying(false); return; }
  playFrom(board.start);
}

/** Play from `time`, stopping at the clip's end while the round is on; a finished round plays the song on. */
function playFrom(time: number): void {
  if (!board) return;
  clipStop = roundStatus(board.round) === 'playing' ? board.start + board.clip : null;
  player.play(time);
  setPlaying(true);
  showProgress(time);
}

/** The strip was pressed, dragged or stepped to this point of the clip. */
function scrubTo(fraction: number): void {
  if (board) playFrom(board.start + fraction * board.clip);
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function showProgress(time: number): void {
  if (!board) return;
  const clip = board.clip;
  const into = Math.min(clip, Math.max(0, time - board.start));
  strip.progress(into / clip);
  // Past the clip (the round is over and the song plays on), the clock shows the song's own time.
  // The song's length would be a clue, so it only shows once the answer is out.
  $('sg-time').textContent = roundStatus(board.round) !== 'playing' && time - board.start > clip
    ? `${clock(time)} / ${clock(player.getDuration())}`
    : `0:${String(Math.floor(into)).padStart(2, '0')} / 0:${String(clip).padStart(2, '0')}`;
}

/** Space plays and pauses the clip, and Enter goes on to the next endless song, when no field has focus. */
function onKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement;
  if (t.closest('input, textarea, select, button, a, dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'Enter' && isEndless() && !$('sg-result').hidden) { e.preventDefault(); advanceEndless(); }
}

// ─── Tabs, filters and countdown ────────────────────────────────

function buildTabs(): void {
  const tabs = $('sg-tabs');
  for (const { tab, label, sub } of TABS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.tab = tab;
    b.title = tab === 'endless' ? 'Songs back to back until one gets away' : KINDS.find((k) => k.kind === tab)!.blurb;
    const big = document.createElement('span');
    big.className = 'sg-tab-label';
    big.textContent = label;
    const small = document.createElement('span');
    small.className = 'sg-tab-sub';
    small.textContent = sub;
    b.append(big, small);
    b.addEventListener('click', () => void (tab === 'endless' ? openEndless() : openDaily(tab, currentDateEst())));
    tabs.append(b);
  }
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const all = [...tabs.querySelectorAll<HTMLElement>('[role=tab]')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const to = all[(at + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
    to.focus();
    to.click();
  });
}

function buildRunFilters(): void {
  const groups = $('sg-groups');
  const chip = (slug: string, name: string, icon?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sg-chip';
    b.dataset.group = slug;
    b.title = slug === 'all' ? 'Every group' : name;
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = name;
      b.append(img);
    } else b.textContent = name;
    b.addEventListener('click', () => setRunFilter({ group: slug }));
    return b;
  };
  const shownGroups = menuGroups().filter((g) => songs.some((s) => topGroup(s.group) === g.slug));
  groups.replaceChildren(chip('all', 'All'), ...shownGroups.map((g) => chip(g.slug, g.name, g.icon)));
  if (runFilter.group !== 'all' && !shownGroups.some((g) => g.slug === runFilter.group)) runFilter = { ...runFilter, group: 'all' };

  $('sg-kinds').replaceChildren(...KINDS.map(({ kind, label, blurb }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.kind = kind;
    b.title = blurb;
    b.textContent = label;
    b.addEventListener('click', () => setRunFilter({ kind }));
    return b;
  }));
  $('sg-lengths').replaceChildren(...CLIP_LENGTHS.map(({ seconds, label, blurb }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.length = String(seconds);
    b.title = blurb;
    b.textContent = label;
    b.addEventListener('click', () => setRunFilter({ length: seconds }));
    return b;
  }));
  renderRunBar();
}

function tick(): void {
  $('sg-countdown').textContent = formatHms(msUntilNextEstMidnight());
  if (!board || isEndless()) return;
  const today = currentDateEst();
  const pinned = !$('sg-today').hidden;
  const move = rolloverFor({ shown: board.date, today, pinned, guessed: board.round.guesses.length > 0 });
  if (move === 'roll') void openDaily(board.kind, today);
}

// ─── Stats and how to play ──────────────────────────────────────

function showStats(animate: boolean): void {
  if (!board || isEndless()) return;
  const b = board;
  const today = currentDateEst();
  const status = roundStatus(b.round);
  const label = KINDS.find((k) => k.kind === b.kind)!.label;
  openStatsModal({
    title: `${GAME_NAME} · ${label}`,
    stats: dailyStats(b.kind, today),
    outcome: status === 'won' ? b.round.guesses.length : status === 'lost' ? 'X' : null,
    showCountdown: b.date === today,
    animate,
    won: b.date === today ? b.won : undefined,
    onShare: status === 'playing' ? undefined : (btn) => void share().then((said) => { if (said) btn.textContent = said.startsWith('Copied') ? 'Copied' : 'Copy failed'; }),
    onPractice: () => void openEndless(),
    practiceLabel: 'Keep playing (Endless)',
    crossLink: { text: "Who sings it? Play today's Bubudle", href: 'bubudle.html?mode=daily' },
  });
}

function openHowTo(): void {
  const d = $<HTMLDialogElement>('sg-howto');
  if (!d.open) d.showModal();
}

function wireHowTo(): void {
  const d = $<HTMLDialogElement>('sg-howto');
  $('sg-help').addEventListener('click', openHowTo);
  d.addEventListener('close', () => setStorage(HOWTO_KEY, '1'));
  d.querySelectorAll('.sg-dialog-x, .sg-dialog-ok').forEach((b) => b.addEventListener('click', () => d.close()));
  // A press on the backdrop lands on the dialog itself.
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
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
  // Endless with a group picked only asks that group's songs, so only those are offered.
  const offered = isEndless() ? currentPool() : songs;
  shown = searchGuesses(offered, query, fieldCache).filter((s) => !made.includes(s.id));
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
    none.textContent = 'No song matches that in the game';
    list.append(none);
  }
}

function mark(i: number): void {
  active = i;
  shown.forEach((_, n) => $(`sg-opt-${n}`).setAttribute('aria-selected', String(n === i)));
  const input = $('sg-input');
  if (i >= 0) {
    input.setAttribute('aria-activedescendant', `sg-opt-${i}`);
    // The list scrolls; keep the highlighted song in view as the arrows move it.
    $(`sg-opt-${i}`).scrollIntoView({ block: 'nearest' });
  } else input.removeAttribute('aria-activedescendant');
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

/** Shares the result, or copies it; says what happened when it was copied. */
async function share(): Promise<string | null> {
  if (!board) return null;
  const page = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${GAME_PAGE}`;
  let text: string;
  if (board.tab === 'endless') {
    if (!run) return null;
    const kind = KINDS.find((k) => k.kind === run!.kind)!.label + (run.length !== CLIP_SECONDS ? ` · ${run.length} s` : '');
    const units = run.group !== 'all' && (run.units.i.length || run.units.e.length) ? ' · some units' : '';
    text = buildRunShareText(run, { kind, group: (run.group === 'all' ? 'All groups' : groupLabel(run.group)) + units }, `${page}?mode=endless`, loadBest(run));
  } else {
    const today = currentDateEst();
    text = buildShareText({
      kind: board.kind, date: board.date, round: board.round,
      url: `${page}?daily=${board.kind}${board.date === today ? '' : `&date=${board.date}`}`,
      streak: roundStatus(board.round) === 'won' && board.date === today ? dailyStats(board.kind, today).currentStreak : undefined,
    });
  }
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text }); return null; } catch (e) { if ((e as Error).name === 'AbortError') return null; }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'Copied to the clipboard';
  } catch {
    return 'Could not copy the result';
  }
}
