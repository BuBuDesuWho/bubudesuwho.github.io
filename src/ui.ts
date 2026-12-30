import { Song, Slot, LyricToken, GroupName, MenuSong } from './types';
import { toTimeStr, parseURLParams } from './utils';
import { getGroup } from './groups';
import { mapToLabel } from './labels';
import {
  state, toggleChoice, pickSinger, followTries, toggleReveal, toggleDiff, toggleAutoscroll,
  toggleThemed, cycleLyricsMode, setLyricsMode, toggleCalls, toggleCallSFX,
  toggleJpLyrics, hasJpLyrics, getSongTitle, storeChoices,
  toggleGlobalReveal, toggleHints, toggleInline, checkChoices, checkSlot, resetChoices, loadSong,
  restoreChoices, getDiffLabel, getNumSlotsDiff,
  changed, tick, initGameState, updateMeter, refreshPaletteColors, revealLyrics,
} from './game';
import {
  setEditMode, setSlotSingers, setSlotDiff, setSlotLyric,
  insertMappingAfter, deleteSlot, exportEditedConfig, makeASSObjectURL,
} from './game-edit';
import { songPageTitle } from './game-state';
import { rowScripts } from './lyric-view';
import { slotFor } from './slot-graph';
import { loadIndex, loadSongById } from './config';
import { singerOfKey } from './singer-keys';
import * as player from './player';
import { setStorage } from './storage';
import { actAsButton, setPressed } from './a11y';
import { announce, showLoadError, showNotice, AUDIO_FAILED } from './notice';
import { prefs } from './prefs';
import { buildMenu, highlightSongInMenu, releaseSearchFocus, attachInstantTip } from './ui-menu';
import { initThemeToggle } from './ui-about';
import { initKofi } from './kofi';
import { buildLines, lowestDiff } from './whosings';
import { openWhosings } from './whosings-view';
import * as extras from './play-extras';
import { setCoverSrc } from './thumbs';
import { applyThemePalette } from './song-theme';
import { initNxPlayPage, nxKey, nxScreen, nxSongEnd, nxSongLoaded, nxTick, route as routeNx } from './nx/play-page';

// Re-export so bubudle.ts / submission.ts (which already import from './ui')
// keep working. Non-play entries should import from './ui-about' directly.
export { initThemeToggle } from './ui-about';

let preMuteVolume: number | null = null;

// ─── Page: Play ─────────────────────────────────────────────────────
export async function initPlayPage(): Promise<void> {
  player.initPlayer({
    onTick(currentTime, duration, didSeek) {
      tick(currentTime, didSeek);
      followTries(currentTime, didSeek, document.querySelector('.whosings') !== null);
      updateProgressDisplay(currentTime, duration);
      extras.onTick(currentTime, didSeek);
      nxTick(currentTime, duration);
    },
    onEnd() {
      syncPlayPauseButtons();
      if (!nxSongEnd()) extras.onSongEnd();
    },
    onError() {
      syncPlayPauseButtons();
      showNotice(AUDIO_FAILED);
    },
  });

  initGameState();
  const menuSongs = await loadIndex();
  if (menuSongs.length === 0) return;

  buildMenu(menuSongs);
  bindPlayControls();
  bindKeyboard();
  releaseSearchFocus();
  bindEditToggle();
  extras.initPlayExtras({
    syncPlayPause: syncPlayPauseButtons,
    resetChoices,
    songIds: () => menuSongs.map((s) => s.id),
  });

  // sync volume bar with saved volume setting
  updateVolumeDisplay(player.getVolume());

  // load song from hash or default
  const hashParts = location.hash.slice(1).split('?');
  const byId = (id: string) => menuSongs.find((s) => s.id === id);
  if (hashParts[0] && !byId(hashParts[0])) leaveUnknownSong(menuSongs);
  const initial = byId(location.hash.slice(1).split('?')[0]);
  initNxPlayPage(menuSongs, {
    syncPlayPause: syncPlayPauseButtons,
    setDiff,
    setReveal,
    togglePlay,
    load: async (id) => { const s = byId(id); if (s) await selectMenuSong(s, menuSongs); },
  });
  // The new look opens on song select, so nothing is loaded until a song is picked.
  if (nxScreen() !== 'select') await selectMenuSong(initial ?? menuSongs[0], menuSongs);

  // parse URL params (?t=, ?lyrics=, ?edit=)
  const queryStr = hashParts[1] || location.search.substring(1);
  if (queryStr) {
    const params = parseURLParams(queryStr);
    if (params.lyrics) {
      setLyricsMode(2);
      applyLyricsMode(2);
      prefs.lyricsMode.set(2);
    }
    if (params.t) {
      const seekTo = parseTimeParam(params.t);
      if (seekTo > 0) player.play(seekTo);
    }
    if (params.edit === '1' && state.song) {
      activateEditMode();
    }
  }

  window.addEventListener('hashchange', () => {
    const id = location.hash.slice(1).split('?')[0];
    const s = byId(id);
    if (id && !s) leaveUnknownSong(menuSongs);
    // The editor belongs to the song it was opened on. Classic has no song
    // select to leave for, and stays in it from one song to the next.
    if (state.editMode && nxScreen() && s?.id !== state.song?.id) deactivateEditMode();
    if (s && s.id !== state.song?.id) {
      void selectMenuSong(s, menuSongs);
    } else if (pendingSongId) {
      // Gone back before the next song arrived, so it mustn't take over.
      pendingSongId = null;
      if (state.song) highlightSongInMenu(state.song.id);
    }
    routeNx();
  });

  window.addEventListener('resize', resizeGameArea);

  initThemeToggle();
  initPaletteToggle();
  initKofi();
}

/** The address names a song that isn't in the catalog (an old or mistyped link).
 *  The new look has song select to fall back to; classic always has a song. */
function leaveUnknownSong(all: MenuSong[]): void {
  if (nxScreen()) {
    clearAddress();
    showNotice("That song isn't here. Pick another one.");
  } else {
    history.replaceState(null, '', `#${state.song?.id ?? all[0].id}`);
  }
}

function clearAddress(): void {
  history.replaceState(null, '', location.pathname + location.search);
}

let pendingSongId: string | null = null;

async function selectMenuSong(menuSong: MenuSong, all: MenuSong[]): Promise<void> {
  pendingSongId = menuSong.id;
  // Eagerly highlight so the click feels instant — even before audio resolves.
  highlightSongInMenu(menuSong.id);
  const song = await loadSongById(menuSong.id);
  // Bail if the user picked a different song while this one was loading.
  if (pendingSongId !== menuSong.id) return;
  pendingSongId = null;
  if (!song) { showSongFailed(menuSong); return; }
  selectSong(song);

  // Prefetch immediate neighbors so next/prev navigation is instant on warm cache.
  const idx = all.indexOf(menuSong);
  if (idx >= 0) {
    if (idx + 1 < all.length) void loadSongById(all[idx + 1].id);
    if (idx > 0) void loadSongById(all[idx - 1].id);
  }
}

