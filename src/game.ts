import {
  Song, Slot, SlotBase, SlotState, LyricToken, MappingEntry,
  MEMBER_COLORS, MEMBER_COLORS_OFFICIAL, MEMBER_MAPPING,
} from './types';
import { mapToLabel } from './labels';
import { slotState, applySlotClasses } from './answer';
import { prefs } from './prefs';
import {
  getStorage, setStorage, saveHistory, loadChoicesForSong, saveChoicesForSong,
  loadCheckedForSong, loadHistory, saveCheckedForSong, saveTries, type HistRecord, type TryLine, type TryPlay,
} from './storage';
import * as player from './player';
import { state, songPageTitle, getActivePool, setActivePool } from './game-state';
import { slotFor } from './slot-graph';
import { revealClasses, applyClasses, Reveal } from './reveal';
import { lyricPresentation, applyLyricPresentation } from './lyric-view';
import { addMarks, clearMarks } from './feat-marks';
import { histDate, isPerfectPlay } from './hist';
import { setPressed } from './a11y';
import { announce } from './notice';
import { inkOn } from './motion';
import { createFirstTries } from './first-tries';
import { arrayEqual, toTimeStr } from './utils';

// Re-exported so existing imports (`import { state } from './game'`) keep
// working while non-player consumers can switch to the leaner `./game-state`.
export { state, getSongTitle, getActivePool, setActivePool } from './game-state';

const AUTOSAVE_INTERVAL = 2000;

export function getGroupColors(group: string): Record<number, string> {
  const useOfficial = document.documentElement.classList.contains('palette-official');
  if (useOfficial && MEMBER_COLORS_OFFICIAL[group]) {
    return MEMBER_COLORS_OFFICIAL[group];
  }
  return MEMBER_COLORS[group] ?? {};
}

/** Recompute inline colors on active slot buttons and revealed subgroup lyrics. */
export function refreshPaletteColors(): void {
  const groupColors = getGroupColors(state.group);

  document.querySelectorAll<HTMLElement>('.slot-body button[data-value].active').forEach((btn) => {
    const btnMembers = btn.dataset.value!.split(',').map(Number);
    const colors = btnMembers.map((m) => groupColors[m]).filter(Boolean);
    if (!colors.length) return;
    btn.style.setProperty('--member-accent', colors.length === 1
      ? colors[0]
      : `linear-gradient(135deg, ${colors.join(', ')})`);
    btn.style.setProperty('--member-accent-border', colors[0] ?? '');
  });

  for (const lyric of state.lyrics) {
    if (!lyric.element || !lyric.element.classList.contains('lyric-gradient')) continue;
    // In JP multi-part mode, the visible gradient reflects the currently-active sub-part, not part 0.
    let ans = lyric.mapping?.ans;
    if (state.jpLyrics && lyric.jpParts && lyric.activeJpPartId != null) {
      const active = lyric.jpParts.find((p) => p.id === lyric.activeJpPartId);
      if (active?.ans) ans = active.ans;
    }
    if (!ans || ans.length < 2) continue;
    const colors = ans.map((a) => groupColors[a]).filter(Boolean);
    if (colors.length < 2) continue;
    lyric.element.style.setProperty('--gradient', `linear-gradient(90deg, ${colors.join(', ')})`);
    lyric.element.style.setProperty('--glow1', colors[0]);
    lyric.element.style.setProperty('--glow2', colors[Math.floor(colors.length / 2)]);
    lyric.element.style.setProperty('--glow3', colors[colors.length - 1]);
  }
  changed();
}

// ─── Change notice ──────────────────────────────────────────────────
// The new look draws from the same slots as classic's board. Everything below
// that changes what a view shows ends by calling changed(), so whichever view
// didn't make the change can catch up.
const changeListeners = new Set<() => void>();

/** Run `fn` after any pick, check, reveal, reset or setting change. It can run
 *  many times in one go (restoring picks), so listeners should batch. */
export function onGameChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function changed(): void {
  changeListeners.forEach((fn) => fn());
}

// ─── State ──────────────────────────────────────────────────────────
let autosaveTimer: ReturnType<typeof setInterval> | null = null;

// ─── Initialization ─────────────────────────────────────────────────
export function initGameState(): void {
  loadPlaySettings();
  autosaveTimer = setInterval(storeChoices, AUTOSAVE_INTERVAL);
  addEventListener('pagehide', storeChoices);
}

export function destroyGameState(): void {
  if (autosaveTimer) clearInterval(autosaveTimer);
  removeEventListener('pagehide', storeChoices);
}

// ─── Song Loading ───────────────────────────────────────────────────
export function loadSong(song: Song): void {
  if (state.song) storeChoices();

  _monotonicTime = -1;
  resetFullComboTracking();
  state.loaded = new Date();
  state.song = song;
  state.group = song.group;
  state.mapping = song.mapping ?? [];
  setActivePool(song.singers);
  state.assObjectURL = '';
  state.slots = makeSlotsFromBase(song.slotsBase);
  tries.open(state.slots);
  state.lyrics = makeLyricsFromBase(song.lyricsBase);

  // default to lowest available diff
  for (let i = 1; i <= 3; i++) {
    if (getNumSlotsDiff(i) > 0) {
      state.diff = i;
      break;
    }
  }

  // load saved diff, clamped to valid range for this song
  const savedDiff = getStorage('diff');
  if (savedDiff) state.diff = Math.min(parseInt(savedDiff, 10), getMaxDiff());

  const src = audioSources(song);
  player.loadSong(src.ogg, src.m4a, src.fallback);
}

