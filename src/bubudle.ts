import { Song, Slot, SlotState, MappingEntry, GroupName, MEMBER_MAPPING } from './types';
import { loadIndex, loadSongById, loadBubudlePool } from './config';
import { state, initGameState, loadSong, audioSources, checkSlot, toggleChoice, toggleReveal, getSongTitle, getActivePool, setActivePool, getGroupColors } from './game';
import { FaceInfo, portraitFolders, portraitUrls, decorateMemberButton, decorateShortcutButton } from './bubudle-faces';
import { initThemeToggle } from './ui-about';
import { switchTheme, buildSlotSkeleton } from './ui';
import { initKofi } from './kofi';
import { buildMenu, releaseSearchFocus, toggleMenu } from './ui-menu';
import { setPressed } from './a11y';
import { shortcutAllowed } from './shortcuts';
import { keyOfSinger, singerOfKey } from './singer-keys';
import { hasGroup, getGroup, isExcludedFrom, parentGroupOf } from './groups';
import * as player from './player';
import { getStorage, setStorage } from './storage';
import { announce, showNotice, AUDIO_FAILED } from './notice';
import {
  MEMBER_NICKNAMES,
  SHORTCUT_GROUPS,
  MEMBER_COLUMNS,
  HINT_SUBUNITS,
  HINT_YEARS,
  BubudleDifficulty,
  ShortcutGroup,
  SongDifficulty,
  parseBubudleDiff,
  parseSongDiff,
} from './bubudle-config';
import { eligibleCandidates as filterEligible, CandidateFilters, PoolCandidate, poolCandidates, resolvePoolLine } from './candidate-pool';
import type { PoolSong, SongLine } from './bubudle-lines';
import { bubudleGridLayout, singingMembers } from './bubudle-grid';
import { appendToLog, renderLog, hasLogEntries } from './bubudle-log';
import {
  AppMode, DailyScope, dailyNeighbors,
  currentDateEst, msUntilNextEstMidnight, formatHms,
  loadDailyResult, saveDailyResult, resultFitsLine, loadOpenGuesses, saveOpenGuesses,
  rolloverFor, ARCHIVE_START, clampDailyDate, shiftDate, formatDailyDate, scopeKey,
} from './bubudle-daily';
import { trackDailyStart, trackDailyFinish, trackShare } from './events';
import { LineTraits, loadDailyManifest, pickDailyLine } from './bubudle-archive';
import { computeDailyStats, loadScopeResults } from './bubudle-stats';
import { openStatsModal } from './bubudle-stats-modal';
import { cutoutUrls, preloadArt, type CardSinger } from './bubudle-card';
import { revealBoard, shake, type RevealOutcome } from './bubudle-reveal';
import { karaokeReset, karaokeUpdate } from './bubudle-karaoke';
import { clearPenlights, penlightWave } from './penlights';
import { EASE, reducedMotion } from './motion';
import { ALBUM_KEY, parseAlbum } from './album-save';
import { startWin } from './win-start';
import { drawStage, markGroupTab, mountGroupTabs, mountStage, setClipProgress, type StageSinger } from './nx/bubudle-stage';
import { setWallWhenIdle } from './nx/cover-wall';
import { setGroupBase } from './nx/tint';
import { onUiMode, uiMode } from './ui-mode';
import { coverThumbUrl, setCoverSrc } from './thumbs';
import { lineKey } from './bubudle-rotation';
import { MAX_ATTEMPTS, classifyGuess, describeMarks, parseGuessKey, buildShareText, dailyShareUrl, modeFromUrl, type BubudleMode } from './bubudle-share';

const APP_MODE: AppMode = import.meta.env.VITE_APP_MODE === 'kpop' ? 'kpop' : 'anime';

/** A pool line with its song fetched: what a puzzle renders from. */
interface LyricCandidate extends SongLine {
  song: Song;
  allSingers: number[];
}

const CONTENT_BASE = (import.meta.env.VITE_CONTENT_BASE || import.meta.env.BASE_URL) as string;

/** Whether a collab song's singer is one of the parent group's own members. */
function inParentGroup(id: number): boolean {
  const parent = parentGroupOf(state.group);
  return !!parent && id in (MEMBER_MAPPING[parent] ?? {});
}

function portraitsFor(id: number): string[] {
  return portraitUrls(CONTENT_BASE, portraitFolders(state.group, parentGroupOf(state.group), bubudleGroup, inParentGroup(id)), id);
}

/** What they picked in the album for the singers to wear, once it's in. */
let wornBy: typeof import('./album').wornBy | null = null;

/** Only someone who has picked something loads the album, and never in the way of the board. */
function loadWorn(): void {
  const { girls, outfits } = parseAlbum(getStorage(ALBUM_KEY)).wear;
  wornBy = null;
  if (!Object.keys(girls).length && !Object.keys(outfits).length) return;
  const load = () => import('./album').then((m) => {
    m.loadAlbum();
    wornBy = m.wornBy;
    if (ended) syncStage(false);
  }, () => {});
  if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 3000 });
  else setTimeout(load, 1500);
}

/** The answer's singers as the stats dialog's cards: cutout, else portrait, else initial. */
function answerCards(c: LyricCandidate): CardSinger[] {
  const colors = getGroupColors(state.group);
  const worn = wornBy?.({ id: c.song.id, group: state.group, singers: songSingers }, c.ans) ?? [];
  return c.ans.map((id, i) => ({
    id,
    name: MEMBER_MAPPING[state.group]?.[id] ?? `#${id}`,
    color: colors[id],
    art: APP_MODE === 'kpop' ? [] : [worn[i], ...cutoutUrls(CONTENT_BASE, inParentGroup(id) ? parentGroupOf(state.group)! : state.group, id, dailyDate), ...portraitsFor(id)].filter((url): url is string => !!url),
  }));
}

/** How the round ended; null while it's still open. */
let ended: RevealOutcome | null = null;

const stageSinger = (id: number): StageSinger => ({
  id,
  name: MEMBER_MAPPING[state.group]?.[id] ?? `#${id}`,
  color: getGroupColors(state.group)[id],
  faces: APP_MODE === 'kpop' ? [] : portraitsFor(id),
});

/** The hint lines are the record of what has been given away so far. */
function hintText(id: string): string {
  const el = document.getElementById(id);
  return el?.classList.contains('revealed') ? el.querySelector('.hint-value')?.textContent ?? '' : '';
}

/** Redraw the new look from the round. `animate` when a move just led here. */
function syncStage(animate: boolean): void {
  if (!current) { drawStage(null, false); return; }
  const c = current;
  const song = hintText('bubudle-hint-song');
  drawStage({
    key: `${candidateKey(c)} ${loadSeq}`,
    hints: {
      clip: hintText('bubudle-hint-clip'),
      // Infinite's easier settings narrow the board before any guess. The greyed
      // singers show that; the obi is for what a miss has earned.
      singers: wrongCount >= 2 ? hintText('bubudle-hint-narrow') : '',
      song,
      theme: hintText('bubudle-hint-theme'),
    },
    tries: previousGuesses.map((key) => {
      const ids = parseGuessKey(key);
      const marks = classifyGuess(ids, c.ans, songSingers);
      return { singers: ids.map(stageSinger), marks, label: describeMarks(memberNames(c.song, ids), marks) };
    }),
    song: song ? { id: c.song.id, href: `play.html#${c.song.id}`, cover: c.song.cover ? coverThumbUrl(c.song.cover) : undefined } : null,
    answer: ended ? {
      outcome: ended,
      singers: c.ans.map(stageSinger),
      cutouts: answerCards(c).map((s) => s.art.filter((u) => u.includes('/cutouts/'))),
    } : null,
  }, animate);
}

function createBubudleSlot(slot: Slot, singers: number[]): HTMLElement {
  const singerSet = new Set(singers);

  // Groups without a hand-authored MEMBER_COLUMNS layout use the same
  // registry-driven skeleton the play page uses (dynamic grid of members
  // + subunit buttons). This avoids Bootstrap push/pull overlap when there
  // are no interleaved shortcut columns (e.g. K-pop groups).
  if (!MEMBER_COLUMNS[bubudleGroup]) {
    const el = buildSlotSkeleton(bubudleGroup);
    el.id = `slot${slot.id}`;
    el.dataset.diff = String(slot.diff);
    const hdr = el.querySelector<HTMLElement>('.slot-header');
    if (hdr) hdr.style.display = 'none';

    el.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
      const members = btn.dataset.value!.split(',').map(Number);
      const disabled = members.some(m => !singerSet.has(m));
      if (disabled) {
        btn.classList.add('disabled');
        btn.setAttribute('aria-disabled', 'true');
      } else {
        setPressed(btn, false);
        btn.addEventListener('click', () => toggleChoice(btn, slot));
      }
      btn.addEventListener('mouseup', () => btn.blur());
    });

    return el;
  }

  const el = document.createElement('div');
  el.className = 'row slot';
  el.id = `slot${slot.id}`;
  el.dataset.diff = String(slot.diff);

  // Header (hidden in bubudle, but needed for toggleReveal structure)
  const header = document.createElement('div');
  header.className = 'col-xs-12 col-md-2 slot-header';
  header.style.display = 'none';
  header.innerHTML = `
    <span class="label label-default timerange"></span>
    <span class="jump-button glyphicon glyphicon-play" title="Jump" aria-hidden="true"></span>
    <span class="check-slot-button glyphicon glyphicon-ok" aria-hidden="true" title="Check this line"></span>
    <span class="reveal-button glyphicon glyphicon-search" title="Reveal answer" aria-hidden="true"></span>
    <span class="reveal-off-button glyphicon glyphicon-search" title="Unreveal" aria-hidden="true" style="display:none"></span>
    <span class="show-lyrics glyphicon glyphicon-question-sign" aria-hidden="true"></span>`;
  el.appendChild(header);

  // Body with member buttons
  const body = document.createElement('div');
  body.className = 'col-xs-12 col-md-10 slot-body';
  const row = document.createElement('div');
  row.className = 'row';
  body.appendChild(row);
  el.appendChild(body);

  const layout = bubudleGridLayout(bubudleGroup, singers, Object.keys(MEMBER_MAPPING[bubudleGroup] ?? {}).map(Number));
  const hasSubunits = layout.hasSubunits;
  const memberMapping = MEMBER_MAPPING[state.group] ?? MEMBER_MAPPING[bubudleGroup];

  const colors = getGroupColors(state.group);
  const faceFor = (id: number): FaceInfo => ({
    name: memberMapping[id] ?? `#${id}`,
    color: colors[id],
    urls: portraitsFor(id),
  });

  function makeBtn(value: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.dataset.value = value;
    return btn;
  }

  function memberBtn(id: number): HTMLButtonElement {
    const btn = makeBtn(String(id));
    decorateMemberButton(btn, faceFor(id), (MEMBER_NICKNAMES[bubudleGroup] ?? {})[id]);
    return btn;
  }

  function shortcutBtn(g: ShortcutGroup): HTMLButtonElement {
    const btn = makeBtn(g.members.join(','));
    decorateShortcutButton(btn, g.label, g.members.map(faceFor));
    return btn;
  }

  function makeCol(classes: string, buttons: HTMLButtonElement[]): HTMLElement {
    const col = document.createElement('div');
    col.className = classes;
    for (const btn of buttons) col.appendChild(btn);
    return col;
  }

  // Member columns (3 cols of individual members)
  const memberCols = layout.memberCols.map(ids => ids.map(memberBtn));

  // Extras (guests) go in whichever shortcut column has room. Built by a
  // function, not cloned, because the mobile row needs its own copies and a
  // cloned <img> would lose its portrait fallback handler.
  const leftShortcutsWithExtras = (): HTMLButtonElement[] => {
    const shortcuts = layout.leftShortcuts.map(shortcutBtn);
    const extras = layout.extras.map(memberBtn);
    return hasSubunits ? [...shortcuts, ...extras] : [...extras, ...shortcuts];
  };
  const leftShortcutBtns = leftShortcutsWithExtras();
  const rightShortcutBtns = layout.rightShortcuts.map(shortcutBtn);

  // Build layout: col1 | shortcutsLeft | col2 | shortcutsRight | col3.
  // With shortcut cols: 3 member cols at col-sm-2 + 2 shortcut cols at col-sm-2
  // = 10/12 grid width. Pulls on cols 1 and 2 slide them past the inserted
  // shortcut cols so visual order stays members-shortcuts-members-shortcuts-members.
  // Without shortcut cols (e.g. liella): widen member cols to col-sm-3 so the row
  // still fills 10/12 and stays centered, and drop the pulls (nothing to slide past).
  const hasShortcutCols = leftShortcutBtns.length > 0 || rightShortcutBtns.length > 0;
  const memberW = hasShortcutCols ? 'col-sm-2' : 'col-sm-3';
  const col1Pull = leftShortcutBtns.length > 0 ? ' col-sm-pull-2' : '';
  const col2Pull = (leftShortcutBtns.length > 0 ? 2 : 0) + (rightShortcutBtns.length > 0 ? 2 : 0);
  const col2PullCls = col2Pull > 0 ? ` col-sm-pull-${col2Pull}` : '';
  row.appendChild(makeCol(`col-xs-4 col-sm-offset-1 ${memberW} btn-group-vertical`, memberCols[0]));
  if (leftShortcutBtns.length > 0) {
    row.appendChild(makeCol('hidden-xs col-sm-push-4 col-sm-2 btn-group-vertical', leftShortcutBtns));
  }
  row.appendChild(makeCol(`col-xs-4${col1Pull} ${memberW} btn-group-vertical`, memberCols[1]));
  if (rightShortcutBtns.length > 0) {
    row.appendChild(makeCol('hidden-xs col-sm-push-2 col-sm-2 btn-group-vertical', rightShortcutBtns));
  }
  row.appendChild(makeCol(`col-xs-4${col2PullCls} ${memberW} btn-group-vertical`, memberCols[2]));

  // Mobile-only row: shortcuts laid out horizontally below the member grid.
  // Desktop uses the hidden-xs shortcut cols above; xs swaps to this block.
  const leftBtnsMobile = leftShortcutBtns.length > 0 ? leftShortcutsWithExtras() : [];
  const rightBtnsMobile = layout.rightShortcuts.map(shortcutBtn);
  if (leftBtnsMobile.length + rightBtnsMobile.length > 0) {
    const mobileRow = document.createElement('div');
    mobileRow.className = 'row visible-xs-block bubudle-mobile-shortcuts';
    if (leftBtnsMobile.length > 0) {
      mobileRow.appendChild(makeCol('col-xs-12 bubudle-mobile-shortcut-group', leftBtnsMobile));
    }
    if (rightBtnsMobile.length > 0) {
      mobileRow.appendChild(makeCol('col-xs-12 bubudle-mobile-shortcut-group', rightBtnsMobile));
    }
    body.appendChild(mobileRow);
  }

  // Bind click handlers + disable non-singers
  el.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    const members = btn.dataset.value!.split(',').map(Number);
    const disabled = members.some(m => !singerSet.has(m));
    if (disabled) {
      btn.classList.add('disabled');
      btn.setAttribute('aria-disabled', 'true');
    } else {
      setPressed(btn, false);
      btn.addEventListener('click', () => toggleChoice(btn, slot));
    }
    btn.addEventListener('mouseup', () => btn.blur());
  });

  // Bind reveal buttons
  el.querySelector('.reveal-button')!.addEventListener('click', () => toggleReveal(slot, true));
  const revealOffBtn = el.querySelector<HTMLElement>('.reveal-off-button')!;
  revealOffBtn.addEventListener('click', () => toggleReveal(slot, false));

  return el;
}

