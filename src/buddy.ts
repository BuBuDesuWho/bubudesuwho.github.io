import { getFavorite } from './favorite';
import { getStorage, setStorage, loadMasteryCache, masteryPct } from './storage';
import { setImgSrc } from './thumbs';
import { onUiMode, uiMode } from './ui-mode';

// Floating "buddy" portrait of the user's favorited member. Mounts on every
// page (called from main.ts). Currently only Aqours has portraits available
// (from schoolido.lu transparent cards) — other groups are no-ops until we
// have art for them.

const BUDDY_BASE = 'css/images/buddies/';
// Downsized WebP copies from scripts/build-thumbs.py; the PNG is the fallback.
const BUDDY_THUMB_BASE = 'css/images/thumbs/buddies/';
const SUPPORTED_GROUPS = new Set(['aqours']);
// Aqours uses ids 1–9 with normal/idolized art on disk.
const AQOURS_IDS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);

// Idolization (the second card art) unlocks at this much total mastery.
const IDOLIZE_THRESHOLD_PCT = 20;

const NAME_KEY: Record<string, Record<number, string>> = {
  aqours: {
    1: 'Chika', 2: 'You', 3: 'Riko', 4: 'Hanamaru', 5: 'Ruby',
    6: 'Yoshiko', 7: 'Dia', 8: 'Kanan', 9: 'Mari',
  },
};

// Per-session dismiss — persists across page nav within a tab via
// sessionStorage, but clears on a fresh visit so the buddy returns.
const DISMISS_KEY = 'buddy-dismissed';
function isDismissed(): boolean {
  try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
}
function setDismissed(): void {
  try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* private mode */ }
}

// "Idolized?" preference is sticky across visits — the user picks a side and
// stays there until they tap to flip again.
const SIDE_KEY = 'buddy-idolized';
function loadIdolized(): boolean {
  return getStorage(SIDE_KEY) === '1';
}
function saveIdolized(v: boolean): void {
  setStorage(SIDE_KEY, v ? '1' : '0');
}

const SIZE_KEY = 'buddy-size';
type BuddySize = 'small' | 'medium' | 'large' | 'xl';
const SIZE_ORDER: BuddySize[] = ['small', 'medium', 'large', 'xl'];
function loadSize(): BuddySize {
  const v = getStorage(SIZE_KEY) as BuddySize | null;
  return v && SIZE_ORDER.includes(v) ? v : 'medium';
}
function saveSize(s: BuddySize): void { setStorage(SIZE_KEY, s); }
function nextSize(s: BuddySize): BuddySize {
  return SIZE_ORDER[(SIZE_ORDER.indexOf(s) + 1) % SIZE_ORDER.length];
}
function sizeLetter(s: BuddySize): string {
  return s === 'small' ? 'S' : s === 'medium' ? 'M' : s === 'large' ? 'L' : 'XL';
}

const ANIM_KEY = 'buddy-anim';
function animOn(): boolean {
  // default ON; explicitly stored '0' turns it off
  return getStorage(ANIM_KEY) !== '0';
}
function saveAnim(on: boolean): void { setStorage(ANIM_KEY, on ? '1' : '0'); }

// Manual-position state — set when the user long-presses + drags the buddy
// to a custom spot. Sticky across pages/reloads so the placement persists.
//
// Stored as { right, bottom } from the viewport edges so the bottom-right
// corner is the anchor — size changes grow the wrap toward the top-left,
// keeping the control buttons (positioned right:0/26/52/78, bottom:8px)
// visually pinned in place across S/M/L/XL.
//
// Position is bucketed by viewport width so phone / narrow-window / wide
// each remember their own placement. Buckets mirror the CSS breakpoints:
// narrow ≤ 600 < medium ≤ 1199 < wide.
const POS_KEY = 'buddy-pos';
const HOLD_MS = 250;        // long-press threshold to enter drag mode
const MOVE_CANCEL_PX = 8;   // movement before threshold cancels the hold
type BuddyPos = { right: number; bottom: number };
type Bucket = 'narrow' | 'medium' | 'wide';
type PosMap = Partial<Record<Bucket, BuddyPos>>;
function bucket(): Bucket {
  const w = window.innerWidth;
  if (w <= 600) return 'narrow';
  if (w <= 1199) return 'medium';
  return 'wide';
}
function loadPosMap(): PosMap {
  const raw = getStorage(POS_KEY);
  if (!raw) return {};
  try {
    const p = JSON.parse(raw);
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      const out: PosMap = {};
      for (const k of ['narrow', 'medium', 'wide'] as const) {
        const v = p[k];
        if (v && typeof v.right === 'number' && typeof v.bottom === 'number') out[k] = v;
      }
      return out;
    }
  } catch { /* corrupt */ }
  return {};
}
function loadPos(): BuddyPos | null {
  return loadPosMap()[bucket()] ?? null;
}
function savePos(p: BuddyPos): void {
  const map = loadPosMap();
  map[bucket()] = p;
  setStorage(POS_KEY, JSON.stringify(map));
}
/** The narrowest gap in the top bar she fits in, with a little air either side. */
const BAR_GAP_PX = 56;