/**
 * Where a song's audio is served from. By default every client streams through the
 * Cloudflare audio worker (VITE_SOUND_BASE) so all traffic flows through Cloudflare for
 * analytics; for anime the worker serves R2, else it proxies the GitHub Releases origin
 * and rewrites the Content-Type/Disposition iOS Safari rejects. VITE_SOUND_BASE_GH is the
 * GitHub-direct base kept as a backup: visiting with ?sound=gh (persisted; ?sound=cf
 * clears it) serves NON-iOS clients straight from GitHub. iOS always stays on the worker —
 * GH Releases' headers break iOS Safari playback. Falls back to local sound/ when no base
 * is set (dev). Bubudle prepares upcoming clips from these same URLs, so the player can
 * match them when the song comes up.
 */
export function audioSources(song: Song): { ogg: string; m4a: string; fallback?: { ogg: string; m4a: string } } {
  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Mac') && 'ontouchend' in document);
  const soundPref = new URLSearchParams(location.search).get('sound');
  if (soundPref === 'gh' || soundPref === 'cf') setStorage('soundSrc', soundPref);
  const ghBase = import.meta.env.VITE_SOUND_BASE_GH;
  const useGh = !isIOS && getStorage('soundSrc') === 'gh' && !!ghBase;
  const soundBase = useGh ? ghBase : import.meta.env.VITE_SOUND_BASE;
  const base = import.meta.env.BASE_URL;
  const resolveWith = (b: string | undefined, path: string) =>
    b ? b + path.replace(/^sound\/(?:[^/]+\/)?/, '') : base + path;
  const resolveAudio = (path: string) => resolveWith(soundBase, path);
  // iOS Safari can't decode Opus-in-Ogg — pass the .m4a sibling so Howler
  // falls through to AAC when Ogg isn't playable.
  const m4aPath = song.ogg.replace(/\.ogg$/, '.m4a');
  // Auto-retry: non-iOS clients on the worker fall back to GitHub-direct if the
  // worker load fails. (iOS can't use GH direct; GH-direct clients have no further
  // fallback.)
  const fallback =
    !isIOS && !useGh && ghBase
      ? { ogg: resolveWith(ghBase, song.ogg), m4a: resolveWith(ghBase, m4aPath) }
      : undefined;
  return { ogg: resolveAudio(song.ogg), m4a: resolveAudio(m4aPath), fallback };
}

export function makeSlotsFromBase(bases: SlotBase[]): Slot[] {
  return bases.map((base) => ({
    id: base.id,
    mapping: base.mapping,
    range: base.mapping.range,
    ans: base.mapping.ans ?? [],
    diff: base.mapping.diff ?? 1,
    active: false,
    revealed: false,
    choices: [],
    state: SlotState.Idle,
    element: null,
  }));
}

function makeLyricsFromBase(bases: LyricToken[]): LyricToken[] {
  return bases.map((base) => ({
    ...base,
    active: base.mapping ? false : undefined,
    element: undefined,
  }));
}

// ─── Tick (called every animation frame) ────────────────────────────
// Strictly monotonic time: never allow backward jumps unless a genuine
// user-initiated seek is signalled via `didSeek`. This prevents HTML5
// audio's occasional currentTime=0 glitches from briefly deactivating
// all slots (the root cause of the slot-flash bug).
let _monotonicTime = -1;

export function tick(rawTime: number, didSeek = false): void {
  // Guard against NaN/non-finite values from Howler
  if (!isFinite(rawTime) || rawTime < 0) return;

  if (didSeek) {
    // Genuine seek — accept the new position unconditionally
    _monotonicTime = rawTime;
  } else if (_monotonicTime >= 0 && rawTime < _monotonicTime) {
    // Backward jump without seek — Howler jitter or audio glitch, clamp
    rawTime = _monotonicTime;
  } else {
    _monotonicTime = rawTime;
  }

  highlightSlots(rawTime);
  highlightLyrics(rawTime);
}

function highlightSlots(time: number): void {
  // Batch: collect all changes first, then apply together in one pass
  // to avoid intermediate repaints where old slot is deactivated before new one activates.
  const toActivate: Slot[] = [];
  const toDeactivate: Slot[] = [];
  for (const slot of state.slots) {
    const active = slot.range[0] <= time && time < slot.range[1];
    if (active && !slot.active) toActivate.push(slot);
    else if (!active && slot.active) toDeactivate.push(slot);
  }
  // Activate first, then deactivate — new slot lights up before old one fades
  for (const slot of toActivate) activateSlot(slot);
  for (const slot of toDeactivate) deactivateSlot(slot);
}