let bubudleGroup: GroupName = 'aqours';
let candidates: PoolCandidate[] = [];
let current: LyricCandidate | null = null;
let recentHistory: Set<string> = new Set();
let checked = false;
let streak = 0;
let currentSlot: Slot | null = null;
let clipEnd: number | null = null;
let wrongCount = 0;
let previousGuesses: string[] = [];
let clipRange: [number, number] = [0, 0];
let songSingers: number[] = [];
let dailyResultCorrect: boolean | null = null;

let bubudleDiff: BubudleDifficulty = 'normal';

let songDiff: SongDifficulty = 'all';

let subunitInclude: string[] = [];
let subunitExclude: string[] = [];

let bubudleMode: BubudleMode = 'infinite';
let dailyScope: DailyScope = { kind: 'group', group: 'aqours' };
/** The daily being shown. Equal to today except while browsing the archive. */
let dailyDate: string = currentDateEst();
/** That day's line is pinned to a song/timestamp the library no longer has. */
let dailyUnavailable = false;
let infiniteAll = false;
let poolSongs: PoolSong[] = [];
let menuCovers: { menu: GroupName; cover: string }[] = [];
let countdownTimer: number | null = null;
let lastInfiniteGroup: GroupName = 'aqours';

/** Groups intentionally excluded from Bubudle (still playable via play.html). */
function isExcluded(group: string | undefined): boolean {
  return isExcludedFrom(group, 'bubudle');
}

function isAllScope(): boolean {
  return bubudleMode === 'daily' ? dailyScope.kind === 'mode' : infiniteAll;
}

/** The sidebar's group buttons Bubudle can play: this mode's groups, minus exclusions. */
function playableGroupButtons(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.group-button[data-value]')]
    .filter((gb) => hasGroup(gb.dataset.value!) && !isExcluded(gb.dataset.value));
}

/** Every daily there is: one per playable group, plus the whole-mode one. */
function allDailyScopes(): DailyScope[] {
  return [
    ...playableGroupButtons().map((gb): DailyScope => ({ kind: 'group', group: gb.dataset.value as GroupName })),
    { kind: 'mode', mode: APP_MODE },
  ];
}

function populateAllButton(): void {
  const btn = document.getElementById('bubudle-all-group-button');
  if (!btn) return;
  const sources: string[] = [];
  playableGroupButtons().forEach((gb) => {
    const img = gb.querySelector<HTMLImageElement>('img.group-icon');
    if (img?.src) sources.push(img.getAttribute('src')!);
  });
  if (sources.length === 0) return;
  btn.innerHTML = '';
  const grid = document.createElement('span');
  grid.className = 'group-button-all-grid';
  for (const src of sources) {
    const im = document.createElement('img');
    im.className = 'group-icon-mini';
    im.src = src;
    im.alt = '';
    grid.appendChild(im);
  }
  btn.appendChild(grid);
}

// A shared/bookmarked daily link can pin the scope via ?daily=<group> (e.g.
// ?mode=daily&daily=nijigasaki) or ?daily=all for the whole-mode daily. This
// takes precedence over the visitor's saved scope so the link lands on exactly
// the daily it advertises.
function readDailyScopeFromUrl(): DailyScope | null {
  const param = new URLSearchParams(location.search).get('daily');
  if (!param) return null;
  if (param === 'all') return { kind: 'mode', mode: APP_MODE };
  if (hasGroup(param) && !isExcluded(param)) return { kind: 'group', group: param as GroupName };
  return null;
}

function loadDailyScope(): DailyScope {
  const fromUrl = readDailyScopeFromUrl();
  if (fromUrl) return fromUrl;
  const raw = getStorage('bubudle-daily-scope');
  if (!raw) return { kind: 'group', group: bubudleGroup };
  if (raw.startsWith('mode:')) {
    const mode = raw.slice(5);
    if (mode === 'anime' || mode === 'kpop') return { kind: 'mode', mode };
  }
  if (raw.startsWith('group:')) return { kind: 'group', group: raw.slice(6) };
  return { kind: 'group', group: bubudleGroup };
}

function saveDailyScope(): void {
  const key = dailyScope.kind === 'mode' ? `mode:${dailyScope.mode}` : `group:${dailyScope.group}`;
  setStorage('bubudle-daily-scope', key);
}

// ?date=YYYY-MM-DD pins the archive to a past daily. Deliberately not persisted
// to storage — the archive is somewhere you visit, not a mode you get stuck in.
function readDailyDateFromUrl(): string {
  const param = new URLSearchParams(location.search).get('date');
  return clampDailyDate(param, currentDateEst());
}

// Pinned is tracked explicitly rather than derived from `dailyDate !== today`,
// because at EST midnight today's date moves out from under us — and "the clock
// rolled over" must roll the daily forward, while "the visitor chose Aug 24"
// must not.
let archivePinned = false;

// Midnight passed on a daily the player had already guessed on. It still counts
// as that day's play, unlike an archive day, but it's no longer today's. The URL
// is left alone: a tab reopened the next morning should land on the new daily.
let heldOver = false;

function pinDailyDate(date: string): void {
  dailyDate = date;
  archivePinned = date !== currentDateEst();
  heldOver = false;
}

/** True while showing a past daily rather than today's. */
function isArchive(): boolean {
  return bubudleMode === 'daily' && archivePinned;
}

/** True while the daily on screen isn't today's, from the archive or held over midnight. */
function isPastDaily(): boolean {
  return isArchive() || (bubudleMode === 'daily' && heldOver);
}