/** The middle of the widest gap between the top bar's own controls, or null
 *  when they fill it. Measured because each page puts its own things there. */
function barGap(): number | null {
  const bar = document.getElementById('nx-bar');
  if (!bar) return null;
  const spans = [...bar.querySelectorAll<HTMLElement>(':is(a, button, input, label):not([popover] *)')]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0)
    .sort((a, b) => a.left - b.left);
  let edge = 8;
  let best = { size: 0, middle: 0 };
  for (const { left, right } of spans) {
    if (left - edge > best.size) best = { size: left - edge, middle: (left + edge) / 2 };
    edge = Math.max(edge, right);
  }
  return best.size >= BAR_GAP_PX ? best.middle : null;
}

// Total Mastery for a member, from the cache stats.ts writes during render.
// Falls back to 0 if the user hasn't visited the stats page this session.
function totalMasteryPct(group: string, id: number): number {
  const m = loadMasteryCache().find(x => x.group === group && x.id === id);
  if (!m) return 0;
  return masteryPct(m.correct, m.totalLines);
}

export function initBuddy(): void {
  const fav = getFavorite();
  if (!fav) return;
  if (!SUPPORTED_GROUPS.has(fav.group)) return;
  if (fav.group === 'aqours' && !AQOURS_IDS.has(fav.id)) return;
  if (isDismissed()) return;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mount(fav.group, fav.id));
  } else {
    mount(fav.group, fav.id);
  }
}