function highlightLyrics(time: number): void {
  let playSFX = false;
  for (const lyric of state.lyrics) {
    if (!lyric.element || !lyric.mapping) continue;
    const range = (state.jpLyrics && lyric.rangeJp) ? lyric.rangeJp : lyric.mapping.range;
    const active = range[0] <= time && time < range[1];

    if (active && !lyric.active) {
      lyric.element.classList.add('lyric-active');
      lyric.active = true;

      if (state.autoscroll) {
        if (lyric.src !== 'calls' || callsOnScreen()) {
          scrollLyric(lyric);
        }
      }

      if (lyric.src === 'calls' && state.callSFX && callsOnScreen()) {
        playSFX = true;
      }

      if (lyric.mapping.kdur != null) {
        lyric.element.classList.add('karaoke');
        lyric.element.style.transition =
          `text-shadow ${lyric.mapping.kdur / 150}s, color ${lyric.mapping.kdur / 100}s`;
      }
    } else if (!active && lyric.active) {
      lyric.element.classList.remove('lyric-active');
      lyric.active = false;
      if (lyric.mapping.kdur != null) {
        lyric.element.style.transition = '';
      }
    }

    // JP multi-part: recolor the visible first-part element as each sub-part plays.
    if (state.jpLyrics && lyric.jpParts && lyric.element) {
      const sub = lyric.jpParts.find((p) => p.range[0] <= time && time < p.range[1])
        ?? lyric.jpParts[0];
      if (sub.id !== lyric.activeJpPartId) {
        lyric.activeJpPartId = sub.id;
        applyRevealClasses(lyric.element, sub);
      }
    }
  }

  if (playSFX) player.playCallSFX();
}

function activateSlot(slot: Slot): void {
  slot.element?.classList.add('slot-active');
  slot.active = true;
  if (state.autoscroll && slot.diff <= state.diff) {
    requestAnimationFrame(() => scrollSlot(slot));
  }
}

function deactivateSlot(slot: Slot): void {
  slot.element?.classList.remove('slot-active');
  slot.active = false;
}

// ─── Scrolling ──────────────────────────────────────────────────────
function scrollSlot(slot: Slot): void {
  if (!slot.element) return;
  const now = performance.now();
  if (state.scrollSlotLock != null && state.scrollSlotLock > now) return;
  if (Date.now() - state.controls.lastSlotScroll <= 1000) return;

  const container = document.getElementById('slots-container');
  if (!container) return;

  const dur = 1000 * Math.min(1, slot.range[1] - slot.range[0]);
  const slotsEl = document.getElementById('slots');
  if (!slotsEl) return;

  const slotPos = slot.element.offsetTop - slotsEl.offsetTop;
  const scrollTop = container.scrollTop;
  const scrollBottom = scrollTop + 0.7 * container.clientHeight;

  // Instant scroll (not 'smooth') — smooth-scroll's compositor work over
  // its 300–1000ms duration overlapped with slot-activation transitions and
  // caused intermittent paint flicker. Snapping the scroll position avoids it.
  if (slotPos < scrollTop) {
    container.scrollTo({ top: slotPos, behavior: 'auto' });
  } else if (slotPos > scrollBottom) {
    container.scrollTo({
      top: slotPos - (scrollBottom - scrollTop) / 1.4,
      behavior: 'auto',
    });
  }

  state.scrollSlotLock = now + dur;
}

function scrollLyric(lyric: LyricToken): void {
  if (!lyric.element || !lyric.mapping) return;
  const now = performance.now();
  if (state.scrollLyricLock != null && state.scrollLyricLock > now) return;
  if (Date.now() - state.controls.lastLyricScroll <= 1000) return;

  // The sheet sits in whichever view is showing; its parent is what scrolls.
  const lyricsEl = document.getElementById('lyrics');
  const container = lyricsEl?.parentElement;
  if (!lyricsEl || !container) return;

  const dur = 1000 * Math.min(1, lyric.mapping.range[1] - lyric.mapping.range[0]);

  const lyricPos = lyric.element.offsetTop - lyricsEl.offsetTop;
  const scrollTop = container.scrollTop;
  const scrollBottom = scrollTop + 0.6 * container.clientHeight;

  if (lyricPos < scrollTop) {
    container.scrollTo({ top: lyricPos, behavior: 'auto' });
  } else if (lyricPos > scrollBottom) {
    container.scrollTo({
      top: lyricPos - (scrollBottom - scrollTop) / 1.2,
      behavior: 'auto',
    });
  }

  state.scrollLyricLock = now + dur;
}

// ─── Game Actions ───────────────────────────────────────────────────
export function checkSlot(slot: Slot): void {
  if (!slot.element) return;

  slot.state = slotState(slot.choices, slot.ans);
  applySlotClasses(slot);

  revealLyrics();
  updateMeter();
  saveHist();
  recordTries([slot]);
  const result = { [SlotState.Correct]: 'right', [SlotState.Wrong]: 'wrong', [SlotState.Idle]: 'nothing picked' }[slot.state];
  announce(`Line at ${toTimeStr(slot.range[0], 1, 0.7)}: ${result}`);
  changed();
}

/** Take a line's right/wrong mark off, for a pick changed after checking. */
export function clearMark(slot: Slot): void {
  if (slot.state === SlotState.Idle) return;
  slot.state = SlotState.Idle;
  if (slot.element) applySlotClasses(slot);
  revealLyrics();
  updateMeter();
  changed();
}