export async function initBubudlePage(): Promise<void> {
  player.initPlayer({
    onTick(currentTime, _duration, _didSeek) {
      if (clipEnd !== null && currentTime >= clipEnd) {
        clipEnd = null;
        // Keep the paused element: it carries on buffering the track, so a
        // replay (the usual next move after a wrong guess) starts from memory
        // instead of reloading and re-seeking over the network.
        player.pause();
      }
      updateSeekSlider(currentTime);
      if (current) karaokeUpdate(currentTime, current.range, player.isPlaying());
    },
    onError: () => showNotice(AUDIO_FAILED),
  });

  initGameState();
  state.oneLineBoard = true;
  initBubudleDifficulty();
  initSongDifficulty();
  initProgressToggle();
  // The pool says which lines exist; a puzzle fetches just its own song.
  const [menuSongs, pool] = await Promise.all([loadIndex(), loadBubudlePool()]);
  if (menuSongs.length === 0) return;
  poolSongs = pool;
  menuCovers = menuSongs.flatMap((s) => s.cover && !s.hidden ? [{ menu: s.menu ?? s.group, cover: s.cover }] : []);
  onUiMode(dressPage);

  // Build sidebar menu (links go to play.html#song)
  buildMenu(menuSongs);
  releaseSearchFocus();
  bubudleGroup = state.group;

  // Hide excluded groups from the bubudle sidebar.
  document.querySelectorAll<HTMLElement>('.group-button[data-value]').forEach((btn) => {
    if (isExcluded(btn.dataset.value)) btn.style.display = 'none';
  });

  // If state.group landed on an excluded group (e.g. saved 'wug' from before), snap to first allowed group.
  if (isExcluded(bubudleGroup)) {
    const firstAllowed = Array.from(document.querySelectorAll<HTMLElement>('.group-button[data-value]'))
      .map(b => b.dataset.value!)
      .find(slug => hasGroup(slug) && !isExcluded(slug));
    if (firstAllowed) bubudleGroup = firstAllowed as GroupName;
  }
  loadSubunitFilter();
  applyGroupClass(bubudleGroup);
  toggleMenu(window.innerWidth >= 1200);
  initThemeToggle();
  initKofi();
  initVolume();
  initSeekSlider();

  populateAllButton();
  mountStage();
  mountGroupTabs([
    ...playableGroupButtons().map((gb) => ({
      slug: gb.dataset.value!,
      name: getGroup(gb.dataset.value!)?.name ?? gb.dataset.value!,
      icon: gb.querySelector('img')?.getAttribute('src') ?? '',
      press: () => gb.click(),
    })),
    { slug: '', name: 'All', icon: '', press: () => document.getElementById('bubudle-all-group-button')?.click() },
  ]);
  lastInfiniteGroup = bubudleGroup;
  infiniteAll = getStorage('bubudle-infinite-all') === '1';
  bubudleMode = readModeFromUrlOrStorage();
  dailyScope = loadDailyScope();
  if (dailyScope.kind === 'group' && isExcluded(dailyScope.group)) {
    dailyScope = { kind: 'group', group: bubudleGroup };
  }
  pinDailyDate(readDailyDateFromUrl());

  if (bubudleMode === 'infinite' && infiniteAll) {
    buildCandidatePoolAll(poolSongs);
  } else {
    buildCandidatePool(poolSongs);
  }
  rebuildSingerPicker();
  rebuildSubunitFilter();

  // Switch bubudle group when sidebar group button is clicked
  document.querySelectorAll<HTMLElement>('.group-button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.value;
      if (!value) return;   // 'All' button has no data-value; handled separately
      if (bubudleMode === 'daily') {
        dailyScope = { kind: 'group', group: value as GroupName };
        saveDailyScope();
        void loadDailyWithManifest();
      } else {
        infiniteAll = false;
        setStorage('bubudle-infinite-all', '');
        bubudleGroup = value as GroupName;
        lastInfiniteGroup = bubudleGroup;
        applyGroupClass(bubudleGroup);
        loadSubunitFilter();
        buildCandidatePool(poolSongs);
        rebuildSingerPicker();
        rebuildSubunitFilter();
        recentHistory.clear();
        applyModeUI();
        pickRandom(false, true);
      }
    });
  });

  document.querySelectorAll<HTMLElement>('.bubudle-mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode as BubudleMode));
  });

  document.getElementById('bubudle-all-group-button')?.addEventListener('click', () => {
    if (bubudleMode === 'daily') {
      dailyScope = { kind: 'mode', mode: APP_MODE };
      saveDailyScope();
      void loadDailyWithManifest();
    } else {
      infiniteAll = true;
      setStorage('bubudle-infinite-all', '1');
      buildCandidatePoolAll(poolSongs);
      rebuildSubunitFilter();
      recentHistory.clear();
      applyModeUI();
      pickRandom();
    }
  });

  streak = parseInt(getStorage('bubudle-streak') ?? '0', 10) || 0;
  updateStreak();

  // Bind controls
  document.getElementById('bubudle-check-bottom')!.addEventListener('click', checkAnswer);
  document.getElementById('bubudle-skip-bottom')!.addEventListener('click', skipAnswer);
  document.getElementById('bubudle-next-bottom')!.addEventListener('click', () => pickRandom());
  document.getElementById('bubudle-share')?.addEventListener('click', () => shareDailyResult());
  if (import.meta.env.VITE_APP_MODE !== 'kpop') {
    loadWorn();
    // Back from the album, or it's open in another tab.
    addEventListener('pageshow', (e) => { if (e.persisted) loadWorn(); });
    addEventListener('storage', (e) => { if (e.key === ALBUM_KEY) loadWorn(); });
  }
  document.getElementById('bubudle-daily-stats')?.addEventListener('click', () => showDailyStats());
  document.getElementById('bubudle-daily-prev')?.addEventListener('click', () => stepDailyDate(-1));
  document.getElementById('bubudle-daily-next')?.addEventListener('click', () => stepDailyDate(1));
  document.getElementById('bubudle-daily-today')?.addEventListener('click', goToTodaysDaily);
  const playBtn = document.getElementById('bubudle-play')!;
  playBtn.addEventListener('click', () => playClip());
  // A button left focused after a click would take the Enter meant for Check or
  // the Space meant for the clip. Keyboard focus is untouched.
  document.querySelectorAll<HTMLElement>('.main button').forEach((btn) => {
    btn.addEventListener('mouseup', () => btn.blur());
  });
  document.getElementById('bubudle-bad-timestamp')!.addEventListener('click', reportBadTimestamp);
  document.getElementById('bubudle-flag-diff')!.addEventListener('click', () => {
    const opts = document.getElementById('bubudle-diff-options')!;
    opts.style.display = opts.style.display === 'none' ? '' : 'none';
    document.getElementById('bubudle-singer-options')!.style.display = 'none';
  });
  document.querySelectorAll<HTMLElement>('.bubudle-diff-pick').forEach((btn) => {
    btn.addEventListener('click', () => flagDifficulty(parseInt(btn.dataset.diff!, 10)));
  });
  document.getElementById('bubudle-flag-singer')!.addEventListener('click', () => {
    const opts = document.getElementById('bubudle-singer-options')!;
    opts.style.display = opts.style.display === 'none' ? '' : 'none';
    document.getElementById('bubudle-diff-options')!.style.display = 'none';
  });
  document.getElementById('bubudle-singer-submit')!.addEventListener('click', flagSinger);
  document.getElementById('bubudle-singer-idk')!.addEventListener('click', flagSingerUnknown);

  document.addEventListener('keydown', (e) => {
    if (!shortcutAllowed(e)) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) playClip();
    } else if ((e.key === 'Enter' || e.key === 'c') && !e.repeat) {
      if (!checked) checkAnswer();
      else if (bubudleMode === 'infinite') pickRandom();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.repeat && bubudleMode === 'daily') {
      // A slider in use moves by these keys itself.
      if ((e.target as Element | null)?.matches?.('input[type=range]') || document.querySelector(':popover-open')) return;
      pressDayButton(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (singerOfKey(e.key) !== null && !e.repeat && !checked && !document.querySelector(':popover-open')) {
      // The same keys as the play page. A singer a hint took out has no working button.
      const btn = document.querySelector<HTMLElement>(`#slots:not([inert]) .slot-body button[data-value="${singerOfKey(e.key)}"]:not(.disabled)`);
      if (!btn) return;
      e.preventDefault();
      btn.click();
    }
  });

  // Timers barely run in a background tab, so a day can pass unnoticed there.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkRollover(); retryFailedDaily(); } });
  window.addEventListener('online', retryFailedDaily);

  applyModeUI();
  if (bubudleMode === 'daily') void loadDailyWithManifest();
  else pickRandom(true);

  if (hasLogEntries()) renderLog();
}

function applyGroupClass(group: GroupName): void {
  const html = document.documentElement;
  html.classList.remove('group-muse', 'group-aqours', 'group-wug', 'group-nijigasaki', 'group-liella');
  html.classList.add(`group-${group}`);
}

/** Which songs a scope draws from: one group's menu, or every playable group. */
function scopeIncludes(scope: DailyScope): (s: PoolSong) => boolean {
  return (s) => {
    const menu = (s.menu ?? s.group) as string;
    return !isExcluded(menu) && (scope.kind === 'mode' || menu === scope.group);
  };
}

function buildCandidatePool(songs: PoolSong[]): void {
  candidates = poolCandidates(songs, scopeIncludes({ kind: 'group', group: bubudleGroup }));
  updatePoolCount();
}

function buildCandidatePoolAll(songs: PoolSong[]): void {
  // The subunit filter belongs to one group and is hidden here; that group's
  // saved choice comes back with loadSubunitFilter.
  subunitInclude = [];
  subunitExclude = [];
  candidates = poolCandidates(songs, scopeIncludes({ kind: 'mode', mode: APP_MODE }));
  updatePoolCount();
}

const PICKER_EXTRA_MEMBERS: Partial<Record<GroupName, Record<number, string>>> = {
  aqours: { 10: 'Sarah', 11: 'Leah', 12: 'Miku' },
};

function rebuildSingerPicker(): void {
  const container = document.getElementById('bubudle-singer-options');
  if (!container) return;
  const submitBtn = document.getElementById('bubudle-singer-submit');
  container.querySelectorAll('.bubudle-singer-pick').forEach(b => b.remove());
  const mapping: Record<number, string> = {
    ...(MEMBER_MAPPING[bubudleGroup] ?? {}),
    ...(PICKER_EXTRA_MEMBERS[bubudleGroup] ?? {}),
  };
  for (const id of Object.keys(mapping).map(Number).sort((a, b) => a - b)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary btn-xs bubudle-singer-pick';
    btn.dataset.singer = String(id);
    btn.textContent = mapping[id];
    setPressed(btn, false);
    btn.addEventListener('click', () => setPressed(btn, !btn.classList.contains('active')));
    container.insertBefore(btn, submitBtn);
  }
}

function currentStorageKey(): string {
  const inc = subunitInclude.length > 0 ? [...subunitInclude].sort().join('|') : '';
  const exc = subunitExclude.length > 0 ? [...subunitExclude].sort().join('|') : '';
  return `bubudle-current-${bubudleGroup}-${bubudleDiff}-${songDiff}-${inc}-${exc}`;
}

function subunitStorageKey(): string {
  return `bubudle-subunits-${bubudleGroup}`;
}

function loadSubunitFilter(): void {
  subunitInclude = [];
  subunitExclude = [];
  const raw = getStorage(subunitStorageKey());
  if (!raw) return;
  const valid = new Set((SHORTCUT_GROUPS[bubudleGroup] ?? []).filter(g => g.subunit).map(g => g.members.join(',')));
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.i)) subunitInclude = parsed.i.filter((k: string) => valid.has(k));
    if (Array.isArray(parsed.e)) subunitExclude = parsed.e.filter((k: string) => valid.has(k));
  } catch { /* legacy/invalid — ignore */ }
}

function saveSubunitFilter(): void {
  if (subunitInclude.length === 0 && subunitExclude.length === 0) {
    setStorage(subunitStorageKey(), '');
  } else {
    setStorage(subunitStorageKey(), JSON.stringify({ i: subunitInclude, e: subunitExclude }));
  }
}

type SubunitState = 'off' | 'include' | 'exclude';

function subunitStateFor(key: string): SubunitState {
  if (subunitInclude.includes(key)) return 'include';
  if (subunitExclude.includes(key)) return 'exclude';
  return 'off';
}

function cycleSubunit(key: string): void {
  const s = subunitStateFor(key);
  subunitInclude = subunitInclude.filter(k => k !== key);
  subunitExclude = subunitExclude.filter(k => k !== key);
  if (s === 'off') subunitInclude.push(key);
  else if (s === 'include') subunitExclude.push(key);
  // 'exclude' → off (already removed)
}

function rebuildSubunitFilter(): void {
  const container = document.getElementById('bubudle-subunit-filter');
  if (!container) return;
  container.querySelectorAll('button').forEach(b => b.remove());

  const subunits = (SHORTCUT_GROUPS[bubudleGroup] ?? []).filter(g => g.subunit);
  if (subunits.length === 0) {
    container.style.display = 'none';
    return;
  }
  container.style.display = '';

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'btn btn-xs bubudle-diff-btn bubudle-subunit-btn';
  allBtn.textContent = 'All';
  allBtn.title = 'Clear subunit filter';
  setPressed(allBtn, subunitInclude.length === 0 && subunitExclude.length === 0);
  allBtn.addEventListener('click', () => {
    subunitInclude = [];
    subunitExclude = [];
    saveSubunitFilter();
    recentHistory.clear();
    rebuildSubunitFilter();
    pickRandom(false, true);
  });
  container.appendChild(allBtn);

  for (const g of subunits) {
    const key = g.members.join(',');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-xs bubudle-diff-btn bubudle-subunit-btn';
    btn.textContent = g.label;
    btn.title = 'Click: include, again: exclude, again: off';
    const state = subunitStateFor(key);
    setPressed(btn, state === 'include');
    btn.classList.toggle('excluded', state === 'exclude');
    if (state === 'exclude') btn.setAttribute('aria-label', `${g.label}, excluded`);
    btn.addEventListener('click', () => {
      cycleSubunit(key);
      saveSubunitFilter();
      recentHistory.clear();
      rebuildSubunitFilter();
      pickRandom(false, true);
    });
    container.appendChild(btn);
  }
}