function showSongFailed(menuSong: MenuSong): void {
  const failed = `Couldn't load ${getSongTitle(menuSong)}. Check your connection and try again.`;
  if (nxScreen()) {
    clearAddress();
    if (state.song) highlightSongInMenu(state.song.id);
    routeNx();
    showNotice(failed);
    return;
  }
  if (!state.song) {
    showLoadError("Couldn't load this song. Check your connection and reload the page.");
    return;
  }
  // The last song is still on screen, so the menu and address go back to it.
  // That also lets a second click on the failed song count as a change.
  highlightSongInMenu(state.song.id);
  history.replaceState(null, '', `#${state.song.id}`);
  showNotice(failed);
}

export function initPaletteToggle(): void {
  if (prefs.palette.get() === 'official') {
    document.documentElement.classList.add('palette-official');
  }
  updatePaletteToggleLabel();
  document.getElementById('palette-toggle')?.addEventListener('click', () => {
    const isOfficial = document.documentElement.classList.toggle('palette-official');
    prefs.palette.set(isOfficial ? 'official' : 'default');
    updatePaletteToggleLabel();
    refreshPaletteColors();
  });
}

function updatePaletteToggleLabel(): void {
  const btn = document.getElementById('palette-toggle');
  if (!btn) return;
  const isOfficial = document.documentElement.classList.contains('palette-official');
  btn.title = isOfficial ? 'Switch to default color palette' : 'Switch to official color palette';
  setPressed(btn, isOfficial);
}

function selectSong(song: Song): void {
  loadSong(song);
  extras.onSongSelected();

  // reset progress bar, time display, and play/pause button for the new song
  updateProgressDisplay(0, 1);
  const playBtn = document.querySelector<HTMLElement>('.jp-play');
  const pauseBtn = document.querySelector<HTMLElement>('.jp-pause');
  if (playBtn) playBtn.style.display = '';
  if (pauseBtn) pauseBtn.style.display = 'none';

  if (nxScreen() !== 'select') document.title = songPageTitle(song);
  const titleEl = document.getElementById('song-title');
  if (titleEl) {
    titleEl.textContent = '';
    const titleText = document.createElement('span');
    titleText.className = 'song-title-text';
    titleText.dataset.songName = song.name;
    if (song.name_jp) titleText.dataset.songNameJp = song.name_jp;
    titleText.textContent = getSongTitle(song);
    titleEl.appendChild(titleText);
    if (song.note === 'unsynced') {
      const badge = document.createElement('span');
      badge.className = 'unsynced-badge';
      badge.textContent = '≈ timing approx';
      attachInstantTip(badge, 'Lyric timing was derived from speech recognition — positions may drift');
      titleEl.appendChild(badge);
    }
  }

  const coverEl = document.getElementById('song-cover') as HTMLImageElement | null;
  if (coverEl) {
    if (song.cover) {
      setCoverSrc(coverEl, song.cover);
      coverEl.style.display = '';
    } else {
      coverEl.onerror = null;
      coverEl.src = '';
      coverEl.style.display = 'none';
    }
  }

  // Easter egg: show WUG button for WUG songs
  const wugBtn = document.getElementById('wug-group-button');
  if (wugBtn) wugBtn.style.display = song.group === 'wug' ? 'inline-block' : 'none';

  // generate slots and lyrics
  generateSlots(state.slots, song.group);
  generateLyrics(state.lyrics);
  revealLyrics();

  document.getElementById('slots-container')?.scrollTo({ top: 0 });
  document.getElementById('lyrics-container')?.scrollTo({ top: 0 });

  // lyrics button visibility
  const lyricsBtn = document.getElementById('lyrics-button');
  if (lyricsBtn) lyricsBtn.style.display = state.lyrics.length > 0 ? '' : 'none';

  // rhythm mode is anime-only for now, and needs quiz slots to ask about
  const wsBtn = document.getElementById('whosings-button');
  if (wsBtn) {
    const show = import.meta.env.VITE_APP_MODE !== 'kpop' && song.slotsBase.length > 0;
    wsBtn.style.display = show ? '' : 'none';
  }

  // calls buttons
  const callsBtn = document.getElementById('lyrics-enable-calls');
  const sfxBtn = document.getElementById('lyrics-enable-calls-sfx');
  if (callsBtn) callsBtn.style.display = song.calls.length > 0 ? '' : 'none';
  if (sfxBtn) sfxBtn.style.display = song.calls.length > 0 ? '' : 'none';

  // Native-lyrics toggle — show only if song has native-script data.
  // Label/title come from the current song's group.nativeScript so the same
  // button serves Japanese (JP) and Korean (한).
  const jpBtn = document.getElementById('lyrics-jp-toggle');
  if (jpBtn) {
    jpBtn.style.display = hasJpLyrics() ? '' : 'none';
    setPressed(jpBtn, state.jpLyrics);
    const ns = getGroup(song.group)?.nativeScript;
    if (ns === 'ko') {
      jpBtn.textContent = '한';
      jpBtn.title = 'Hangul lyrics';
    } else {
      jpBtn.textContent = 'JP';
      jpBtn.title = 'Japanese lyrics';
    }
  }
  if (state.jpLyrics && hasJpLyrics()) toggleJpLyrics(true);

  // diff button
  updateDiffButton();

  // restore saved choices
  restoreChoices();

  // highlight in menu
  highlightSongInMenu(song.id);

  // apply theme
  if (state.themed) {
    switchTheme(song.id);
  } else {
    switchTheme(null);
  }

  // apply global reveal
  if (state.globalReveal) toggleGlobalReveal(true);

  // update meter display (0 / N)
  updateMeter();

  // apply lyrics mode — visually force off if song has no lyrics, but keep preference
  applyLyricsMode(state.lyrics.length === 0 ? 0 : state.lyricsMode);

  resizeGameArea();
  nxSongLoaded(song);
}

function generateSlots(slots: Slot[], group: GroupName): void {
  const container = document.getElementById('slots');
  if (!container) return;
  container.innerHTML = '';

  for (const slot of slots) {
    const el = createSlotElement(slot, group);
    slot.element = el;
    if (slot.diff > state.diff) el.style.display = 'none';
    container.appendChild(el);
  }
}

/**
 * Fallback slot skeleton builder for groups without an HTML <template>.
 * Iterates members + subunits from the registry. Used for newly-added groups
 * (e.g. K-pop) that don't ship hand-authored Bootstrap markup.
 */