/** Remember every pick and mark. Returns a function that puts them back on
 *  the same song, for undoing a reset. */
export function snapshotPicks(): () => void {
  const songId = state.song?.id;
  const ofRun = run;
  const ofTries = tries.save();
  const ofShown = shown;
  const saved = state.slots.map((s) => ({ choices: [...s.choices], mark: s.state, revealed: s.revealed }));
  return () => {
    if (state.song?.id !== songId || state.slots.length !== saved.length) return;
    resetChoices();
    state.slots.forEach((slot, i) => {
      for (const id of saved[i].choices) {
        const btn = slot.element?.querySelector<HTMLElement>(`[data-value="${id}"]`);
        if (btn) toggleChoice(btn, slot);
      }
      slot.state = saved[i].mark;
      if (slot.element) applySlotClasses(slot);
      if (saved[i].revealed) toggleReveal(slot, true);
    });
    run = ofRun;
    tries.restore(ofTries);
    shown = ofShown;
    revealLyrics();
    updateMeter();
    storeChoices();
    changed();
  };
}

export function checkChoices(): void {
  if (!state.slots.some((s) => s.choices.length > 0)) {
    resetChoices();
    announce('Nothing picked yet');
    return;
  }

  for (const slot of state.slots) {
    if (slot.diff > state.diff) continue;
    if (!slot.element) continue;

    slot.state = slotState(slot.choices, slot.ans);
    applySlotClasses(slot);
  }

  revealLyrics();
  updateMeter();
  saveHist();
  recordTries(state.slots.filter((s) => s.diff <= state.diff));
  announce(`${getNumCorrectSlots()} of ${getNumSlotsDiff(state.diff)} lines right`);
  changed();
}

export function resetChoices(): void {
  for (const slot of state.slots) {
    slot.element?.classList.remove('slot-wrong', 'slot-correct', 'slot-active');
    slot.active = false;
    slot.revealed = false;
    slot.choices = [];
    slot.state = SlotState.Idle;
    // clear button active states
    slot.element?.querySelectorAll('button.active').forEach((btn) =>
      setPressed(btn, false),
    );
  }
  run = null;
  shown = new WeakSet();
  tries.clear();
  resetFullComboTracking();
  revealLyrics();
  updateMeter();
  storeChoices();
  changed();
}

/** A singer pressed by the player, as opposed to picks being put back. */
export function pickSinger(button: HTMLElement, slot: Slot): void {
  if (countsTries()) {
    tries.pick(slot.id, { time: player.getCurrentTime(), now: performance.now() },
      player.isPlaying() && !slot.choices.length && !slot.revealed);
  }
  toggleChoice(button, slot);
}

export function toggleChoice(button: HTMLElement, slot: Slot): void {
  const memberIds = Object.keys(MEMBER_MAPPING[state.group]).map(Number).sort((a, b) => a - b);
  const active: Record<number, boolean> = {};
  for (const id of memberIds) active[id] = false;
  for (const c of slot.choices) active[c] = true;

  // Collect disabled member IDs so we never activate them
  const slotEl = slot.element!;
  const disabledMembers = new Set<number>();
  slotEl.querySelectorAll<HTMLElement>('.slot-body button.disabled[data-value]').forEach((btn) => {
    const ids = btn.dataset.value!.split(',').map(Number);
    if (ids.length === 1) disabledMembers.add(ids[0]);
  });

  const members = button.dataset.value!.split(',').map(Number);
  const isActive = !button.classList.contains('active');
  for (const m of members) {
    if (!disabledMembers.has(m)) active[m] = isActive;
  }

  // sync all buttons in this slot
  const groupColors = getGroupColors(state.group);
  slotEl.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    if (btn.classList.contains('disabled')) return;
    const btnMembers = btn.dataset.value!.split(',').map(Number);
    const allActive = btnMembers.every((m) => active[m]);
    setPressed(btn, allActive);
    if (allActive) {
      const colors = btnMembers.map((m) => groupColors[m]).filter(Boolean);
      btn.style.setProperty('--member-accent', colors.length === 1
        ? colors[0]
        : `linear-gradient(135deg, ${colors.join(', ')})`);
      btn.style.setProperty('--member-accent-border', colors[0] ?? '');
      btn.style.setProperty('--member-ink', colors.length === 1 ? inkOn(colors[0]) : '#fff');
    } else {
      btn.style.removeProperty('--member-accent');
      btn.style.removeProperty('--member-accent-border');
    }
  });

  slot.choices = [];
  for (const id of memberIds) {
    if (active[id]) slot.choices.push(id);
  }
  changed();
}