function saveCurrent(c: LyricCandidate, answered = false): void {
  setStorage(currentStorageKey(), JSON.stringify({
    songId: c.song.id,
    lyric: c.lyric,
    range: c.range,
    answered,
  }));
}

// Matched on song + range (the line's identity everywhere else too): the pool
// doesn't carry lyric text, which was the third key before the pool existed.
function restoreCurrent(): { candidate: PoolCandidate; answered: boolean } | null {
  const raw = getStorage(currentStorageKey());
  if (!raw) return null;
  try {
    const { songId, range, answered } = JSON.parse(raw);
    const candidate = candidates.find(c =>
      c.song.id === songId && c.range[0] === range[0] && c.range[1] === range[1]
    );
    if (!candidate) return null;
    return { candidate, answered: !!answered };
  } catch { return null; }
}

function candidateKey(c: { song: { id: string }; range: readonly number[] }): string {
  return lineKey(c.song.id, c.range);
}

// Bumped by every puzzle load (and by anything that replaces the board), so a
// song fetch that resolves after the visitor has moved on is dropped.
let loadSeq = 0;

/** Retire the board on screen. The scope, date or mode has already moved on, so
 *  an answer to it would be saved to the wrong puzzle: it stays visible while
 *  the next one loads, but can't be played. */
// Daily has no Next to try again with, so a failed load retries by itself.
let dailyLoadFailed = false;
const RETRY_EVERY_TICKS = 30;

function retryFailedDaily(): void {
  if (dailyLoadFailed && bubudleMode === 'daily' && navigator.onLine) void loadDailyWithManifest();
}

function beginLoad(): () => boolean {
  const seq = ++loadSeq;
  current = null;
  currentSlot = null;
  checked = false;
  previousGuesses = [];
  dailyLoadFailed = false;
  clearPenlights();
  setBoardInert(true);
  return () => seq === loadSeq;
}

function setBoardInert(on: boolean): void {
  document.querySelectorAll('#slots, .bubudle-controls, .bubudle-flags, .bubudle-flag-options')
    .forEach((el) => el.toggleAttribute('inert', on));
}

/** Put a message where the board was. */
function showBoardMessage(html: string): void {
  beginLoad();
  setBoardInert(false);
  updateShareButton();
  drawStage(null, false);
  document.getElementById('slots')!.innerHTML = `<div class="text-center" style="padding:2em;opacity:0.6">${html}</div>`;
  document.getElementById('bubudle-lyric')!.textContent = '';
  document.getElementById('bubudle-lyric-jp')!.textContent = '';
  resetHints();
}

/** Fetch the song behind a pool line. Null if it can't be loaded or no longer has the line. */
async function fetchLine(pc: PoolCandidate): Promise<LyricCandidate | null> {
  const song = await loadSongById(pc.song.id);
  if (!song) return null;
  const line = resolvePoolLine(song, pc);
  return line ? { ...line, song } : null;
}

function showLoadFailed(): void {
  showBoardMessage("Couldn't load this line. Check your connection and try again.");
  document.getElementById('bubudle-check-bottom')!.style.display = 'none';
  document.getElementById('bubudle-next-bottom')!.style.display = bubudleMode === 'daily' ? 'none' : '';
  announce("Couldn't load this line. Check your connection and try again.");
}

function eligibleCandidates(): PoolCandidate[] {
  return filterEligible(candidates, {
    clipDiff: bubudleDiff,
    songDiff,
    subunitInclude,
    subunitExclude,
  });
}

// Infinite picks the following puzzle as soon as one renders and fetches its
// song, so Next doesn't wait on the network. Used only if it's still eligible
// and unplayed when Next comes; otherwise a fresh pick is drawn.
let upNext: PoolCandidate | null = null;

function drawFrom(pool: PoolCandidate[]): PoolCandidate {
  const available = pool.filter(c => !recentHistory.has(candidateKey(c)));
  const from = available.length > 0 ? available : pool;
  return from[Math.floor(Math.random() * from.length)];
}

function pickFromPool(pool: PoolCandidate[]): PoolCandidate {
  let pick = upNext && !recentHistory.has(candidateKey(upNext)) && pool.includes(upNext) ? upNext : null;
  upNext = null;
  if (!pick) {
    if (pool.every(c => recentHistory.has(candidateKey(c)))) recentHistory.clear();
    pick = drawFrom(pool);
  }
  recentHistory.add(candidateKey(pick));
  return pick;
}

function prefetchNext(pool: PoolCandidate[]): void {
  const next = upNext = drawFrom(pool);
  void fetchLine(next).then((line) => {
    if (line && upNext === next && bubudleMode === 'infinite') prepareClips([line]);
  });
}

/** Warm these puzzles' clips in the player, most wanted first (it keeps the first few). */
function prepareClips(lines: LyricCandidate[]): void {
  player.prepare(lines.map((c) => {
    const src = audioSources(c.song);
    return { ogg: src.ogg, m4a: src.m4a, at: calcClipRange(c.range)[0] };
  }));
}

function updatePoolCount(): void {
  const el = document.getElementById('bubudle-pool-count');
  if (el) el.textContent = `${eligibleCandidates().length}`;
}

function showEmptyPool(): void {
  showBoardMessage('No lyrics available for this group yet');
}

function pickRandom(initial = false, tryRestore = false): void {
  const pool = eligibleCandidates();
  updatePoolCount();
  if (pool.length === 0) { showEmptyPool(); return; }

  let restoredAnswered = false;
  let chosen: PoolCandidate;
  if (initial || tryRestore) {
    const restored = restoreCurrent();
    if (restored) { chosen = restored.candidate; restoredAnswered = restored.answered; }
    else { chosen = pickFromPool(pool); }
  } else {
    chosen = pickFromPool(pool);
  }
  void showPick(chosen, restoredAnswered, initial);
  if (bubudleMode === 'infinite') prefetchNext(pool);
}

async function showPick(pick: PoolCandidate, answered: boolean, initial: boolean): Promise<void> {
  const live = beginLoad();
  const c = await fetchLine(pick);
  if (!live()) return;
  if (!c) { showLoadFailed(); return; }
  saveCurrent(c, answered);
  renderCandidate(c, answered, initial);
}

/** Each singer's key in the corner of her button. Only a screen with a keyboard shows it (bubudle.css). */
function labelKeys(slotEl: HTMLElement): void {
  slotEl.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    const key = keyOfSinger(Number(btn.dataset.value));
    if (!key) return;
    const cap = document.createElement('kbd');
    cap.className = 'nx-key nx-only';
    cap.textContent = key;
    cap.setAttribute('aria-hidden', 'true');
    btn.setAttribute('aria-keyshortcuts', key);
    btn.append(cap);
  });
}

function renderCandidate(c: LyricCandidate, answered: boolean, initial = false): void {
  // In any all-groups scope, the picked song determines the displayed group.
  if (isAllScope()) {
    const displayGroup = (c.song.menu ?? c.song.group) as GroupName;
    if (displayGroup !== bubudleGroup) {
      bubudleGroup = displayGroup;
      applyGroupClass(bubudleGroup);
      rebuildSingerPicker();
    }
  }

  current = c;
  ended = null;
  setBoardInert(false);
  checked = false;
  wrongCount = 0;
  previousGuesses = [];
  dailyResultCorrect = null;
  announce('');
  updateShareButton();
  clipRange = calcClipRange(c.range);
  updateLyricMarker();
  updateSeekSlider(clipRange[0]);

  // Load audio first — loadSong sets state.group/singers from the song config,
  // so we override those after with values derived from the actual lyrics.
  player.setPreload('metadata');
  loadSong(c.song);

  songSingers = c.allSingers;
  const baseIds = singingMembers(Object.keys(MEMBER_MAPPING[bubudleGroup]).map(Number), poolSongs, bubudleGroup).sort((a, b) => a - b);
  const extras = c.allSingers.filter(s => !baseIds.includes(s));
  setActivePool([...baseIds, ...extras]);
  state.group = c.song.group;
  state.editMode = false;
  state.lyrics = [];

  const diff = c.diff;
  const mapping: MappingEntry = { range: c.range, ans: c.ans, diff, id: 0 };
  currentSlot = {
    id: 0, mapping, range: c.range, ans: c.ans, diff,
    active: false, revealed: false, choices: [], state: SlotState.Idle, element: null,
  };
  state.slots = [currentSlot];
  state.mapping = [mapping];

  const container = document.getElementById('slots')!;
  container.innerHTML = '';
  const el = createBubudleSlot(currentSlot, state.singers);
  currentSlot.element = el;
  labelKeys(el);
  container.appendChild(el);

  document.getElementById('bubudle-lyric')!.textContent = c.lyric;
  const jpEl = document.getElementById('bubudle-lyric-jp')!;
  if (c.lyricJp) { jpEl.textContent = c.lyricJp; jpEl.style.display = ''; }
  else { jpEl.textContent = ''; jpEl.style.display = 'none'; }
  karaokeReset();

  resetHints();
  renderAttempts();
  clearRefusal();

  // Auto-narrow only in infinite (daily locks filters to 'all', so this would never trigger anyway)
  if (!answered && bubudleMode === 'infinite' && (bubudleDiff === 'normal' || songDiff === '1')) {
    if (songSingers.length < getActivePool().length) {
      setActivePool(songSingers);
      narrowToSingers(currentSlot, songSingers);
      revealHint('bubudle-hint-narrow', 'Singers', 'Narrowed to subunit');
    } else {
      const incorrect = getActivePool().filter(s => !c.ans.includes(s));
      const shuffled = incorrect.sort(() => Math.random() - 0.5);
      const toRemove = shuffled.slice(0, Math.min(2, shuffled.length));
      disableMembers(currentSlot, toRemove);
      revealHint('bubudle-hint-narrow', 'Singers', `Removed ${toRemove.length} wrong`);
    }
  }

  const diffBadge = document.getElementById('bubudle-diff')!;
  const diffLabels = ['', 'Normal', 'Hard', 'Insane'];
  const diffClasses = ['', 'diff-normal', 'diff-hard', 'diff-insane'];
  diffBadge.textContent = `Diff: ${diffLabels[diff] || diff}`;
  diffBadge.className = 'bubudle-diff ' + (diffClasses[diff] || '');

  const clipBadge = document.getElementById('bubudle-clip-diff')!;
  const clipLabels: Record<BubudleDifficulty, string> = { all: 'All', normal: 'Normal', hard: 'Hard', insane: 'Insane' };
  const clipClasses: Record<BubudleDifficulty, string> = { all: 'diff-all', normal: 'diff-normal', hard: 'diff-hard', insane: 'diff-insane' };
  clipBadge.textContent = `Clip: ${clipLabels[bubudleDiff]}`;
  clipBadge.className = 'bubudle-diff ' + clipClasses[bubudleDiff];
  clipBadge.style.display = bubudleMode === 'daily' ? 'none' : '';

  switchTheme(null);
  document.getElementById('song-title')!.textContent = 'Bubudle';

  const nextDisplay = bubudleMode === 'daily' ? 'none' : '';
  const skipDisplay = bubudleMode === 'daily' ? 'none' : '';
  if (answered) {
    checked = true;
    revealSongName(c.song);
    switchTheme(c.song.id);
    toggleReveal(currentSlot!, true);
    showAnswerOnBoard('skip', [], false);
    announceAnswer('Already answered.');
    document.getElementById('bubudle-check-bottom')!.style.display = 'none';
    document.getElementById('bubudle-skip-bottom')!.style.display = 'none';
    document.getElementById('bubudle-next-bottom')!.style.display = nextDisplay;
  } else {
    document.getElementById('bubudle-check-bottom')!.style.display = '';
    document.getElementById('bubudle-skip-bottom')!.style.display = skipDisplay;
    document.getElementById('bubudle-next-bottom')!.style.display = 'none';
    popTilesIn(el);
    syncStage(false);
  }

  if (!initial) playClip(true);
}