function mount(group: string, id: number): void {
  if (document.getElementById('buddy')) return;
  const name = NAME_KEY[group]?.[id] ?? '';
  const masteryPct = totalMasteryPct(group, id);
  const canIdolize = masteryPct >= IDOLIZE_THRESHOLD_PCT;

  const wrap = document.createElement('div');
  wrap.id = 'buddy';
  wrap.className = `buddy size-${loadSize()}`;
  if (!animOn()) wrap.classList.add('anim-off');

  // Inner frame holds the image + carries the bob/flip animations so the
  // buttons (which live on the outer wrap) stay still.
  const frame = document.createElement('div');
  frame.className = 'buddy-frame';

  const img = document.createElement('img');
  img.className = 'buddy-img';
  img.alt = name ? `${name} buddy` : 'Buddy';
  img.draggable = false;

  // Idolization is gated — if locked, force non-idolized regardless of pref.
  let idolized = canIdolize && loadIdolized();
  const setSrc = () => {
    const name = `${group}/${id}-${idolized ? 'idolized' : 'normal'}`;
    setImgSrc(img, `${BUDDY_THUMB_BASE}${name}.webp`, `${BUDDY_BASE}${name}.png`);
  };
  setSrc();

  // Idolization toggle — small "I" button, locked at < 20% total mastery.
  const idolBtn = document.createElement('button');
  idolBtn.type = 'button';
  idolBtn.className = 'buddy-idol-btn';
  idolBtn.textContent = 'I';
  const refreshIdolBtn = () => {
    if (!canIdolize) {
      idolBtn.classList.add('locked');
      idolBtn.classList.remove('on');
      idolBtn.disabled = true;
      idolBtn.setAttribute('aria-pressed', 'false');
      idolBtn.title = `Idolization unlocks at ${IDOLIZE_THRESHOLD_PCT}% total mastery (currently ${masteryPct}%)`;
      idolBtn.setAttribute('aria-label', 'Idolization locked');
      return;
    }
    idolBtn.classList.toggle('on', idolized);
    idolBtn.setAttribute('aria-pressed', idolized ? 'true' : 'false');
    idolBtn.title = idolized ? 'Idolized — tap to revert' : 'Tap to idolize';
    idolBtn.setAttribute('aria-label', idolized ? 'Revert to non-idolized' : 'Idolize');
  };
  refreshIdolBtn();
  idolBtn.addEventListener('click', () => {
    if (!canIdolize) return;
    // Card-flip: collapse the current image to a vertical line, swap src
    // mid-flight, expand back. Total ~320ms.
    frame.classList.add('flipping');
    setTimeout(() => {
      idolized = !idolized;
      saveIdolized(idolized);
      setSrc();
      refreshIdolBtn();
      frame.classList.remove('flipping');
    }, 160);
  });

  // Animation toggle (A) — currently controls the gentle bob.
  const animBtn = document.createElement('button');
  animBtn.type = 'button';
  animBtn.className = 'buddy-anim-btn';
  animBtn.textContent = 'A';
  const refreshAnimBtn = () => {
    const on = !wrap.classList.contains('anim-off');
    animBtn.classList.toggle('on', on);
    animBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    animBtn.title = on ? 'Animation on (tap to disable)' : 'Animation off (tap to enable)';
    animBtn.setAttribute('aria-label', on ? 'Disable buddy animation' : 'Enable buddy animation');
  };
  refreshAnimBtn();
  animBtn.addEventListener('click', () => {
    const nowOn = wrap.classList.toggle('anim-off');
    saveAnim(!nowOn);
    refreshAnimBtn();
  });

  // Size cycle button — S → M → L → XL → S.
  const sizeBtn = document.createElement('button');
  sizeBtn.type = 'button';
  sizeBtn.className = 'buddy-size-btn';
  sizeBtn.setAttribute('aria-label', 'Cycle buddy size');
  sizeBtn.textContent = sizeLetter(loadSize());
  sizeBtn.title = `Size: ${loadSize()} (tap to cycle)`;
  sizeBtn.addEventListener('click', () => {
    const cur = loadSize();
    const nxt = nextSize(cur);
    saveSize(nxt);
    SIZE_ORDER.forEach(s => wrap.classList.remove(`size-${s}`));
    wrap.classList.add(`size-${nxt}`);
    sizeBtn.textContent = sizeLetter(nxt);
    sizeBtn.title = `Size: ${nxt} (tap to cycle)`;
  });

  // Dismiss × — session-only; reappears on a fresh visit.
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'buddy-close';
  close.setAttribute('aria-label', 'Dismiss buddy');
  close.textContent = '×';
  close.addEventListener('click', () => {
    setDismissed();
    wrap.classList.add('leaving');
    setTimeout(() => wrap.remove(), 240);
  });

  // Long-press to drag. Distinct from a quick tap (which toggles controls):
  //   pointerdown → start hold timer → if held HOLD_MS without moving past
  //   MOVE_CANCEL_PX, enter drag mode and follow the pointer until release.
  // didDrag suppresses the trailing click so dragging doesn't also toggle
  // the controls overlay.
  let holdTimer: number | null = null;
  let dragging = false;
  let didDrag = false;
  let pStartX = 0, pStartY = 0;
  let origRight = 0, origBottom = 0;
  const applyPos = (p: BuddyPos) => {
    // No clamping — the user's saved offset is honored exactly, even if it
    // ends up partially or fully off-screen. Recovery is via the "Reset
    // buddy" button on the stats page.
    wrap.style.right = p.right + 'px';
    wrap.style.bottom = p.bottom + 'px';
    wrap.style.left = 'auto';
    wrap.style.top = 'auto';
  };
  const leaveBar = () => wrap.classList.remove('in-bar', 'no-room');
  const cancelHold = () => {
    if (holdTimer != null) { clearTimeout(holdTimer); holdTimer = null; }
  };
  img.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    pStartX = e.clientX;
    pStartY = e.clientY;
    const rect = wrap.getBoundingClientRect();
    origRight  = window.innerWidth  - (rect.left + rect.width);
    origBottom = window.innerHeight - (rect.top  + rect.height);
    didDrag = false;
    cancelHold();
    holdTimer = window.setTimeout(() => {
      dragging = true;
      if (wrap.classList.contains('in-bar')) {
        // Out of the bar at full size, held by the middle.
        leaveBar();
        origRight = window.innerWidth - pStartX - wrap.offsetWidth / 2;
        origBottom = window.innerHeight - pStartY - wrap.offsetHeight / 2;
        applyPos({ right: origRight, bottom: origBottom });
      }
      try { img.setPointerCapture(e.pointerId); } catch { /* may already be released */ }
      wrap.classList.add('dragging');
    }, HOLD_MS);
  });
  img.addEventListener('pointermove', (e) => {
    if (!dragging) {
      if (holdTimer != null) {
        const dx = Math.abs(e.clientX - pStartX);
        const dy = Math.abs(e.clientY - pStartY);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) cancelHold();
      }
      return;
    }
    e.preventDefault();
    didDrag = true;
    // Pointer moved (dx, dy) → bottom-right anchor moves the opposite way.
    applyPos({
      right:  origRight  - (e.clientX - pStartX),
      bottom: origBottom - (e.clientY - pStartY),
    });
  });
  const endDrag = (e: PointerEvent) => {
    cancelHold();
    if (!dragging) return;
    if (img.hasPointerCapture(e.pointerId)) img.releasePointerCapture(e.pointerId);
    wrap.classList.remove('dragging');
    if (didDrag) {
      const rect = wrap.getBoundingClientRect();
      savePos({
        right:  window.innerWidth  - (rect.left + rect.width),
        bottom: window.innerHeight - (rect.top  + rect.height),
      });
    }
    dragging = false;
  };
  img.addEventListener('pointerup', endDrag);
  img.addEventListener('pointercancel', endDrag);

  // Touch devices have no hover, so tap the portrait to reveal/hide the
  // control buttons. Tap anywhere else dismisses them.
  img.addEventListener('click', (e) => {
    e.stopPropagation();
    if (didDrag) { didDrag = false; return; }
    wrap.classList.toggle('controls-on');
  });
  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target as Node)) wrap.classList.remove('controls-on');
  });

  frame.appendChild(img);
  wrap.append(frame, idolBtn, animBtn, sizeBtn, close);
  document.body.appendChild(wrap);

  // Restore a previously-dragged position, clamped to the current viewport
  // so a phone-rotated or resized window can't strand the buddy off-screen.
  // Crossing a bucket boundary on resize re-reads from the new bucket — if
  // nothing's saved there, clear inline styles so the CSS default applies.
  const clearInline = () => {
    wrap.style.right = '';
    wrap.style.bottom = '';
    wrap.style.left = '';
    wrap.style.top = '';
  };
  const restoreForBucket = () => {
    const cur = loadPos();
    if (cur) applyPos(cur);
    else clearInline();
    placeInBar();
  };
  // A phone's new look has something to read or press everywhere but the top
  // bar, so she looks out of that unless she's been dragged somewhere else.
  const placeInBar = () => {
    if (dragging) return;
    const small = window.innerWidth <= 600 || window.innerHeight <= 500;
    const wasIn = wrap.classList.contains('in-bar');
    if (uiMode() !== 'new' || !small || loadPos()) {
      leaveBar();
      if (wasIn && !loadPos()) clearInline();
      return;
    }
    const middle = barGap();
    wrap.classList.add('in-bar');
    wrap.classList.toggle('no-room', middle === null);
    clearInline();
    if (middle !== null) wrap.style.left = `${Math.round(middle)}px`;
  };
  const initial = loadPos();
  if (initial) requestAnimationFrame(() => applyPos(initial));
  placeInBar();
  replace = restoreForBucket;
  onUiMode(restoreForBucket);
  void document.fonts?.ready.then(placeInBar);
  const bar = document.getElementById('nx-bar');
  if (bar) {
    new MutationObserver(placeInBar).observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    const sizes = new ResizeObserver(placeInBar);
    sizes.observe(bar);
    for (const el of bar.children) sizes.observe(el);
  }
  let lastBucket: Bucket = bucket();
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    // Soft keyboards open/close fire resize but only change height — ignore
    // those so the buddy doesn't slide around while typing.
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    const b = bucket();
    if (b !== lastBucket) {
      lastBucket = b;
      restoreForBucket();
    } else {
      placeInBar();
    }
  });
}

/** Puts the buddy on the page back where it belongs. Set once there is one. */
let replace: (() => void) | null = null;

// Recovery hook for the stats page — clears any custom drag position and
// the session-dismiss flag, then re-mounts if the buddy was dismissed or
// resets the live element back to its CSS default corner.
export function resetBuddy(): void {
  try { localStorage.removeItem(POS_KEY); } catch { /* private mode */ }
  try { sessionStorage.removeItem(DISMISS_KEY); } catch { /* private mode */ }
  const wrap = document.getElementById('buddy');
  if (wrap) {
    wrap.style.right = '';
    wrap.style.bottom = '';
    wrap.style.left = '';
    wrap.style.top = '';
    replace?.();
  } else {
    initBuddy();
  }
}