export function toggleReveal(slot: Slot, val?: boolean): void {
  slot.revealed = val ?? !slot.revealed;
  if (slot.revealed && countsTries()) tries.show(slot.id);
  if (slot.revealed && slot.state !== SlotState.Correct) shown.add(slot);
  if (!slot.element) return;

  const revealBtn = slot.element.querySelector<HTMLElement>('.reveal-button');
  const revealOffBtn = slot.element.querySelector<HTMLElement>('.reveal-off-button');

  if (slot.revealed) {
    revealBtn?.style.setProperty('display', 'none');
    revealOffBtn?.style.setProperty('display', '');
    const ans = slot.ans.map(String);
    slot.element.querySelectorAll<HTMLElement>('.slot-body button').forEach((btn) => {
      const members = btn.dataset.value!.split(',');
      if (members.every((m) => ans.includes(m))) {
        btn.classList.add('revealed');
      }
    });
  } else {
    revealBtn?.style.setProperty('display', '');
    revealOffBtn?.style.setProperty('display', 'none');
    slot.element.querySelectorAll('.revealed').forEach((btn) =>
      btn.classList.remove('revealed'),
    );
  }
  revealLyrics();
  changed();
}

export function toggleGlobalReveal(val?: boolean): void {
  state.globalReveal = val ?? !state.globalReveal;
  for (const slot of state.slots) toggleReveal(slot, state.globalReveal);
  changed();
}

export function toggleHints(val?: boolean): void {
  state.hints = val ?? !state.hints;
  document.body.classList.toggle('hints-on', state.hints);
  changed();
}

export function toggleInline(val?: boolean): void {
  state.inline = val ?? !state.inline;
  document.body.classList.toggle('inline-on', state.inline);
}

// ─── Difficulty ─────────────────────────────────────────────────────
export function toggleDiff(val?: number): void {
  if (val != null) {
    state.diff = val;
  } else {
    const maxDiff = getMaxDiff();
    if (state.diff === maxDiff) {
      for (let i = 1; i <= 3; i++) {
        if (getNumSlotsDiff(i) > 0) { state.diff = i; break; }
      }
    } else {
      state.diff++;
      while (state.diff <= maxDiff && getNumSlotsDiff(state.diff) === getNumSlotsDiff(state.diff - 1)) {
        state.diff++;
      }
      if (state.diff > maxDiff) state.diff = maxDiff;
    }
  }

  // Nothing to slide while another view covers the board: heights all read 0.
  if (!document.getElementById('slots')?.offsetParent) {
    for (const { element: el, diff } of state.slots) {
      if (el) el.style.display = diff <= state.diff ? '' : 'none';
    }
    updateMeter();
    changed();
    return;
  }

  // Animate only the slots that are changing state, like jQuery did:
  //   data('diff') == state.diff  → slideDown (newly revealed)
  //   data('diff') > state.diff   → slideUp (newly hidden)
  // Already-visible and already-hidden slots are left alone.

  // Phase 1: batch all DOM reads
  const toShow: { el: HTMLElement; targetH: number }[] = [];
  const toHide: { el: HTMLElement; currentH: number }[] = [];

  for (const slot of state.slots) {
    const el = slot.element;
    if (!el) continue;
    const isHidden = el.style.display === 'none' || el.dataset.slidingUp === '1';
    const shouldShow = slot.diff <= state.diff;

    if (shouldShow && isHidden) {
      // Briefly un-hide to measure natural height
      el.style.display = '';
      el.style.height = 'auto';
      toShow.push({ el, targetH: el.offsetHeight });
    } else if (!shouldShow && !isHidden) {
      toHide.push({ el, currentH: el.offsetHeight });
    }
  }

  // Phase 2: start all animations (no more reads after this)
  for (const { el, targetH } of toShow) {
    slideDown(el, targetH, 500);
  }
  for (const { el, currentH } of toHide) {
    slideUp(el, currentH, 500);
  }

  updateMeter();
  changed();
}

export function getNumSlotsDiff(diff: number): number {
  return state.slots.filter((s) => s.diff <= diff).length;
}

function getMaxDiff(): number {
  let max = 1;
  for (const m of state.mapping) max = Math.max(max, m.diff ?? 1);
  return max;
}

export function getDiffLabel(diff = state.diff): string {
  if (diff === 1) return 'Normal';
  if (diff === 2) return 'Hard';
  return 'Insane';
}

// ─── Settings Toggles ───────────────────────────────────────────────
export function toggleAutoscroll(val?: boolean): void {
  state.autoscroll = val ?? !state.autoscroll;
  changed();
  if (state.autoscroll) {
    // Clear scroll locks so the jump happens immediately
    state.scrollSlotLock = null;
    state.scrollLyricLock = null;
    state.controls.lastSlotScroll = 0;
    state.controls.lastLyricScroll = 0;
    const activeSlot = state.slots.find((s) => s.active && s.diff <= state.diff);
    if (activeSlot) scrollSlot(activeSlot);
    const activeLyric = state.lyrics.find((l) => l.active && l.element);
    if (activeLyric) scrollLyric(activeLyric);
  }
}

export function toggleThemed(val?: boolean): void {
  state.themed = val ?? !state.themed;
}

export function cycleLyricsMode(): number {
  state.lyricsMode = (state.lyricsMode + 1) % 3;
  if (state.lyricsMode === 1 && window.innerWidth <= 1000) {
    state.lyricsMode = 2;
  }
  return state.lyricsMode;
}

export function setLyricsMode(mode: number): void {
  state.lyricsMode = mode;
}

export function toggleCalls(val?: boolean): void {
  state.calls = val ?? !state.calls;
  changed();
}