// ─── Daily mode ──────────────────────────────────────────────────

function readModeFromUrlOrStorage(): BubudleMode {
  return modeFromUrl(location.search, getStorage('bubudle-mode'));
}

function updateUrlMode(mode: BubudleMode): void {
  const url = new URL(location.href);
  if (mode === 'daily') url.searchParams.set('mode', 'daily');
  else {
    url.searchParams.delete('mode');
    url.searchParams.delete('daily');
    url.searchParams.delete('date');
  }
  history.replaceState(null, '', url.toString());
}

// Keep ?daily=<scope> and ?date=<day> in sync with what's on screen, so the URL
// in the address bar is always a shareable link to the daily being shown.
function updateUrlScope(): void {
  const url = new URL(location.href);
  if (bubudleMode === 'daily') {
    url.searchParams.set('daily', dailyScope.kind === 'group' ? dailyScope.group : 'all');
    if (isArchive()) url.searchParams.set('date', dailyDate);
    else url.searchParams.delete('date');
  } else {
    url.searchParams.delete('daily');
    url.searchParams.delete('date');
  }
  history.replaceState(null, '', url.toString());
}

function applyModeUI(): void {
  document.querySelectorAll<HTMLElement>('.bubudle-mode-tab').forEach((b) => {
    setPressed(b, b.dataset.mode === bubudleMode);
  });

  const isDaily = bubudleMode === 'daily';
  const allActive = isAllScope();
  syncGroupTab();
  const setDisplay = (id: string, hide: boolean) => {
    const el = document.getElementById(id);
    if (el) el.style.display = hide ? 'none' : '';
  };
  setDisplay('bubudle-difficulty', isDaily);
  setDisplay('bubudle-song-difficulty', isDaily);
  // Subunit filter is irrelevant in any all-groups scope (and in daily where filters are locked).
  setDisplay('bubudle-subunit-filter', isDaily || allActive);
  setDisplay('bubudle-all-group-li', false);   // All button always visible
  setDisplay('bubudle-daily-banner', !isDaily);
  setDisplay('bubudle-skip-bottom', isDaily);
  setDisplay('bubudle-bad-timestamp', isDaily);
  setDisplay('bubudle-flag-diff', isDaily);
  setDisplay('bubudle-flag-singer', isDaily);

  setPressed(document.getElementById('bubudle-all-group-button'), allActive);

  // Pool counter row (parent of #bubudle-pool-count) is its own toggle div — hide it in daily.
  const poolBtn = document.getElementById('bubudle-pool-count');
  const poolWrap = poolBtn?.closest('.bubudle-difficulty-toggle') as HTMLElement | null;
  if (poolWrap) poolWrap.style.display = isDaily ? 'none' : '';

  if (!isDaily && countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

/** The group the puzzles come from; null when it's every group. */
function scopeGroup(): GroupName | null {
  if (isAllScope()) return null;
  return bubudleMode === 'daily' && dailyScope.kind === 'group' ? dailyScope.group : bubudleGroup;
}

function syncGroupTab(): void {
  markGroupTab(scopeGroup() ?? '');
  dressPage();
}

/** The new look's page for this scope: the group's colours, and a wall of the covers it could ask. */
function dressPage(): void {
  const group = scopeGroup();
  setGroupBase(group);
  // Bubudle's CSS keeps room for this scope's tallest grid, so Check stays put between rounds.
  document.getElementById('slots-container')!.dataset.scope = group ?? 'all';
  if (uiMode() === 'classic') return;
  const covers = menuCovers.filter((s) => group ? s.menu === group : !isExcluded(s.menu)).map((s) => s.cover);
  setWallWhenIdle(group ?? 'all', covers);
}

function switchMode(mode: BubudleMode): void {
  if (mode === bubudleMode) return;
  if (bubudleMode === 'infinite' && !infiniteAll) lastInfiniteGroup = bubudleGroup;
  bubudleMode = mode;
  setStorage('bubudle-mode', mode);
  updateUrlMode(mode);
  applyModeUI();
  if (mode === 'daily') {
    if (dailyScope.kind === 'group') dailyScope = { kind: 'group', group: bubudleGroup };
    saveDailyScope();
    pinDailyDate(currentDateEst());   // re-entering Daily always lands on today
    void loadDailyWithManifest();
  } else {
    // Restore infinite filters from storage (they were locked during daily)
    const savedDiff = parseBubudleDiff(getStorage('bubudle-diff'));
    if (savedDiff) bubudleDiff = savedDiff;
    const savedSdiff = parseSongDiff(getStorage('bubudle-sdiff'));
    if (savedSdiff) songDiff = savedSdiff;
    syncDifficultyButtons();

    if (infiniteAll) {
      buildCandidatePoolAll(poolSongs);
    } else {
      bubudleGroup = lastInfiniteGroup;
      applyGroupClass(bubudleGroup);
      loadSubunitFilter();
      buildCandidatePool(poolSongs);
      rebuildSubunitFilter();
    }
    rebuildSingerPicker();
    recentHistory.clear();
    pickRandom(false, !infiniteAll);
  }
}

function syncDifficultyButtons(): void {
  document.querySelectorAll<HTMLElement>('.bubudle-diff-btn[data-bdiff]').forEach((b) =>
    setPressed(b, b.dataset.bdiff === bubudleDiff)
  );
  document.querySelectorAll<HTMLElement>('.bubudle-sdiff-btn').forEach((b) =>
    setPressed(b, b.dataset.sdiff === songDiff)
  );
}

// Every daily is drawn from its whole scope: no clip, song or subunit filter.
const DAILY_FILTERS: CandidateFilters = { clipDiff: 'all', songDiff: 'all', subunitInclude: [], subunitExclude: [] };

// The pool file marks each song's spotlight lines by position (ship-songs.js).
const DAILY_TRAITS: LineTraits<PoolCandidate> = {
  songOf: (c) => c.song.id,
  isSpot: (c) => c.song.spot?.includes(c.ordinal) ?? false,
};

async function loadDailyForScope(): Promise<void> {
  // Lock filters
  bubudleDiff = DAILY_FILTERS.clipDiff;
  songDiff = DAILY_FILTERS.songDiff;
  subunitInclude = [];
  subunitExclude = [];
  recentHistory.clear();

  if (dailyScope.kind === 'group') {
    bubudleGroup = dailyScope.group;
    applyGroupClass(bubudleGroup);
    rebuildSingerPicker();
    buildCandidatePool(poolSongs);
  } else {
    buildCandidatePoolAll(poolSongs);
  }
  saveDailyScope();
  updateUrlScope();
  syncGroupTab();

  dailyUnavailable = false;

  const pool = eligibleCandidates();
  if (pool.length === 0) {
    showEmptyPool();
    updateDailyBanner();
    startCountdown();
    return;
  }

  const pick = pickDailyLine(pool, candidateKey, dailyScope, dailyDate, isArchive(), DAILY_TRAITS);
  if (!pick) {
    showArchiveUnavailable();
    updateDailyBanner();
    startCountdown();
    return;
  }

  const live = beginLoad();
  const candidate = await fetchLine(pick);
  if (!live()) return;
  if (!candidate) {
    showLoadFailed();
    dailyLoadFailed = true;
    updateDailyBanner();
    startCountdown();
    return;
  }

  const saved = loadDailyResult(dailyScope, dailyDate);
  const stored = saved && resultFitsLine(saved, candidate.song.id, isArchive()) ? saved : null;
  renderCandidate(candidate, !!stored, true);

  if (stored) {
    previousGuesses = stored.guesses.slice();
    wrongCount = stored.wrongCount;
    renderGuesses();
    dailyResultCorrect = stored.correct;
    currentSlot!.element!.classList.add(stored.correct ? 'slot-correct' : 'slot-wrong');
    const last = stored.guesses[stored.guesses.length - 1];
    showAnswerOnBoard(stored.correct ? 'win' : 'loss', stored.correct || !last ? [] : parseGuessKey(last), false);
    if (wrongCount >= 1) revealHint('bubudle-hint-clip', 'Clip', '+1s each side');
    if (wrongCount >= 2) revealHint('bubudle-hint-narrow', 'Singers', singerCountHint(candidate.ans));
    syncStage(false);
    updateShareButton();
  } else {
    resumeDaily();
    if (!isPastDaily()) trackDailyStart(eventScope(), `${scopeKey(dailyScope)}|${dailyDate}`);
  }

  updateDailyBanner();
  startCountdown();
  void prefetchDailyNeighbors();
}

/**
 * Fetch every neighbouring daily's song (the same day in the other groups, and
 * each group a day either side) so switching to one doesn't wait on the
 * network, and warm the clips of the likeliest few.
 */
async function prefetchDailyNeighbors(): Promise<void> {
  const here = { scope: dailyScope, date: dailyDate };
  const stillHere = () =>
    bubudleMode === 'daily' && dailyDate === here.date && scopeKey(dailyScope) === scopeKey(here.scope);
  const today = currentDateEst();
  const targets = dailyNeighbors(here, allDailyScopes(), today);
  // Past days resolve through the manifest, the same way loading them would.
  if (targets.some((t) => t.date !== today)) await loadDailyManifest();
  if (!stillHere()) return;
  const lines = await Promise.all(targets.map((t) => {
    const pool = filterEligible(poolCandidates(poolSongs, scopeIncludes(t.scope)), DAILY_FILTERS);
    const pick = pickDailyLine(pool, candidateKey, t.scope, t.date, t.date !== today, DAILY_TRAITS);
    return pick ? fetchLine(pick) : Promise.resolve(null);
  }));
  if (!stillHere()) return;
  prepareClips(lines.filter((c): c is LyricCandidate => c !== null));
}

// Rather than silently serving a different line than the day actually had.
function showArchiveUnavailable(): void {
  dailyUnavailable = true;
  showBoardMessage("This day's line isn't in the song library any more.<br>Step to another day with the arrows above.");
  // Nothing to answer — renderCandidate puts these back on a playable day.
  document.getElementById('bubudle-check-bottom')!.style.display = 'none';
  document.getElementById('bubudle-next-bottom')!.style.display = 'none';
}

// The day being shown now lives in the stepper next to the label, so the label
// itself is just the scope ("Love Live daily", "Aqours daily").
function dailyLabelFor(scope: DailyScope): string {
  return `${shareLabelFor(scope)} daily`;
}

function updateDailyBanner(): void {
  const labelEl = document.getElementById('bubudle-daily-label');
  if (labelEl) labelEl.textContent = dailyLabelFor(dailyScope);

  const past = isPastDaily();
  const today = currentDateEst();

  const dateEl = document.getElementById('bubudle-daily-date');
  if (dateEl) {
    dateEl.textContent = past ? formatDailyDate(dailyDate) : 'Today';
    dateEl.classList.toggle('bubudle-daily-date-gone', dailyUnavailable);
  }

  const prev = document.getElementById('bubudle-daily-prev') as HTMLButtonElement | null;
  if (prev) prev.disabled = dailyDate <= ARCHIVE_START;
  const next = document.getElementById('bubudle-daily-next') as HTMLButtonElement | null;
  if (next) next.disabled = dailyDate >= today;

  // Countdown only means something on today's daily; "back to today" only off it.
  const countdown = document.getElementById('bubudle-daily-countdown-wrap');
  if (countdown) countdown.style.display = past ? 'none' : '';
  const back = document.getElementById('bubudle-daily-today');
  if (back) back.style.display = past ? '' : 'none';
}

/** The arrow keys press the day buttons, so they stop where those do. */
function pressDayButton(days: -1 | 1): boolean {
  const btn = document.getElementById(days < 0 ? 'bubudle-daily-prev' : 'bubudle-daily-next') as HTMLButtonElement | null;
  if (!btn?.offsetParent || btn.disabled) return false;
  btn.click();
  return true;
}

/** Step the archive by whole days, clamped to [ARCHIVE_START, today]. */
function stepDailyDate(days: number): void {
  const today = currentDateEst();
  let target = shiftDate(dailyDate, days);
  if (target > today) target = today;
  if (target < ARCHIVE_START) target = ARCHIVE_START;
  if (target === dailyDate) return;
  void turnTo(target);
}

/** A day someone asked for plays as soon as it's up, like the next song in Infinite. */
async function turnTo(date: string): Promise<void> {
  pinDailyDate(date);
  await loadDailyWithManifest();
  // Turned on past it while it loaded, or into Infinite, or it couldn't be shown.
  if (current && bubudleMode === 'daily' && dailyDate === date) playClip(true);
}

// The manifest is only needed once you leave today, so it's fetched here rather
// than on page load. Resolved before rendering so the archive never flashes a
// live-computed line and then replaces it.
async function loadDailyWithManifest(): Promise<void> {
  if (!archivePinned) pinDailyDate(currentDateEst());
  const live = beginLoad();
  await loadDailyManifest();
  if (live()) await loadDailyForScope();
}

function goToTodaysDaily(): void {
  if (isPastDaily()) void turnTo(currentDateEst());
}

function shareLabelFor(scope: DailyScope): string {
  if (scope.kind === 'group') return getGroup(scope.group)?.name ?? scope.group;
  return scope.mode === 'kpop' ? 'K-pop' : 'Love Live';
}

function shareUrlFor(scope: DailyScope): string {
  return dailyShareUrl(location.origin, location.pathname, scope, isPastDaily() ? dailyDate : undefined);
}

// Archive plays leave the streak alone: it means "kept up with the
// daily", which replaying an old one doesn't demonstrate.
function recordStreak(next: number): void {
  if (isArchive()) return;
  streak = next;
  setStorage('bubudle-streak', String(streak));
  updateStreak();
}

function updateShareButton(): void {
  const btn = document.getElementById('bubudle-share');
  if (!btn) return;
  const show = bubudleMode === 'daily' && checked && dailyResultCorrect !== null;
  btn.style.display = show ? '' : 'none';
}

/** Scope name for measurement events: the group slug, or "all" for the whole-mode daily. */
function eventScope(): string {
  return dailyScope.kind === 'group' ? dailyScope.group : 'all';
}

function shareDailyResult(target?: HTMLElement): void {
  if (!current || dailyResultCorrect === null) return;
  trackShare(eventScope(), dailyResultCorrect);
  const text = buildShareText({
    label: shareLabelFor(dailyScope),
    date: dailyDate,
    guesses: previousGuesses.map(parseGuessKey),
    ans: current.ans,
    songSingers,
    correct: dailyResultCorrect,
    // An archive solve doesn't move the streak, so don't advertise one.
    streak: isArchive() ? undefined : streak,
    url: shareUrlFor(dailyScope),
  });
  const btn = target ?? document.getElementById('bubudle-share');
  const flash = () => {
    if (!btn) return;
    const orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = orig; }, 1500);
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(flash).catch(() => fallbackCopy(text, flash));
  } else {
    fallbackCopy(text, flash);
  }
}