export function buildSlotSkeleton(group: GroupName): HTMLElement {
  const g = getGroup(group);

  const row = document.createElement('div');
  row.className = 'row slot';

  const header = document.createElement('div');
  header.className = 'col-xs-12 col-md-2 slot-header';
  const headerIcons: [string, string?][] = [
    ['label label-default timerange'],
    ['jump-button glyphicon glyphicon-play'],
    ['check-slot-button glyphicon glyphicon-ok', 'Check this line'],
    ['reveal-button glyphicon glyphicon-search'],
    ['reveal-off-button glyphicon glyphicon-search'],
    ['show-lyrics glyphicon glyphicon-question-sign'],
  ];
  for (const [cls, title] of headerIcons) {
    const el = document.createElement('span');
    el.className = cls;
    el.setAttribute('aria-hidden', 'true');
    if (title) el.title = title;
    header.appendChild(el);
  }
  row.appendChild(header);

  const body = document.createElement('div');
  body.className = 'col-xs-12 col-md-10 slot-body';
  const bodyRow = document.createElement('div');
  bodyRow.className = 'row';
  body.appendChild(bodyRow);

  const members = document.createElement('div');
  members.className = 'col-xs-12 slot-members';
  for (const m of g?.members ?? []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary choice';
    btn.dataset.value = String(m.id);
    btn.textContent = m.name;
    members.appendChild(btn);
  }
  bodyRow.appendChild(members);

  if (g?.subunits?.length) {
    const subs = document.createElement('div');
    subs.className = 'col-xs-12 slot-subunits';
    for (const sub of g.subunits) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.dataset.value = [...sub.memberIds].sort((a, b) => a - b).join(',');
      btn.textContent = sub.name;
      subs.appendChild(btn);
    }
    bodyRow.appendChild(subs);
  }

  row.appendChild(body);
  return row;
}