/** Classic prints calls only on its full lyric sheet; the new look's sheet is always up. */
function callsOnScreen(): boolean {
  return state.calls && (state.lyricsMode === 2 || document.documentElement.classList.contains('nx'));
}

export function toggleCallSFX(val?: boolean): void {
  state.callSFX = val ?? !state.callSFX;
}

export function hasJpLyrics(): boolean {
  return state.lyrics.some((l) => l.textJp != null && l.textJp !== '');
}

/** Walk all elements that were rendered with both name+name_jp data
 *  attributes and rewrite their textContent to match the current toggle.
 *  Called from toggleJpLyrics so sidebar / header / results all stay in
 *  sync without re-rendering. */
function refreshSongTitleElements(): void {
  const els = document.querySelectorAll<HTMLElement>('[data-song-name-jp]');
  els.forEach((el) => {
    const en = el.dataset.songName ?? '';
    const jp = el.dataset.songNameJp ?? '';
    el.textContent = state.jpLyrics && jp ? jp : en;
  });
}

export function toggleJpLyrics(val?: boolean): void {
  state.jpLyrics = val ?? !state.jpLyrics;
  for (const lyric of state.lyrics) {
    if (!lyric.element || lyric.type !== 'lyric') continue;
    applyLyricPresentation(lyric.element, lyricPresentation(lyric, state.jpLyrics));
    // Reset per-sub-part tracking; revealLyrics below re-applies correct classes.
    lyric.activeJpPartId = undefined;
  }
  refreshSongTitleElements();
  // Also keep the document title (browser tab) in sync with the toggle.
  if (state.song) document.title = songPageTitle(state.song);
  revealLyrics();
  changed();
}

// ─── Lyrics Reveal ──────────────────────────────────────────────────

/** Build the reveal decision for a mapping from the live game state. The
 *  impure inputs (palette colours, the resolved slot) are gathered here; the
 *  decision itself lives in the pure `revealClasses`. */
function revealForMapping(mapping: MappingEntry): Reveal {
  const slot = slotFor(mapping.id);
  return revealClasses(mapping, {
    songRoster: state.song?.singers ?? [],
    activePool: getActivePool(),
    slotRevealed: !!slot && (slot.revealed || slot.state === SlotState.Correct),
    colors: getGroupColors(state.group),
    title: mapping.ans ? mapToLabel(state.group, mapping.ans) : '',
  });
}

/** Apply reveal coloring for the given mapping, or clear it if not yet revealed. */
export function applyRevealClasses(element: HTMLElement, mapping: MappingEntry): void {
  applyClasses(element, revealForMapping(mapping));
}

export function revealLyrics(): void {
  for (const lyric of state.lyrics) {
    if (!lyric.element || !lyric.mapping || !lyric.mapping.ans) continue;
    // In JP mode, multi-part lines are re-colored per sub-part by highlightLyrics,
    // so pick whichever sub-part is currently tracked to keep classes consistent.
    let mapping = lyric.mapping;
    if (state.jpLyrics && lyric.jpParts) {
      const active = lyric.jpParts.find((p) => p.id === lyric.activeJpPartId);
      if (active) mapping = active;
    }
    applyRevealClasses(lyric.element, mapping);
  }
}

// ─── Meter ──────────────────────────────────────────────────────────
let _prevAllCorrect = false;
let _prevCorrect = 0;
let _fullComboTimer: number | undefined;

export function updateMeter(): void {
  const meterEl = document.querySelector<HTMLElement>('.meter');
  if (!meterEl) return;
  const correct = getNumCorrectSlots();
  const total = getNumSlotsDiff(state.diff);
  meterEl.textContent = `${correct} / ${total}`;
  const allCorrect = total > 0 && correct === total;
  meterEl.classList.toggle('all-correct', allCorrect);
  // Only celebrate when `correct` went up to meet `total` — not when `total`
  // came down (e.g., cycling difficulty back to a level that's already cleared).
  if (allCorrect && !_prevAllCorrect && correct > _prevCorrect) showFullCombo();
  _prevAllCorrect = allCorrect;
  _prevCorrect = correct;
}

export function resetFullComboTracking(): void {
  _prevAllCorrect = false;
  _prevCorrect = 0;
}

function showFullCombo(): void {
  const el = document.querySelector<HTMLElement>('.full-combo-banner');
  if (!el) return;
  el.classList.remove('show');
  // force reflow so re-adding the class restarts the animation
  void el.offsetWidth;
  el.classList.add('show');
  if (_fullComboTimer) window.clearTimeout(_fullComboTimer);
  _fullComboTimer = window.setTimeout(() => el.classList.remove('show'), 2400);
}

function getNumCorrectSlots(): number {
  return state.slots.filter(
    (s) => s.diff <= state.diff && s.state === SlotState.Correct,
  ).length;
}

// ─── Persistence ────────────────────────────────────────────────────
function loadPlaySettings(): void {
  player.setVolume(prefs.volume.get());
  state.autoscroll = prefs.autoscroll.get();
  state.themed = prefs.themed.get();
  state.lyricsMode = prefs.lyricsMode.get();
  state.calls = prefs.calls.get();
  state.callSFX = prefs.callSFX.get();
  state.jpLyrics = prefs.jpLyrics.get();

  state.hints = prefs.hints.get();
  document.body.classList.toggle('hints-on', state.hints);

  state.inline = prefs.inline.get();
  document.body.classList.toggle('inline-on', state.inline);
}