function fallbackCopy(text: string, done: () => void): void {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); done(); } finally { ta.remove(); }
}

function checkRollover(): void {
  if (bubudleMode !== 'daily') return;
  const next = rolloverFor({
    shown: dailyDate, today: currentDateEst(), pinned: archivePinned, guessed: previousGuesses.length > 0,
  });
  if (next === 'roll') {
    void loadDailyWithManifest();
  } else if (next === 'hold' && !heldOver) {
    heldOver = true;
    updateDailyBanner();
  }
}

function startCountdown(): void {
  if (countdownTimer !== null) clearInterval(countdownTimer);
  let ticks = 0;
  const tick = () => {
    const ms = msUntilNextEstMidnight();
    const el = document.getElementById('bubudle-daily-countdown');
    if (el) el.textContent = formatHms(ms);
    checkRollover();
    if (++ticks % RETRY_EVERY_TICKS === 0) retryFailedDaily();
  };
  tick();
  countdownTimer = window.setInterval(tick, 1000);
}

function persistDailyResult(correct: boolean): void {
  if (bubudleMode !== 'daily' || !current) return;
  if (!isPastDaily()) trackDailyFinish(eventScope(), correct, previousGuesses.length);
  saveOpenGuesses(dailyScope, dailyDate, current.song.id, []);
  const saved = saveDailyResult(dailyScope, dailyDate, {
    guesses: previousGuesses.slice(),
    correct,
    songId: current.song.id,
    range: current.range,
    wrongCount,
    ...(isArchive() ? { archive: true } : {}),
  });
  if (!saved) {
    const text = "This result couldn't be saved. Your browser's storage is full or turned off.";
    showNotice(text, `${document.getElementById('status-line')?.textContent ?? ''} ${text}`);
  }
}

/** The daily solved on this visit, and what it won. */
let solved: { daily: string; won: Promise<HTMLElement | null> } | null = null;
const dailyKey = (): string => `${scopeKey(dailyScope)} ${dailyDate}`;

function showDailyStats(animate = false): void {
  const saved = loadDailyResult(dailyScope, dailyDate);
  // The board ignores a result saved for another song, so its stats do too.
  const misfit = !!saved && !!current && !resultFitsLine(saved, current.song.id, isArchive());
  const stored = misfit ? null : saved;
  const results = loadScopeResults(dailyScope).filter((r) => !misfit || r.date !== dailyDate);
  const outcome = stored ? (stored.correct ? stored.guesses.length : 'X') : null;
  const finished = stored && checked && current ? current : null;
  openStatsModal({
    title: `${shareLabelFor(dailyScope)} daily`,
    answer: finished ? {
      singers: answerCards(finished),
      groupLabel: getGroup(state.group)?.name ?? state.group,
      song: {
        title: getSongTitle(finished.song),
        href: `play.html#${finished.song.id}`,
        coverUrl: finished.song.cover ? coverThumbUrl(finished.song.cover) : undefined,
      },
    } : undefined,
    animate,
    won: finished && solved?.daily === dailyKey() ? solved.won : undefined,
    stats: computeDailyStats(results, currentDateEst()),
    outcome,
    showCountdown: !isPastDaily(),
    // Share needs the live board (answer + song singers), so only offer it
    // while the finished daily is the one on screen.
    onShare: stored && checked && dailyResultCorrect !== null ? (btn) => shareDailyResult(btn) : undefined,
    onPractice: () => switchMode('infinite'),
    onTurn: pressDayButton,
    // Utadle is Love Live only for now.
    crossLink: import.meta.env.VITE_APP_MODE === 'kpop' ? undefined : { text: 'Name the song from a clip in Utadle', href: 'utadle.html' },
  });
}

// A beat after the reveal, so the answer and song name land before the dialog.
function showDailyStatsSoon(): void {
  const date = dailyDate;
  const key = scopeKey(dailyScope);
  setTimeout(() => {
    if (bubudleMode === 'daily' && dailyDate === date && scopeKey(dailyScope) === key) showDailyStats(true);
  }, 1400);
}

/** Play from `time`, stopping at the clip's end while the round is on; once the answer is out the song plays on. */
function playFrom(time: number): void {
  clipEnd = checked ? null : clipRange[1] + 0.5;
  player.play(time);
}

function playClip(forcePlay = false): void {
  if (!current) return;

  if (!forcePlay && player.isPlaying()) {
    player.pause();
    return;
  }

  playFrom(clipRange[0]);
}

/** Give away what the latest wrong guess earns, and say what it was. `fresh` is
 *  false when putting back a daily that was left part way. */
function giveHint(fresh: boolean): string {
  const c = current!;
  if (wrongCount === 1) {
    // Hint 1: extend clip range by 1s each side
    clipRange[0] = Math.max(0, clipRange[0] - 1);
    clipRange[1] = clipRange[1] + 1;
    updateLyricMarker();
    revealHint('bubudle-hint-clip', 'Clip', '+1s each side', fresh);
    return 'the clip is now one second longer on each side';
  }
  if (wrongCount === 2) {
    // Hint 2: narrow down to the song's actual singers (subgroup), then label
    if (songSingers.length < getActivePool().length) {
      setActivePool(songSingers);
      narrowToSingers(currentSlot!, songSingers);
    }
    const narrowLabel = singerCountHint(c.ans);
    revealHint('bubudle-hint-narrow', 'Singers', narrowLabel, fresh);
    return `number of singers: ${narrowLabel}`;
  }
  // Hint 3: reveal song name, and the theme if there is one
  revealHint('bubudle-hint-song', 'Song', c.song.name, fresh);
  addSongCover(c.song, fresh);
  if (c.song.theme) revealHint('bubudle-hint-theme', 'Theme', c.song.theme, fresh);
  return `the song is ${c.song.name}`;
}

/** Put an unfinished daily back the way it was left, hints included. */
function resumeDaily(): void {
  if (!current) return;
  const guesses = loadOpenGuesses(dailyScope, dailyDate, current.song.id).slice(0, MAX_ATTEMPTS - 1);
  if (!guesses.length) return;
  for (const g of guesses) {
    previousGuesses.push(g);
    wrongCount++;
    giveHint(false);
  }
  renderGuesses();
  syncStage(false);
}

function checkAnswer(): void {
  if (!current || !currentSlot || checked) return;
  if (currentSlot.choices.length === 0) { refuseCheck('Pick a singer'); return; }

  const guess = [...currentSlot.choices];
  const guessKey = [...guess].sort((a, b) => a - b).join(',');
  if (previousGuesses.includes(guessKey)) { refuseCheck('Already guessed'); return; }
  previousGuesses.push(guessKey);
  clearRefusal();
  renderGuesses();

  checkSlot(currentSlot);

  const correct = currentSlot.state === SlotState.Correct;
  if (correct) {
    checked = true;
    recordStreak(streak + 1);

    revealSongName(current.song, !document.querySelector('.bubudle-hint-cover'));
    switchTheme(current.song.id);
    showAnswerOnBoard('win', [], true);
    celebrateWin(current);
    announceAnswer('Right!');
    saveCurrent(current, true);
    persistDailyResult(true);
    dailyResultCorrect = true;
    updateShareButton();
    if (bubudleMode === 'daily') {
      const daily = dailyKey();
      solved = { daily, won: startWin({ game: 'bubudle', song: current.song.id }, daily) };
      showDailyStatsSoon();
    }

    document.getElementById('bubudle-check-bottom')!.style.display = 'none';
    document.getElementById('bubudle-skip-bottom')!.style.display = 'none';
    document.getElementById('bubudle-next-bottom')!.style.display = bubudleMode === 'daily' ? 'none' : '';
    if (!player.isPlaying()) playClip(true);
    return;
  }

  // Wrong answer — apply progressive hints
  wrongCount++;

  if (wrongCount < MAX_ATTEMPTS) {
    const hint = giveHint(true);
    if (bubudleMode === 'daily') saveOpenGuesses(dailyScope, dailyDate, current.song.id, previousGuesses);
    announceWrong(hint);
    resetSlotForRetry(currentSlot);
  } else {
    // 4th wrong: give up, reveal answer
    checked = true;
    recordStreak(0);
    // Drop the wrong guess so it isn't persisted back to the song as a
    // filled-in selection — only correct answers write to song progress.
    currentSlot.choices = [];
    toggleReveal(currentSlot, true);

    revealSongName(current.song);
    switchTheme(current.song.id);
    showAnswerOnBoard('loss', guess, true);
    preloadArt(answerCards(current));
    announceAnswer('Wrong, and that was the last guess.');
    saveCurrent(current, true);
    persistDailyResult(false);
    dailyResultCorrect = false;
    updateShareButton();
    if (bubudleMode === 'daily') showDailyStatsSoon();

    document.getElementById('bubudle-check-bottom')!.style.display = 'none';
    document.getElementById('bubudle-skip-bottom')!.style.display = 'none';
    document.getElementById('bubudle-next-bottom')!.style.display = bubudleMode === 'daily' ? 'none' : '';
  }

  if (!checked) {
    shakeGuess(currentSlot, guess);
    syncStage(true);
  }
  if (!player.isPlaying()) playClip(true);
}