export function createSlotElement(slot: Slot, group: GroupName): HTMLElement {
  // Prefer the hand-authored HTML <template> (richer Bootstrap grid, seiyuu
  // names, mobile shortcut rows). Fall back to registry-driven skeleton for
  // groups without a template (e.g. newly added K-pop groups).
  const template = document.getElementById(`${group}-slot-template`) as HTMLTemplateElement | null;
  const clone = template
    ? template.content.firstElementChild!.cloneNode(true) as HTMLElement
    : buildSlotSkeleton(group);

  clone.id = `slot${slot.id}`;
  clone.dataset.diff = String(slot.diff);

  if (group === 'nijigasaki' && !state.singers.includes(13)) {
    clone.querySelector('.nijigasaki-yu-row')?.remove();
  }

  // time range
  const timeRange = clone.querySelector('.timerange')!;
  if (state.editMode) {
    (timeRange as HTMLElement).style.display = 'none';

    const inputs: HTMLInputElement[] = [0, 1].map((i) => {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.className = 'edit-time-input';
      inp.value = String(slot.range[i]);
      inp.step = '0.01';
      inp.min = '0';
      inp.addEventListener('change', () => {
        const v = parseFloat(inp.value);
        if (!isNaN(v)) slot.range[i as 0 | 1] = Math.round(v * 100) / 100;
      });
      return inp;
    });

    const snapBtns: HTMLButtonElement[] = [0, 1].map((i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-xs ${i === 0 ? 'btn-info' : 'btn-warning'} edit-snap`;
      btn.textContent = '⏱';
      btn.title = `Snap ${i === 0 ? 'start' : 'end'} to current playback time`;
      btn.addEventListener('click', () => {
        slot.range[i as 0 | 1] = Math.round(player.getCurrentTime() * 100) / 100;
        inputs[i].value = String(slot.range[i as 0 | 1]);
      });
      return btn;
    });

    // Full-width top bar: timing on left, lyric input stretching right
    const editBar = document.createElement('div');
    editBar.className = 'col-xs-12 edit-top-bar';

    const timingWrap = document.createElement('div');
    timingWrap.className = 'edit-timing';
    for (let i = 0; i < 2; i++) {
      const row = document.createElement('div');
      row.className = 'edit-timing-row';
      const label = Object.assign(document.createElement('span'), { className: 'edit-time-label', textContent: i === 0 ? 'S:' : 'E:' });
      row.append(label, inputs[i], snapBtns[i]);
      timingWrap.appendChild(row);
    }

    const currentLyric = state.lyrics
      .filter((l) => l.mapping && l.src === 'mapping' && slotFor(l.mapping.id) === slot)
      .map((l) => l.text ?? '')
      .join(' ');
    const lyricInput = document.createElement('input');
    lyricInput.type = 'text';
    lyricInput.className = 'edit-lyric-input';
    lyricInput.placeholder = '(no lyric)';
    lyricInput.value = slot.mapping.lyric ?? currentLyric;
    lyricInput.addEventListener('input', () => setSlotLyric(slot, lyricInput.value));

    editBar.append(timingWrap, lyricInput);
    clone.prepend(editBar);
  } else {
    timeRange.textContent = `${toTimeStr(slot.range[0], 1, 0.7)} - ${toTimeStr(slot.range[1], 1, 0.7)}`;
  }

  // singer-count hint badge — visibility controlled by body.hints-on
  const hintBadge = document.createElement('span');
  hintBadge.className = 'label label-info singers-count';
  hintBadge.textContent = `Singers: ${slot.ans.length}`;
  clone.querySelector('.slot-header')!.appendChild(hintBadge);

  // jump button
  const lineAt = toTimeStr(slot.range[0], 1, 0.7);
  const jumpBtn = clone.querySelector<HTMLElement>('.jump-button')!;
  actAsButton(jumpBtn, `Play line at ${lineAt}`);
  jumpBtn.addEventListener('click', () => {
    player.play(slot.range[0]);
    const playBtn = document.querySelector<HTMLElement>('.jp-play');
    const pauseBtn = document.querySelector<HTMLElement>('.jp-pause');
    if (playBtn) playBtn.style.display = 'none';
    if (pauseBtn) pauseBtn.style.display = 'inline-block';
  });

  // show-lyrics tooltip (?) — gather lyrics for this slot
  const showLyrics = clone.querySelector<HTMLElement>('.show-lyrics');
  const slotLyrics = state.lyrics.filter(
    (l) => l.mapping && l.src === 'mapping' && slotFor(l.mapping.id) === slot,
  );
  const slotLyricLines = slotLyrics.map((l) => l.text ?? '').filter(Boolean);

  // Inline lyric snippet — visibility controlled by body.inline-on
  if (slotLyricLines.length > 0) {
    const inlineLyric = document.createElement('div');
    inlineLyric.className = 'col-xs-12 slot-lyric-inline';
    const full = slotLyricLines.join(' / ');
    const MAX = 80;
    inlineLyric.textContent = full.length > MAX ? full.slice(0, MAX).trimEnd() + '…' : full;
    inlineLyric.title = full;
    clone.querySelector('.slot-body .row')!.prepend(inlineLyric);
  }

  if (showLyrics) {
    if (slotLyricLines.length > 0) {
      const lines = slotLyricLines;
      showLyrics.dataset.tooltip = lines.join(' / ');

      // Instant tooltip on hover using a positioned div
      let tip: HTMLElement | null = null;
      showLyrics.addEventListener('mouseenter', () => {
        tip = document.createElement('div');
        tip.className = 'slot-tooltip';
        tip.innerHTML = lines.join(' /<br>');
        document.body.appendChild(tip);
        const rect = showLyrics.getBoundingClientRect();
        tip.style.top = `${rect.bottom + window.scrollY + 4}px`;
        tip.style.left = `${rect.left + window.scrollX + rect.width / 2 - tip.offsetWidth / 2}px`;
      });
      showLyrics.addEventListener('mouseleave', () => {
        tip?.remove();
        tip = null;
      });
    } else {
      showLyrics.style.display = 'none';
    }
  }

  // edit mode buttons
  if (state.editMode) {
    const editControls = document.createElement('span');
    editControls.className = 'edit-controls';

    const insertBtn = document.createElement('button');
    insertBtn.className = 'btn btn-xs btn-success edit-insert';
    insertBtn.textContent = 'Insert ▼';
    insertBtn.title = 'Insert new slot below';
    insertBtn.addEventListener('click', () => {
      insertMappingAfter(slot);
      if (state.song) {
        generateSlots(state.slots, state.song.group);
        restoreChoices();
      }
    });

    const singersBtn = document.createElement('button');
    singersBtn.className = 'btn btn-xs btn-default edit-set-singers';
    singersBtn.textContent = 'Set Singers';
    singersBtn.title = 'Set selected members as the answer for this slot';
    singersBtn.addEventListener('click', () => {
      if (slot.choices.length === 0) return;
      setSlotSingers(slot, slot.choices);
      singersBtn.textContent = '✓ Set';
      singersBtn.classList.remove('btn-default');
      singersBtn.classList.add('btn-primary');
      setTimeout(() => {
        singersBtn.textContent = 'Set Singers';
        singersBtn.classList.remove('btn-primary');
        singersBtn.classList.add('btn-default');
      }, 1000);
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-xs btn-danger edit-delete';
    deleteBtn.textContent = '✕';
    deleteBtn.title = 'Delete this slot';
    deleteBtn.addEventListener('click', () => {
      deleteSlot(slot);
      if (state.song) generateSlots(state.slots, state.song.group);
    });

    editControls.appendChild(insertBtn);
    editControls.appendChild(singersBtn);
    editControls.appendChild(deleteBtn);
    clone.querySelector('.slot-header')!.appendChild(editControls);

    // difficulty buttons in slot-body
    const diffCol = document.createElement('div');
    diffCol.className = 'col-xs-4 col-sm-1 btn-group-vertical edit-diff-col';
    const diffOpts: [string, string][] = [['Normal', 'btn-success'], ['Hard', 'btn-warning'], ['Insane', 'btn-danger']];
    for (let d = 1; d <= 3; d++) {
      const [label, colorClass] = diffOpts[d - 1];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn ${colorClass} edit-diff-btn`;
      btn.dataset.diff = String(d);
      btn.textContent = label;
      if (d === slot.diff) btn.classList.add('active');
      btn.addEventListener('click', () => {
        setSlotDiff(slot, d);
        diffCol.querySelectorAll('.edit-diff-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
      diffCol.appendChild(btn);
    }
    clone.querySelector('.slot-body .row')!.prepend(diffCol);
  }

  // check-slot button
  const checkBtn = clone.querySelector<HTMLElement>('.check-slot-button')!;
  actAsButton(checkBtn, `Check line at ${lineAt}`);
  checkBtn.addEventListener('click', () => checkSlot(slot));

  // reveal buttons
  const revealBtn = clone.querySelector<HTMLElement>('.reveal-button')!;
  const revealOffBtn = clone.querySelector<HTMLElement>('.reveal-off-button')!;
  actAsButton(revealBtn, `Reveal line at ${lineAt}`);
  actAsButton(revealOffBtn, `Hide answer to line at ${lineAt}`);
  revealOffBtn.style.display = 'none';
  // Each hides itself and shows the other, so keyboard focus has to follow.
  revealBtn.addEventListener('click', () => {
    const focused = document.activeElement === revealBtn;
    toggleReveal(slot, true);
    if (focused) revealOffBtn.focus();
    announce(`Answer: ${mapToLabel(state.group, slot.ans)}`);
  });
  revealOffBtn.addEventListener('click', () => {
    const focused = document.activeElement === revealOffBtn;
    toggleReveal(slot, false);
    if (focused) revealBtn.focus();
  });

  // buttons — disable solo buttons for missing singers; filter multi-member
  // (year/subunit) buttons to only present members.
  clone.querySelectorAll<HTMLElement>('.slot-body button[data-value]').forEach((btn) => {
    const members = btn.dataset.value!.split(',').map(Number);
    const present = members.filter((m) => state.singers.includes(m));
    setPressed(btn, false);
    if (present.length === 0) {
      btn.classList.add('disabled');
      btn.setAttribute('aria-disabled', 'true');
    } else if (members.length === 1) {
      btn.addEventListener('click', () => pickSinger(btn, slot));
    } else {
      if (present.length < members.length) btn.dataset.partial = '';
      btn.dataset.value = present.join(',');
      btn.addEventListener('click', () => pickSinger(btn, slot));
    }
    btn.addEventListener('mouseup', () => btn.blur());
  });

  return clone;
}

function generateLyrics(lyrics: LyricToken[]): void {
  const leftCol = document.getElementById('lyrics-left');
  const rightCol = document.getElementById('lyrics-right');
  if (!leftCol || !rightCol) return;
  leftCol.innerHTML = '';
  rightCol.innerHTML = '';

  let currentCol = leftCol;
  let row: LyricToken[] = [];

  // Only the new look shows these; CSS picks the script the row isn't in.
  const endRow = () => {
    const scripts = rowScripts(row);
    const first = row[0]?.element;
    row = [];
    if (!scripts) return;
    for (const [script, text] of Object.entries(scripts)) {
      const under = document.createElement('span');
      under.className = `lyric-under ${script}`;
      under.textContent = text;
      under.addEventListener('click', () => first?.click());
      currentCol.appendChild(under);
    }
  };

  for (const lyric of lyrics) {
    if (lyric.type === 'newline' || lyric.type === 'next-col') endRow();
    if (lyric.type === 'text') {
      if (lyric.src === 'calls' && lyric.text !== ' ') {
        const span = document.createElement('span');
        span.className = 'call';
        span.textContent = lyric.text ?? '';
        if (lyric.push) span.style.marginLeft = lyric.push;
        currentCol.appendChild(span);
      } else {
        currentCol.appendChild(document.createTextNode(lyric.text ?? ''));
      }
    } else if (lyric.type === 'newline') {
      const br = document.createElement('br');
      if (lyric.src === 'calls') br.className = 'call';
      currentCol.appendChild(br);
    } else if (lyric.type === 'next-col') {
      currentCol = rightCol;
    } else if (lyric.type === 'lyric') {
      const el = document.createElement('div');
      el.className = 'lyric';
      el.id = `lyric${lyric.id}`;
      el.textContent = lyric.text ?? '';
      el.classList.add(`group-${state.group}`);

      if (lyric.src === 'calls') {
        el.classList.add('call');
        el.title = 'call';
      }
      if (lyric.together) el.classList.add('together');
      if (lyric.push) el.style.marginLeft = lyric.push;

      el.addEventListener('click', () => {
        if (lyric.mapping) {
          player.play(lyric.mapping.range[0]);
          const playBtn = document.querySelector<HTMLElement>('.jp-play');
          const pauseBtn = document.querySelector<HTMLElement>('.jp-pause');
          if (playBtn) playBtn.style.display = 'none';
          if (pauseBtn) pauseBtn.style.display = 'inline-block';

          const slotEl = slotFor(lyric.mapping.id)?.element;
          const slotsContainer = document.getElementById('slots-container');
          const slotsEl = document.getElementById('slots');
          if (slotEl && slotsContainer && slotsEl) {
            const slotTop = slotEl.offsetTop - slotsEl.offsetTop;
            const target = slotTop - (slotsContainer.clientHeight - slotEl.offsetHeight) / 2;
            slotsContainer.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
          }
        }
      });

      lyric.element = el;
      currentCol.appendChild(el);
      if (lyric.src !== 'calls') row.push(lyric);
    }
  }
  endRow();
}

// ─── Control Bindings ───────────────────────────────────────────────
function bindPlayControls(): void {
  // Links without an address, which the keyboard can't reach on their own.
  for (const id of ['lyrics-jp-toggle', 'lyrics-dl-ass', 'lyrics-enable-calls', 'lyrics-enable-calls-sfx']) {
    actAsButton(document.getElementById(id));
  }
  setPressed(document.getElementById('autoscroll'), state.autoscroll);
  setPressed(document.getElementById('themed'), state.themed);
  setPressed(document.getElementById('lyrics-enable-calls'), state.calls);
  setPressed(document.getElementById('lyrics-enable-calls-sfx'), state.callSFX);
  document.getElementById('check')?.addEventListener('click', checkChoices);
  document.getElementById('reset')?.addEventListener('click', resetChoices);

  document.getElementById('autoscroll')?.addEventListener('click', () => {
    toggleAutoscroll();
    setPressed(document.getElementById('autoscroll'), state.autoscroll);
    prefs.autoscroll.set(state.autoscroll);
  });

  document.getElementById('themed')?.addEventListener('click', () => {
    toggleThemed();
    setPressed(document.getElementById('themed'), state.themed);
    prefs.themed.set(state.themed);
    if (state.themed && state.song) switchTheme(state.song.id);
    else switchTheme(null);
  });

  const hintsBtn = document.getElementById('global-hints');
  setPressed(hintsBtn, state.hints);
  hintsBtn?.addEventListener('click', () => {
    toggleHints();
    setPressed(hintsBtn, state.hints);
    prefs.hints.set(state.hints);
  });

  const inlineBtn = document.getElementById('global-inline');
  setPressed(inlineBtn, state.inline);
  inlineBtn?.addEventListener('click', () => {
    toggleInline();
    setPressed(inlineBtn, state.inline);
    prefs.inline.set(state.inline);
  });

  // Reveal button — inline popover confirmation (matches original bootstrap-confirmation)
  const revealBtn = document.getElementById('global-reveal');
  const revealOffBtn = document.getElementById('global-reveal-off');
  if (revealBtn && revealOffBtn) {
    revealOffBtn.style.display = 'none';

    revealBtn.addEventListener('click', () => {
      // Toggle popover off if already open
      const existing = document.getElementById('reveal-popover');
      if (existing) {
        existing.remove();
        return;
      }

      const pop = document.createElement('div');
      pop.id = 'reveal-popover';
      pop.style.cssText = 'position:absolute;z-index:1060;background:#fff;border:1px solid #ccc;border-radius:6px;padding:0;box-shadow:0 5px 10px rgba(0,0,0,.2);min-width:160px;';
      pop.innerHTML =
        '<div style="padding:8px 14px;font-size:14px;font-weight:bold;background:#f7f7f7;border-bottom:1px solid #ebebeb;border-radius:5px 5px 0 0;text-align:center">Reveal all singers?</div>' +
        '<div style="padding:9px 14px;text-align:center">' +
        '<button class="btn btn-xs btn-warning" id="reveal-yes">&#10003; Yes</button> ' +
        '<button class="btn btn-xs btn-default" id="reveal-no">&#10005; No</button>' +
        '</div>';

      // Insert after the button
      revealBtn.insertAdjacentElement('afterend', pop);

      // Position below the button
      const popRect = pop.getBoundingClientRect();
      pop.style.top = `${revealBtn.offsetTop + revealBtn.offsetHeight + 4}px`;
      pop.style.left = `${revealBtn.offsetLeft + revealBtn.offsetWidth / 2 - popRect.width / 2}px`;

      document.getElementById('reveal-yes')!.addEventListener('click', (e) => {
        pop.remove();
        setReveal(true);
        if (e.detail === 0) revealOffBtn.focus();   // pressed from the keyboard
      });
      document.getElementById('reveal-no')!.addEventListener('click', () => {
        pop.remove();
      });
    });

    revealOffBtn.addEventListener('click', (e) => {
      setReveal(false);
      if (e.detail === 0) revealBtn.focus();
    });
  }

  document.getElementById('diff')?.addEventListener('click', () => setDiff());

  document.getElementById('lyrics-button')?.addEventListener('click', () => {
    const mode = cycleLyricsMode();
    applyLyricsMode(mode);
    prefs.lyricsMode.set(mode);
  });

  document.getElementById('whosings-button')?.addEventListener('click', () => {
    const song = state.song;
    if (!song) return;
    const diff = buildLines(song, state.diff).length ? state.diff : lowestDiff(song);
    openWhosings(song, diff, syncPlayPauseButtons);
  });

  document.getElementById('lyrics-dl-ass')?.addEventListener('click', (e) => {
    const a = e.currentTarget as HTMLAnchorElement;
    if (!state.assObjectURL) state.assObjectURL = makeASSObjectURL();
    a.href = state.assObjectURL;
    if (state.song) {
      a.download = state.song.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.ass';
    }
  });

  document.getElementById('lyrics-enable-calls')?.addEventListener('click', () => {
    toggleCalls();
    setPressed(document.getElementById('lyrics-enable-calls'), state.calls);
    prefs.calls.set(state.calls);
    applyCallMode();
  });

  document.getElementById('lyrics-enable-calls-sfx')?.addEventListener('click', () => {
    toggleCallSFX();
    setPressed(document.getElementById('lyrics-enable-calls-sfx'), state.callSFX);
    prefs.callSFX.set(state.callSFX);
  });

  document.getElementById('lyrics-jp-toggle')?.addEventListener('click', () => {
    toggleJpLyrics();
    setPressed(document.getElementById('lyrics-jp-toggle'), state.jpLyrics);
    prefs.jpLyrics.set(state.jpLyrics);
  });

  // player controls — play/pause toggle
  // CSS hides .jp-pause by default, so we must use inline 'inline-block' to show
  const playBtn = document.querySelector<HTMLElement>('.jp-play');
  const pauseBtn = document.querySelector<HTMLElement>('.jp-pause');
  playBtn?.addEventListener('click', () => {
    player.play();
    playBtn.style.display = 'none';
    pauseBtn!.style.display = 'inline-block';
  });
  pauseBtn?.addEventListener('click', () => {
    player.pause();
    pauseBtn.style.display = 'none';
    playBtn!.style.display = 'inline-block';
  });
  document.querySelector('.jp-stop')?.addEventListener('click', () => {
    player.stop();
    if (pauseBtn) pauseBtn.style.display = 'none';
    if (playBtn) playBtn.style.display = 'inline-block';
  });

  // progress slider — click to seek
  const progressSlider = document.getElementById('progress-slider');
  const seekTooltip = document.getElementById('seek-tooltip');
  progressSlider?.addEventListener('click', (e) => {
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    const target = pct * player.getDuration();
    if (player.isPlaying()) player.play(target);
    else {
      player.pause(target);
      updateProgressDisplay(target, player.getDuration());
    }
  });
  progressSlider?.addEventListener('mousemove', (e) => {
    if (!seekTooltip) return;
    const rect = progressSlider.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = pct * player.getDuration();
    if (!isFinite(target)) { seekTooltip.style.display = 'none'; return; }
    seekTooltip.textContent = toTimeStr(target);
    seekTooltip.style.left = `${pct * 100}%`;
    seekTooltip.style.display = '';
  });
  progressSlider?.addEventListener('mouseleave', () => {
    if (seekTooltip) seekTooltip.style.display = 'none';
  });

  // volume slider — drag to set
  const volumeSlider = document.getElementById('volume-slider') as HTMLInputElement | null;
  volumeSlider?.addEventListener('input', () => {
    const vol = parseInt(volumeSlider.value, 10) / 100;
    preMuteVolume = null;
    player.setVolume(vol);
    prefs.volume.set(vol);
    updateVolumeDisplay(vol);
  });

  // mute button — toggle mute/unmute
  document.querySelector('.jp-mute')?.addEventListener('click', () => {
    if (preMuteVolume !== null) {
      player.setVolume(preMuteVolume);
      prefs.volume.set(preMuteVolume);
      updateVolumeDisplay(preMuteVolume);
      preMuteVolume = null;
    } else {
      preMuteVolume = player.getVolume();
      player.setVolume(0);
      prefs.volume.set(0);
      updateVolumeDisplay(0);
    }
  });


  // scroll detection for grace period
  document.getElementById('slots-container')?.addEventListener('scroll', () => {
    state.controls.lastSlotScroll = Date.now();
  });
  document.getElementById('lyrics-container')?.addEventListener('scroll', () => {
    state.controls.lastLyricScroll = Date.now();
  });
}

/** Switch to a difficulty (the next one up unless given) and remember it. */
function setDiff(diff?: number): void {
  toggleDiff(diff);
  updateDiffButton();
  setStorage('diff', String(state.diff));
}

/** Show or hide every answer, with the classic button saying which. */
function setReveal(on: boolean): void {
  toggleGlobalReveal(on);
  const show = document.getElementById('global-reveal');
  const hide = document.getElementById('global-reveal-off');
  if (show) show.style.display = on ? 'none' : '';
  if (hide) hide.style.display = on ? '' : 'none';
}

function togglePlay(from?: number): void {
  if (player.isPlaying()) player.pause();
  else player.play(from);
  syncPlayPauseButtons();
}

function bindKeyboard(): void {
  document.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    const tag = target?.tagName;
    // A focused volume slider isn't a text field, so it shouldn't swallow
    // shortcuts after someone drags it.
    const typing = (tag === 'INPUT' && (target as HTMLInputElement).type !== 'range')
      || tag === 'TEXTAREA' || target?.isContentEditable;
    if (typing) return;
    // No board on song select, and it has its own keys.
    if (nxScreen() === 'select') return;

    // The new look has its own button for this, which asks first.
    if (e.key === 'a' && e.ctrlKey && !nxScreen()) {
      setReveal(!state.globalReveal);
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (nxScreen() === 'play' && !state.editMode) {
      const handled = nxKey(e);
      if (handled === 'yes') e.preventDefault();
      if (handled !== 'no') return;
    }
    // Editing in the new look, its bar is still up and its buttons need their keys.
    if ((e.key === ' ' || e.key === 'Enter') && target?.closest?.('#nx-bar, #nx-play-menu')) return;
    if (extras.handleKey(e)) {
      e.preventDefault();
      return;
    }

    if (e.code === 'Space') {
      togglePlay();
      e.preventDefault();
    } else if (e.key === 'ArrowLeft') {
      const t = Math.max(0, player.getCurrentTime() - 2);
      if (player.isPlaying()) player.play(t);
      else player.pause(t);
      e.preventDefault();
    } else if (e.key === 'ArrowRight') {
      const t = Math.min(player.getDuration(), player.getCurrentTime() + 2);
      if (player.isPlaying()) player.play(t);
      else player.pause(t);
      e.preventDefault();
    } else if (e.key === 'c') {
      checkChoices();
      e.preventDefault();
    } else if (singerOfKey(e.key) !== null) {
      const activeSlot = state.slots.find((s) => s.active && s.diff <= state.diff);
      if (!activeSlot?.element) return;
      const btn = activeSlot.element.querySelector<HTMLElement>(
        `.slot-body button.choice[data-value="${singerOfKey(e.key)}"]`,
      );
      if (btn && !btn.classList.contains('disabled')) {
        pickSinger(btn, activeSlot);
        e.preventDefault();
      }
    }
  });
}

function syncPlayPauseButtons(): void {
  const playBtn = document.querySelector<HTMLElement>('.jp-play');
  const pauseBtn = document.querySelector<HTMLElement>('.jp-pause');
  if (!playBtn || !pauseBtn) return;
  if (player.isPlaying()) {
    playBtn.style.display = 'none';
    pauseBtn.style.display = 'inline-block';
  } else {
    playBtn.style.display = 'inline-block';
    pauseBtn.style.display = 'none';
  }
}

// ─── UI Updates ─────────────────────────────────────────────────────
function updateDiffButton(): void {
  const btn = document.getElementById('diff');
  if (!btn) return;
  btn.textContent = getDiffLabel();
  btn.classList.remove('btn-warning', 'btn-danger');
  if (state.diff === 2) btn.classList.add('btn-warning');
  else if (state.diff >= 3) btn.classList.add('btn-danger');

  // disable if only one diff level
  const total = state.slots.length;
  const atDiff = getNumSlotsDiff(state.diff) - getNumSlotsDiff(state.diff - 1);
  if (total === atDiff) {
    btn.classList.add('disabled');
  } else {
    btn.classList.remove('disabled');
  }
}

// Runs every animation frame while the song plays, so the elements are looked
// up once and the DOM is only written when what's shown changes. The bar is a
// full-width strip slid in from the left inside a rounded clip: a transform
// skips layout, and unlike scaleX it keeps the pill ends round.
let progressEls: { time: Element | null; bar: HTMLElement | null } | null = null;
let shownSecond = NaN;
let shownFrac = NaN;

function updateProgressDisplay(currentTime: number, duration: number): void {
  progressEls ??= {
    time: document.querySelector('.jp-current-time'),
    bar: document.getElementById('progress-bar'),
  };
  const { time, bar } = progressEls;
  // toTimeStr shows whole seconds, so the text only changes when this does
  const second = Math.floor(currentTime);
  if (time && second !== shownSecond) {
    shownSecond = second;
    time.textContent = toTimeStr(currentTime);
  }
  if (bar && duration > 0) {
    const frac = Math.min(1, Math.max(0, currentTime / duration));
    if (frac !== shownFrac) {
      shownFrac = frac;
      bar.style.transform = `translateX(${(frac - 1) * 100}%)`;
    }
  }
}

function updateVolumeDisplay(vol: number): void {
  const pct = Math.round(vol * 100);
  const slider = document.getElementById('volume-slider') as HTMLInputElement | null;
  if (slider) {
    slider.value = String(pct);
    slider.style.setProperty('--vol-pct', `${pct}%`);
  }
  document.querySelector('.jp-mute')?.setAttribute('aria-pressed', String(vol === 0));
  const icon = document.querySelector('.jp-mute .glyphicon');
  if (icon) {
    icon.classList.toggle('glyphicon-volume-down', vol > 0);
    icon.classList.toggle('glyphicon-volume-off', vol === 0);
  }
}

function applyLyricsMode(mode: number): void {
  const slotsContainer = document.getElementById('slots-container');
  const lyricsContainer = document.getElementById('lyrics-container');
  const lyricsBtn = document.getElementById('lyrics-button');
  const gameSettings = document.getElementById('game-settings');
  const lyricsMenu = document.getElementById('lyrics-menu');
  const checkBtn = document.getElementById('check');
  const resetBtn = document.getElementById('reset');

  if (!slotsContainer || !lyricsContainer) return;

  slotsContainer.classList.remove('with-lyrics', 'with-full-lyrics');
  lyricsContainer.classList.remove('full');
  setPressed(lyricsBtn, false);
  document.body.classList.remove('lyrics-side-open');

  if (mode === 0) {
    if (gameSettings) gameSettings.style.display = '';
    if (lyricsMenu) lyricsMenu.style.display = 'none';
    if (checkBtn) checkBtn.style.display = '';
    if (resetBtn) resetBtn.style.display = '';
    applyCallMode(false);
  } else if (mode === 1) {
    slotsContainer.classList.add('with-lyrics');
    setPressed(lyricsBtn, true);
    document.body.classList.add('lyrics-side-open');
    if (gameSettings) gameSettings.style.display = '';
    if (lyricsMenu) lyricsMenu.style.display = 'none';
    if (checkBtn) checkBtn.style.display = '';
    if (resetBtn) resetBtn.style.display = '';
    applyCallMode(false);
  } else if (mode === 2) {
    slotsContainer.classList.add('with-full-lyrics');
    lyricsContainer.classList.add('full');
    setPressed(lyricsBtn, true);
    if (gameSettings) gameSettings.style.display = 'none';
    if (lyricsMenu) lyricsMenu.style.display = '';
    if (checkBtn) checkBtn.style.display = 'none';
    if (resetBtn) resetBtn.style.display = 'none';
    if (state.calls) applyCallMode(true);
  }

  // Width of the singer columns just changed — refit button labels after
  // the browser commits the new layout. The CSS transition runs ~0.4s, so
  // refit on rAF (immediate) and again post-transition for the final size.
  requestAnimationFrame(fitSlotButtonText);
  setTimeout(fitSlotButtonText, 450);
}

function applyCallMode(enable?: boolean): void {
  const lyricsEl = document.getElementById('lyrics');
  if (!lyricsEl) return;
  const val = enable ?? (state.calls && state.lyricsMode === 2);
  lyricsEl.classList.toggle('call-mode', val);
}

export function switchTheme(theme: string | null): void {
  const themeRegex = /\btheme-\S+/g;
  const selectors = [
    '.navbar', '.main', '#song-title', '.slot', '.meter',
    '#menu-button', '#check', '#lyrics-container', '.lyric',
    '#slots', '#lyrics', '#player-bar',
  ];
  for (const sel of selectors) {
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      // remove all existing theme classes
      const toRemove = el.className.match(themeRegex);
      if (toRemove) toRemove.forEach((cls) => el.classList.remove(cls));
      // add new theme class
      if (theme != null) el.classList.add(`theme-${theme}`);
    });
  }

  // Propagate theme class to <html> so CSS custom properties cascade page-wide
  const htmlEl = document.documentElement;
  (htmlEl.className.match(themeRegex) ?? []).forEach(c => htmlEl.classList.remove(c));
  if (theme != null) htmlEl.classList.add(`theme-${theme}`);

  // --play-btn-bg is defined on #player-bar.theme-*, but #kofi-button lives
  // up in the header. Mirror the resolved value onto <html> so any element
  // can read it via var(--play-btn-bg). Clear the inline style first so the
  // probed value reflects the new theme rule (not last call's inherited value).
  applyThemePalette(theme, () => {
    htmlEl.style.removeProperty('--play-btn-bg');
    const bar = document.getElementById('player-bar');
    const barBg = bar ? getComputedStyle(bar).getPropertyValue('--play-btn-bg').trim() : '';
    if (barBg) htmlEl.style.setProperty('--play-btn-bg', barBg);
  });

  // wrap each word in song title with <span class="word"> for per-word theming
  const titleEl = document.getElementById('song-title');
  if (titleEl) {
    const badge = titleEl.querySelector('.unsynced-badge');
    const text = (badge ? (titleEl.firstChild?.textContent ?? '') : (titleEl.textContent ?? ''));
    titleEl.innerHTML = text.replace(/(\S+)/g, '<span class="word">$1</span>');
    if (badge) titleEl.appendChild(badge);
  }
}

function resizeGameArea(): void {
  const nav = document.querySelector('nav');
  if (!nav) return;
  const winH = window.innerHeight;
  const navH = nav.offsetHeight;
  const slotsContainer = document.getElementById('slots-container');
  const lyricsContainer = document.getElementById('lyrics-container');
  if (slotsContainer) slotsContainer.style.height = `${winH - navH}px`;
  if (lyricsContainer) lyricsContainer.style.height = `${winH - navH}px`;
  fitSlotButtonText();
}

/**
 * Per-button text autofit. Resets each #slots button to its CSS-default
 * font size, then shrinks (down to 9px) only the ones whose text would
 * otherwise overflow. Called on slot build, lyrics-panel toggle, and
 * window resize — all the moments column width can change.
 *
 * Reads and writes are batched so the browser only has to reflow twice
 * even with many slots; text width isn't perfectly linear with font-size
 * so we do a corrective second pass for any button still overflowing.
 *
 * Each shrunk button gets its pre-shrink height pinned via min-height so
 * font scaling never pulls the row height down — only the glyphs change.
 */
function fitSlotButtonText(): void {
  const slots = document.getElementById('slots');
  if (!slots) return;
  const MIN_PX = 9;
  const buttons = Array.from(slots.querySelectorAll<HTMLButtonElement>('button.btn'));
  if (buttons.length === 0) return;

  buttons.forEach((b) => {
    b.style.fontSize = '';
    b.style.minHeight = '';
  });

  const data = buttons.map((b) => {
    if (b.offsetParent === null) return null; // hidden by diff filter
    return {
      naturalFs: parseFloat(window.getComputedStyle(b).fontSize),
      naturalH: b.offsetHeight,
      scrollW: b.scrollWidth,
      clientW: b.clientWidth,
    };
  });

  const targets = data.map((d) => {
    if (!d) return null;
    if (d.scrollW <= d.clientW) return null;
    return Math.max(MIN_PX, d.naturalFs * (d.clientW / d.scrollW));
  });
  buttons.forEach((b, i) => {
    const t = targets[i];
    const d = data[i];
    if (t == null || d == null) return;
    b.style.fontSize = `${t}px`;
    b.style.minHeight = `${d.naturalH}px`;
  });

  buttons.forEach((b, i) => {
    const t = targets[i];
    const d = data[i];
    if (t == null || d == null || t <= MIN_PX) return;
    if (b.scrollWidth <= b.clientWidth) return;
    const tighter = Math.max(MIN_PX, t * (b.clientWidth / b.scrollWidth));
    b.style.fontSize = `${tighter}px`;
  });
}

/** Parse time param: "30" → 30, "1m30" → 90 */
function parseTimeParam(t: string): number {
  const mMatch = t.match(/^(\d+)m(\d*)$/);
  if (mMatch) {
    return parseInt(mMatch[1], 10) * 60 + (mMatch[2] ? parseInt(mMatch[2], 10) : 0);
  }
  const n = parseFloat(t);
  return isNaN(n) ? 0 : n;
}

// ─── Edit Mode ──────────────────────────────────────────────────────
function bindEditToggle(): void {
  document.getElementById('edit-toggle')?.addEventListener('click', () => {
    if (state.editMode) deactivateEditMode();
    else activateEditMode();
  });
}

function activateEditMode(): void {
  // Editing swaps the board out, and nothing is saved until it's back.
  storeChoices();
  setEditMode(true);
  setPressed(document.getElementById('edit-toggle'), true);
  document.body.classList.add('edit-mode');

  // add export button
  const miscControls = document.getElementById('misc-controls');
  if (miscControls && !document.getElementById('edit-export')) {
    const exportBtn = document.createElement('button');
    exportBtn.id = 'edit-export';
    exportBtn.type = 'button';
    exportBtn.className = 'btn btn-info';
    exportBtn.textContent = 'Save Mapping';
    exportBtn.addEventListener('click', () => {
      const song = state.song;
      const edited = exportEditedConfig();
      if (!song || !edited) return;
      exportBtn.disabled = true;
      exportBtn.textContent = 'Saving...';

      const resetBtn = (text: string, cls: string) => {
        exportBtn.textContent = text;
        exportBtn.className = `btn ${cls}`;
        setTimeout(() => {
          exportBtn.textContent = 'Save Mapping';
          exportBtn.className = 'btn btn-info';
          exportBtn.disabled = false;
        }, 2000);
      };

      // No dev server (static build) or a refused save: hand over the edited
      // lines/mapping array so the work isn't lost. It's only that field, not
      // a whole song config, hence the format in the filename.
      const downloadFallback = (reason: unknown) => {
        console.error('save-mapping failed, downloading instead:', reason);
        const data = edited.format === 'lines' ? edited.lines : edited.mapping;
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${song.id}.${edited.format}.json`;
        a.click();
        URL.revokeObjectURL(url);
        resetBtn('Save failed: downloaded', 'btn-warning');
      };

      // A SaveMappingRequest (save-mapping.ts); group disambiguates shared ids.
      fetch('/api/save-mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId: song.id, group: song.group, ...edited }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.ok) resetBtn(`Saved (${data.entries} entries)`, 'btn-success');
          else downloadFallback(data.error);
        })
        .catch(downloadFallback);
    });
    miscControls.appendChild(exportBtn);
  }

  // regenerate slots with edit buttons, pre-select correct answers
  if (state.song) {
    generateSlots(state.slots, state.song.group);
    for (const slot of state.slots) {
      if (!slot.element || slot.ans.length === 0) continue;
      for (const singer of slot.ans) {
        const btn = slot.element.querySelector<HTMLElement>(`[data-value="${singer}"]`);
        if (btn) toggleChoice(btn, slot);
      }
    }
  }
}

function deactivateEditMode(): void {
  setEditMode(false);
  setPressed(document.getElementById('edit-toggle'), false);
  document.body.classList.remove('edit-mode');
  document.getElementById('edit-export')?.remove();

  // regenerate slots without edit buttons
  if (state.song) {
    generateSlots(state.slots, state.song.group);
    restoreChoices();
  }
  changed();
}