export function restoreChoices(): void {
  if (!state.song) return;
  const choices = loadChoicesForSong(state.song.id);
  if (Object.keys(choices).length === 0) return;

  for (const slot of state.slots) {
    const key = hashSlot(slot);
    const saved = choices[key];
    if (!saved || !slot.element) continue;

    for (const choice of saved) {
      if (!state.singers.includes(choice)) continue;
      const btn = slot.element.querySelector<HTMLElement>(
        `[data-value="${choice}"]`,
      );
      if (btn) toggleChoice(btn, slot);
    }
    if (slot.choices.length && countsTries()) tries.restored(slot.id);
  }
}

/** Mark the lines whose picks were already checked on an earlier visit. A pick
 *  that's been changed since, or never checked, stays unmarked. */
export function restoreMarks(): void {
  if (!state.song || state.editMode) return;
  const checked = loadCheckedForSong(state.song.id);
  let any = false;
  for (const slot of state.slots) {
    if (slot.state !== SlotState.Idle || !slot.choices.length) continue;
    if (!arrayEqual(checked[hashSlot(slot)] ?? [], slot.choices)) continue;
    slot.state = slotState(slot.choices, slot.ans);
    applySlotClasses(slot);
    any = true;
  }
  if (!any) return;
  _prevAllCorrect = true;   // cleared before, so not a full combo now
  revealLyrics();
  updateMeter();
  changed();
}

// What storeChoices last wrote, so the autosave tick can skip the storage
// round trip when no pick has changed since.
let lastStoredPicks: string | null = null;

export function storeChoices(): void {
  if (!state.song || state.editMode || !state.recordProgress) return;
  const picks = JSON.stringify([state.song.id, state.slots.map((s) => [hashSlot(s), s.choices, s.state])]);
  if (picks === lastStoredPicks) return;
  // Merge into the song's existing selections rather than replacing them.
  // The play page holds every slot in state.slots, so this rewrites the whole
  // map; bubudle holds only the current line, so merging lets each answered
  // line accumulate into the song instead of clobbering the rest. Looking at a
  // line there, or guessing it wrong, leaves the song's own pick alone.
  const mapped = loadChoicesForSong(state.song.id);
  for (const slot of state.slots) {
    if (state.oneLineBoard && slotState(slot.choices, slot.ans) !== SlotState.Correct) continue;
    mapped[hashSlot(slot)] = slot.choices;
  }
  // A failed write (quota) leaves the marker alone so the next tick retries.
  if (saveChoicesForSong(state.song.id, mapped) && storeChecked(state.song.id)) lastStoredPicks = picks;
}

function storeChecked(songId: string): boolean {
  if (state.oneLineBoard) return true;
  const before = loadCheckedForSong(songId);
  const checked: Record<string, number[]> = {};
  for (const slot of state.slots) {
    const key = hashSlot(slot);
    // Classic leaves a mark up after the pick under it changes, so a mark only
    // counts if it still fits. An unmarked line keeps what's known of its pick.
    const known = slot.state === SlotState.Idle
      ? arrayEqual(before[key] ?? [], slot.choices)
      : slot.state === slotState(slot.choices, slot.ans);
    if (known && slot.choices.length) checked[key] = slot.choices;
  }
  return saveCheckedForSong(songId, checked);
}

function hashSlot(slot: Slot): string {
  return `${slot.range[0]}/${slot.range[1]}`;
}

/** A line's position in a play of its song at the easiest setting that shows it. */
export function songLineIndex(song: Pick<Song, 'slotsBase'>, slot: Pick<Slot, 'range' | 'diff'>): number {
  const level = Math.max(1, slot.diff);
  return song.slotsBase
    .filter(({ mapping }) => (mapping.diff ?? 1) <= level)
    .findIndex(({ mapping }) => mapping.range[0] === slot.range[0] && mapping.range[1] === slot.range[1]);
}

/** One go at a song, from opening it or clearing its picks. Checking line by
 *  line is still one play, so each check updates the run's record. Levels ask
 *  different lines and keep a best each, so each gets its own. */
interface Run { board: Slot[]; records: Map<number, HistRecord>; done: HistRecord[] }
let run: Run | null = null;
/** Lines whose answer was shown in this go before they were right. */
let shown = new WeakSet<Slot>();

/** One go at the song on the board, or null before anything's been checked. */
export const thisRun = (): object | null => (run?.board === state.slots ? run : null);

/** What this run has put in the history so far. */
export function runRecords(): HistRecord[] {
  return run?.board === state.slots ? [...run.done, ...run.records.values()] : [];
}