/** The "how many singers" hint, saying so when they're a subunit or a year. */
function singerCountHint(ans: number[]): string {
  const key = [...ans].sort((a, b) => a - b).join(',');
  if ((HINT_SUBUNITS[bubudleGroup] ?? {})[key]) return `${ans.length} (Subunit)`;
  if ((HINT_YEARS[bubudleGroup] ?? []).includes(key)) return `${ans.length} (Year)`;
  return String(ans.length);
}

// ─── Motion on the board ─────────────────────────────────────────

function showAnswerOnBoard(outcome: RevealOutcome, lastGuess: number[], animate: boolean): void {
  if (!current || !currentSlot?.element) return;
  revealBoard({
    slotEl: currentSlot.element, ans: current.ans, lastGuess, outcome,
    colors: getGroupColors(state.group), animate,
  });
  ended = outcome;
  clipEnd = null;
  syncStage(animate);
}

function celebrateWin(c: LyricCandidate): void {
  if (bubudleMode === 'daily') preloadArt(answerCards(c));
  const colors = getGroupColors(state.group);
  const lights = c.ans.map((id) => colors[id]).filter(Boolean);
  const firstTry = previousGuesses.length === 1;
  setTimeout(() => { if (current === c) penlightWave(lights, { firstTry }); }, 350);
}

/** Faces pop in one after another. They take clicks from the first frame. */
function popTilesIn(slotEl: HTMLElement): void {
  if (!reducedMotion()) {
    const quick = bubudleMode === 'infinite';
    const tiles = [...slotEl.querySelectorAll<HTMLElement>('.slot-body button[data-value]:not(.disabled)')]
      .filter((b) => b.offsetParent !== null);
    tiles.forEach((btn, i) => btn.animate(
      [{ opacity: 0, transform: 'scale(.8)' }, {}],
      { duration: 240, delay: Math.min(i * (quick ? 10 : 18), quick ? 200 : 300), easing: EASE.pop, fill: 'backwards' },
    ));
  }
  // From here on, a tile a hint takes away fades instead of snapping.
  requestAnimationFrame(() => slotEl.classList.add('bf-live'));
}

function shakeGuess(slot: Slot, guess: number[]): void {
  if (!slot.element || reducedMotion()) return;
  slot.element.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    if (!guess.includes(Number(btn.dataset.value))) return;
    shake(btn);
    btn.animate(
      [{ boxShadow: 'inset 0 0 0 2px var(--state-wrong)' }, { boxShadow: 'inset 0 0 0 2px transparent' }],
      { duration: 600, easing: 'ease-in' },
    );
  });
}

let refuseTimer: number | undefined;

/** Say why Check did nothing, the way Share says "Copied!". */
function refuseCheck(why: string): void {
  const btn = document.getElementById('bubudle-check-bottom')!;
  shake(btn);
  btn.textContent = why;
  announce(`${why}.`);
  clearTimeout(refuseTimer);
  refuseTimer = window.setTimeout(clearRefusal, 1200);
}

function clearRefusal(): void {
  clearTimeout(refuseTimer);
  document.getElementById('bubudle-check-bottom')!.textContent = 'Check';
}

/** One dot per try, filled in the guess chips' colours. */
function renderAttempts(): void {
  const el = document.getElementById('bubudle-attempts');
  if (!el || !current) return;
  const before = el.querySelectorAll('i[class]').length;
  el.innerHTML = '';
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const dot = document.createElement('i');
    const key = previousGuesses[i];
    if (key !== undefined) {
      const guess = parseGuessKey(key);
      const marks = classifyGuess(guess, current.ans, songSingers);
      const right = guess.length === current.ans.length && marks.every((m) => m === 'hit');
      dot.className = right ? 'hit' : marks.some((m) => m !== 'miss') ? 'near' : 'miss';
    }
    el.appendChild(dot);
    // Only the newest dot pops; a reload fills several at once and stays still.
    if (key !== undefined && i === before && previousGuesses.length === before + 1 && !checked && !reducedMotion()) {
      dot.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.25)', offset: 0.6 }, { transform: 'none' }], { duration: 260, easing: EASE.out });
    }
  }
  el.style.display = '';
  el.setAttribute('aria-label', `${previousGuesses.length} of ${MAX_ATTEMPTS} guesses used`);
}

/** The song's cover beside its name; a cover that won't load leaves just the text. */
function addSongCover(song: Song, pop: boolean): void {
  const el = document.getElementById('bubudle-hint-song')!;
  if (!song.cover) return;
  const img = document.createElement('img');
  img.className = 'bubudle-hint-cover';
  img.alt = '';
  let failures = 0;
  // setCoverSrc falls back from the thumbnail to the full cover once.
  img.addEventListener('error', () => { if (++failures === 2) img.remove(); });
  setCoverSrc(img, song.cover);
  el.prepend(img);
  if (pop && !reducedMotion()) {
    img.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE.pop });
  }
}

function skipAnswer(): void {
  if (bubudleMode === 'daily') return;
  if (!current || !currentSlot || checked) return;

  checked = true;
  recordStreak(0);
  // Skipped — don't persist a partial guess back to the song.
  currentSlot.choices = [];
  toggleReveal(currentSlot, true);

  revealSongName(current.song, true);
  switchTheme(current.song.id);
  showAnswerOnBoard('skip', [], true);
  announceAnswer('Skipped.');
  saveCurrent(current, true);

  document.getElementById('bubudle-check-bottom')!.style.display = 'none';
  document.getElementById('bubudle-skip-bottom')!.style.display = 'none';
  document.getElementById('bubudle-next-bottom')!.style.display = '';

  if (!player.isPlaying()) playClip(true);
}

function resetSlotForRetry(slot: Slot): void {
  if (!slot.element) return;
  slot.element.classList.remove('slot-wrong', 'slot-correct');
  slot.state = SlotState.Idle;
  slot.choices = [];
  slot.element.querySelectorAll<HTMLElement>('button.active').forEach((btn) => {
    setPressed(btn, false);
    btn.style.removeProperty('--member-accent');
    btn.style.removeProperty('--member-accent-border');
  });
}

function narrowToSingers(slot: Slot, singers: number[]): void {
  if (!slot.element) return;
  slot.element.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    const members = btn.dataset.value!.split(',').map(Number);
    const outside = members.some((m) => !singers.includes(m));
    if (outside && !btn.classList.contains('disabled')) {
      disableButton(btn);
    }
  });
}

function disableMembers(slot: Slot, members: number[]): void {
  if (!slot.element) return;
  slot.element.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    const btnMembers = btn.dataset.value!.split(',').map(Number);
    if (btnMembers.length === 1 && members.includes(btnMembers[0]) && !btn.classList.contains('disabled')) {
      disableButton(btn);
    }
  });
}

function disableButton(btn: HTMLElement): void {
  btn.classList.add('disabled');
  btn.setAttribute('aria-disabled', 'true');
  setPressed(btn, false);
  btn.style.removeProperty('--member-accent');
  btn.style.removeProperty('--member-accent-border');
  const clone = btn.cloneNode(true) as HTMLElement;
  btn.replaceWith(clone);
  if (clone.closest('.bf-live') && !reducedMotion()) clone.animate([{ opacity: 1 }, {}], { duration: 240, easing: 'linear' });
}

function candidateLine(c: LyricCandidate): Record<string, unknown> {
  const line: Record<string, unknown> = { lyric: c.lyric, ans: c.ans, range: c.range };
  if (c.lyricJp) line.lyric_jp = c.lyricJp;
  if (c.diff > 1) line.diff = c.diff;
  return line;
}

function reportBadTimestamp(): void {
  if (!current) return;
  const line = candidateLine(current);
  appendToLog('BAD TS', `${current.song.id} | ${JSON.stringify(line)}`, {
    song: current.song.name,
    songId: current.song.id,
    line,
  }, current.song.name);
  pickRandom();
}

function flagDifficulty(shouldBe: number): void {
  if (!current) return;
  const updated = candidateLine(current);
  if (shouldBe > 1) updated.diff = shouldBe; else delete updated.diff;
  appendToLog('FLAG DIFF', `${current.song.id} | ${JSON.stringify(updated)}`, {
    song: current.song.name,
    songId: current.song.id,
    currentDiff: current.diff,
    shouldBe,
    updatedLine: updated,
  }, current.song.name);
  document.getElementById('bubudle-diff-options')!.style.display = 'none';
  pickRandom();
}

function flagSinger(): void {
  if (!current) return;
  const picked = Array.from(document.querySelectorAll<HTMLElement>('.bubudle-singer-pick.active'))
    .map((btn) => parseInt(btn.dataset.singer!, 10))
    .sort((a, b) => a - b);
  if (picked.length === 0) return;

  const updated = candidateLine(current);
  updated.ans = picked;
  appendToLog('FLAG SINGER', `${current.song.id} | ${JSON.stringify(updated)}`, {
    song: current.song.name,
    songId: current.song.id,
    currentAns: current.ans,
    shouldBe: picked,
    updatedLine: updated,
  }, current.song.name);

  // Reset singer picks
  document.querySelectorAll<HTMLElement>('.bubudle-singer-pick.active').forEach((b) => setPressed(b, false));
  document.getElementById('bubudle-singer-options')!.style.display = 'none';
  pickRandom();
}

function flagSingerUnknown(): void {
  if (!current) return;
  const line = candidateLine(current);
  appendToLog('FLAG SINGER', `${current.song.id} | IDK | ${JSON.stringify(line)}`, {
    song: current.song.name,
    songId: current.song.id,
    currentAns: current.ans,
    shouldBe: 'unknown',
    line,
  }, current.song.name);
  document.querySelectorAll<HTMLElement>('.bubudle-singer-pick.active').forEach((b) => setPressed(b, false));
  document.getElementById('bubudle-singer-options')!.style.display = 'none';
  pickRandom();
}

function revealSongName(song: Song, popCover = false): void {
  const el = document.getElementById('bubudle-hint-song')!;
  el.innerHTML = '';
  const label = document.createElement('span');
  label.className = 'hint-label';
  label.textContent = 'Song:';
  const value = document.createElement('span');
  value.className = 'hint-value';
  const a = document.createElement('a');
  a.href = `play.html#${song.id}`;
  a.dataset.songName = song.name;
  if (song.name_jp) a.dataset.songNameJp = song.name_jp;
  a.textContent = getSongTitle(song);
  value.appendChild(a);
  el.appendChild(label);
  el.appendChild(value);
  el.classList.add('revealed');
  addSongCover(song, popCover);

  if (song.theme) {
    revealHint('bubudle-hint-theme', 'Theme', song.theme);
  }
}

function revealHint(id: string, label: string, value: string, isNew = false): void {
  const el = document.getElementById(id)!;
  el.innerHTML = `<span class="hint-label">${label}:</span> <span class="hint-value">${value}</span>`;
  el.classList.add('revealed');
  if (!isNew || reducedMotion()) return;
  el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE.out });
  el.querySelector('.hint-value')!.animate(
    [{ backgroundColor: 'rgba(255, 214, 102, .6)' }, { backgroundColor: 'transparent' }], { duration: 600, delay: 120, easing: 'ease-in', fill: 'backwards' });
}

function resetHints(): void {
  for (const id of ['bubudle-hint-clip', 'bubudle-hint-song', 'bubudle-hint-narrow', 'bubudle-hint-theme']) {
    const el = document.getElementById(id);
    if (el) {
      el.innerHTML = '';
      el.classList.remove('revealed');
    }
  }
  const guessEl = document.getElementById('bubudle-guesses');
  if (guessEl) guessEl.innerHTML = '';
  const attempts = document.getElementById('bubudle-attempts');
  if (attempts) { attempts.innerHTML = ''; attempts.style.display = 'none'; }
}

function memberNames(song: Song, members: number[]): string[] {
  const names = MEMBER_MAPPING[song.group] || {};
  return members.map((m) => names[m] || String(m));
}

function announceAnswer(outcome: string): void {
  if (!current) return;
  announce(`${outcome} Singing: ${memberNames(current.song, current.ans).join(', ')}. Song: ${getSongTitle(current.song)}.`);
}

/** Read out what the guess chips and the hint line show in colour. */
function announceWrong(hint: string): void {
  if (!current) return;
  const guess = parseGuessKey(previousGuesses[previousGuesses.length - 1]);
  const marks = describeMarks(memberNames(current.song, guess), classifyGuess(guess, current.ans, songSingers));
  const left = MAX_ATTEMPTS - wrongCount;
  announce(`Wrong. ${marks}. Hint: ${hint}. ${left} ${left === 1 ? 'guess' : 'guesses'} left.`);
}

function renderGuesses(): void {
  const el = document.getElementById('bubudle-guesses');
  if (!el || !current || previousGuesses.length === 0) return;
  renderAttempts();
  const group = current.song.group;
  const names = MEMBER_MAPPING[group] || {};
  el.innerHTML = '<span class="hint-label">Guessed:</span>' +
    previousGuesses.map((g) => {
      const members = parseGuessKey(g);
      const marks = classifyGuess(members, current!.ans, songSingers);
      const chips = members.map((m, i) =>
        `<span class="bubudle-guess-chip guess-${marks[i]}">${names[m] || m}</span>`).join('');
      return `<div class="bubudle-guess">${chips}</div>`;
    }).join('');
}

function initBubudleDifficulty(): void {
  const saved = parseBubudleDiff(getStorage('bubudle-diff'));
  if (saved) bubudleDiff = saved;

  // Sync button state
  document.querySelectorAll<HTMLElement>('.bubudle-diff-btn[data-bdiff]').forEach((btn) => {
    setPressed(btn, btn.dataset.bdiff === bubudleDiff);
    btn.addEventListener('click', () => {
      bubudleDiff = parseBubudleDiff(btn.dataset.bdiff) ?? bubudleDiff;
      setStorage('bubudle-diff', bubudleDiff);
      recentHistory.clear();
      document.querySelectorAll<HTMLElement>('.bubudle-diff-btn[data-bdiff]').forEach((b) =>
        setPressed(b, b.dataset.bdiff === bubudleDiff)
      );
      // Restore saved quiz for this level, or pick a new one
      pickRandom(false, true);
    });
  });

  // Hover tooltip on (?)
  const helpEl = document.getElementById('bubudle-diff-help');
  if (helpEl) {
    let tip: HTMLElement | null = null;
    helpEl.addEventListener('mouseenter', () => {
      tip = document.createElement('div');
      tip.className = 'slot-tooltip';
      tip.innerHTML = '<b>All</b> — any clip length<br><b>Normal</b> — longer lyrics (>2s)<br><b>Hard</b> — short lyrics (≤2s)<br><b>Insane</b> — very short lyrics (≤1s)';
      document.body.appendChild(tip);
      const rect = helpEl.getBoundingClientRect();
      tip.style.top = `${rect.bottom + window.scrollY + 4}px`;
      tip.style.left = `${rect.left + window.scrollX + rect.width / 2 - tip.offsetWidth / 2}px`;
    });
    helpEl.addEventListener('mouseleave', () => {
      tip?.remove();
      tip = null;
    });
  }
}

function initSongDifficulty(): void {
  const saved = parseSongDiff(getStorage('bubudle-sdiff'));
  if (saved) songDiff = saved;

  document.querySelectorAll<HTMLElement>('.bubudle-sdiff-btn').forEach((btn) => {
    setPressed(btn, btn.dataset.sdiff === songDiff);
    btn.addEventListener('click', () => {
      songDiff = parseSongDiff(btn.dataset.sdiff) ?? songDiff;
      setStorage('bubudle-sdiff', songDiff);
      recentHistory.clear();
      document.querySelectorAll<HTMLElement>('.bubudle-sdiff-btn').forEach((b) =>
        setPressed(b, b.dataset.sdiff === songDiff)
      );
      pickRandom(false, true);
    });
  });

  const helpEl = document.getElementById('bubudle-sdiff-help');
  if (helpEl) {
    let tip: HTMLElement | null = null;
    helpEl.addEventListener('mouseenter', () => {
      tip = document.createElement('div');
      tip.className = 'slot-tooltip';
      tip.innerHTML = '<b>All</b> — any difficulty<br><b>Normal</b> — easy lines<br><b>Hard</b> — tricky lines<br><b>Insane</b> — hardest lines';
      document.body.appendChild(tip);
      const rect = helpEl.getBoundingClientRect();
      tip.style.top = `${rect.bottom + window.scrollY + 4}px`;
      tip.style.left = `${rect.left + window.scrollX + rect.width / 2 - tip.offsetWidth / 2}px`;
    });
    helpEl.addEventListener('mouseleave', () => {
      tip?.remove();
      tip = null;
    });
  }

  initSongDifficultyPoolHelp();
}

function initProgressToggle(): void {
  state.recordProgress = getStorage('bubudle-count-progress') !== 'off';

  document.querySelectorAll<HTMLElement>('.bubudle-progress-btn').forEach((btn) => {
    const on = btn.dataset.progress === 'on';
    setPressed(btn, on === state.recordProgress);
    btn.addEventListener('click', () => {
      state.recordProgress = on;
      setStorage('bubudle-count-progress', on ? 'on' : 'off');
      document.querySelectorAll<HTMLElement>('.bubudle-progress-btn').forEach((b) =>
        setPressed(b, (b.dataset.progress === 'on') === state.recordProgress)
      );
    });
  });

  const helpEl = document.getElementById('bubudle-progress-help');
  if (helpEl) {
    let tip: HTMLElement | null = null;
    helpEl.addEventListener('mouseenter', () => {
      tip = document.createElement('div');
      tip.className = 'slot-tooltip';
      tip.innerHTML = '<b>On</b> — bubudle answers count toward your Mastery stats and saved progress<br><b>Off</b> — play without affecting your stats';
      document.body.appendChild(tip);
      const rect = helpEl.getBoundingClientRect();
      tip.style.top = `${rect.bottom + window.scrollY + 4}px`;
      tip.style.left = `${rect.left + window.scrollX + rect.width / 2 - tip.offsetWidth / 2}px`;
    });
    helpEl.addEventListener('mouseleave', () => {
      tip?.remove();
      tip = null;
    });
  }
}

function initSongDifficultyPoolHelp(): void {
  const poolHelpEl = document.getElementById('bubudle-pool-help');
  if (poolHelpEl) {
    let tip: HTMLElement | null = null;
    poolHelpEl.addEventListener('mouseenter', () => {
      tip = document.createElement('div');
      tip.className = 'slot-tooltip';
      tip.textContent = 'Number of lyrics matching your current clip and difficulty settings';
      document.body.appendChild(tip);
      const rect = poolHelpEl.getBoundingClientRect();
      tip.style.top = `${rect.bottom + window.scrollY + 4}px`;
      tip.style.left = `${rect.left + window.scrollX + rect.width / 2 - tip.offsetWidth / 2}px`;
    });
    poolHelpEl.addEventListener('mouseleave', () => {
      tip?.remove();
      tip = null;
    });
  }
}

function calcClipRange(range: [number, number]): [number, number] {
  const start = Math.max(0, range[0] - 0.5);
  const end = range[1] + 1;
  return [start, end];
}

function updateLyricMarker(): void {
  const marker = document.getElementById('bubudle-lyric-marker');
  if (!marker || !current) return;
  const clipDur = clipRange[1] - clipRange[0];
  if (clipDur <= 0) return;
  const lyricStart = current.range[0] - clipRange[0];
  const lyricEnd = current.range[1] - clipRange[0];
  const leftPct = Math.max(0, (lyricStart / clipDur) * 100);
  const widthPct = Math.min(100 - leftPct, ((lyricEnd - lyricStart) / clipDur) * 100);
  marker.style.left = `${leftPct}%`;
  marker.style.width = `${widthPct}%`;
}

// This counter is consecutive solves across Infinite and Daily, not the
// day-by-day streak the stats dialog shows, so the label has to say which.
function updateStreak(): void {
  const el = document.getElementById('bubudle-streak')!;
  if (streak > 0) {
    el.textContent = `Solves in a row: ${streak}`;
    el.title = 'Consecutive correct answers across Daily and Infinite. Your daily streak is in Stats.';
    el.style.display = '';
  } else {
    el.style.display = 'none';
  }
}

let seekDragging = false;

function initSeekSlider(): void {
  const slider = document.getElementById('bubudle-seek-slider') as HTMLInputElement | null;
  if (!slider) return;
  slider.addEventListener('mousedown', () => { seekDragging = true; });
  slider.addEventListener('touchstart', () => { seekDragging = true; });
  slider.addEventListener('change', () => {
    seekDragging = false;
    const clipDur = clipRange[1] - clipRange[0];
    if (clipDur > 0) {
      const t = clipRange[0] + (parseInt(slider.value, 10) / 1000) * clipDur;
      playFrom(t);
    }
  });
}

function updateSeekSlider(currentTime: number): void {
  if (seekDragging) return;
  const slider = document.getElementById('bubudle-seek-slider') as HTMLInputElement | null;
  const timeEl = document.getElementById('bubudle-time');
  const clipDur = clipRange[1] - clipRange[0];
  const relative = Math.max(0, Math.min(currentTime - clipRange[0], clipDur));
  if (slider && clipDur > 0) {
    slider.value = String(Math.round((relative / clipDur) * 1000));
    setClipProgress(relative / clipDur);
  }
  if (timeEl) {
    // Past the clip (the song plays on after the answer), it's the song's own time.
    const shown = checked && currentTime > clipRange[1] ? currentTime : relative;
    const mins = Math.floor(shown / 60);
    const secs = Math.floor(shown % 60);
    timeEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
  }
}

function initVolume(): void {
  const slider = document.getElementById('bubudle-volume-slider') as HTMLInputElement | null;
  if (slider) {
    slider.value = String(Math.round(player.getVolume() * 100));
    slider.addEventListener('input', () => {
      const vol = parseInt(slider.value, 10) / 100;
      player.setVolume(vol);
      setStorage('volume', String(vol));
    });
  }
}