function saveHist(): void {
  if (!state.song || !state.recordProgress) return;
  const about = { date: histDate(), songName: state.song.name, songId: state.song.id };
  let saved: boolean;
  if (state.oneLineBoard) {
    // Bubudle quizzes hard lines whatever the play page is set to, and every
    // answer there stands on its own.
    const slots = state.slots.map((s): [number[], number[]] => [s.choices, s.ans]);
    saved = saveHistory({ ...about, slots, ...(state.slots[0] ? { line: songLineIndex(state.song, state.slots[0]) } : {}) });
  } else {
    if (run?.board !== state.slots) run = { board: state.slots, records: new Map(), done: [] };
    const asked = state.slots.filter((s) => s.diff <= state.diff);
    let before = run.records.get(state.diff);
    const slots = asked.map((s, i): [number[], number[]] => {
      const [was] = before?.slots[i] ?? [[]];
      // A line got right counts for the run even if it's picked over later, and
      // a pick nobody has checked isn't an answer yet.
      const keep = slotState(was, s.ans) === SlotState.Correct || s.state === SlotState.Idle;
      return [keep ? was : [...s.choices], s.ans];
    });
    // Carrying on past midnight is play on the new day too.
    if (before && before.date !== about.date) { run.done.push(before); before = undefined; }
    const seen = asked.flatMap((s, i) => (shown.has(s) ? [i] : []));
    const record = { ...about, slots, ...(seen.length ? { shown: seen } : {}) };
    saved = saveHistory(record, before);
    if (saved) {
      run.records.set(state.diff, record);
      if (isPerfectPlay(record) && !seen.length) addMarks(clearMarks(state.song, new Date().getHours(), clearedAllLevels(state.song.id, about.date)));
    }
  }
  if (!saved) console.warn('Play history not saved: browser storage is full or unavailable.');
}

/** Whether every level of the song on the board has been cleared today. Levels that ask the same lines are one. */
function clearedAllLevels(songId: string, today: string): boolean {
  const sizes = new Set(state.slots.map((s) => state.slots.filter((t) => t.diff <= s.diff).length));
  if (sizes.size < 2) return false;
  for (const rec of loadHistory()) {
    if (rec.songId === songId && rec.date === today && !rec.shown && isPerfectPlay(rec)) sizes.delete(rec.slots.length);
  }
  return !sizes.size;
}

// ─── First tries ────────────────────────────────────────────────────
const tries = createFirstTries();
/** What each play's first tries were last saved as. */
const savedTries = new WeakMap<TryLine[], TryPlay>();

function countsTries(): boolean {
  if (!state.song || !state.recordProgress || state.oneLineBoard || state.editMode) return false;
  // Same song, new lines: the timing editor was open, and it shows every answer.
  if (!tries.isFor(state.slots)) tries.open(state.slots, true);
  return true;
}

/** Follow the song for answer times. `answers`: something else on the page is
 *  naming the singers. */
export function followTries(time: number, seek: boolean, answers: boolean): void {
  if (!countsTries()) return;
  tries.tick({
    time, seek, answers, now: performance.now(), rate: player.getRate(), level: state.diff, hidden: document.hidden,
  });
}

function recordTries(slots: Slot[]): void {
  if (!state.song || !countsTries()) return;
  const lines = tries.check(slots.map((s) => ({ id: s.id, picks: s.choices, ans: s.ans, shown: s.revealed })));
  if (!lines) return;
  const before = savedTries.get(lines);
  const play: TryPlay = { date: before?.date ?? histDate(), songId: state.song.id, lines: lines.map((l) => ({ ...l })) };
  if (saveTries(play, before)) savedTries.set(lines, play);
  else console.warn('First tries not saved: browser storage is full or unavailable.');
}

// ─── Slide Animations (Web Animations API) ─────────────────────────
// Mimics jQuery 1.12's slideDown/slideUp: animates height, padding,
// and margin so the entire box model collapses/expands smoothly.

function slideDown(el: HTMLElement, targetH: number, duration: number): void {
  // Cancel any running slide animation on this element
  el.getAnimations().forEach((a) => a.cancel());

  const cs = getComputedStyle(el);
  const pt = cs.paddingTop;
  const pb = cs.paddingBottom;
  const mt = cs.marginTop;
  const mb = cs.marginBottom;

  // Clear measurement inline styles
  el.style.height = '';
  el.style.overflow = 'hidden';

  const anim = el.animate([
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 },
    { height: `${targetH}px`, paddingTop: pt, paddingBottom: pb, marginTop: mt, marginBottom: mb, opacity: 1 },
  ], { duration, easing: 'ease' });

  anim.onfinish = () => {
    el.style.overflow = '';
  };
}

function slideUp(el: HTMLElement, currentH: number, duration: number): void {
  el.getAnimations().forEach((a) => a.cancel());
  el.dataset.slidingUp = '1';

  const cs = getComputedStyle(el);
  const pt = cs.paddingTop;
  const pb = cs.paddingBottom;
  const mt = cs.marginTop;
  const mb = cs.marginBottom;

  el.style.overflow = 'hidden';
  const anim = el.animate([
    { height: `${currentH}px`, paddingTop: pt, paddingBottom: pb, marginTop: mt, marginBottom: mb, opacity: 1 },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 },
  ], { duration, easing: 'ease' });

  anim.onfinish = () => {
    el.style.display = 'none';
    el.style.overflow = '';
    el.style.height = '';
    delete el.dataset.slidingUp;
  };

  anim.oncancel = () => {
    delete el.dataset.slidingUp;
  };
}

