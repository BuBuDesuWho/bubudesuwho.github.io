import { loadIndex, loadSongById } from './config';
import { songLines } from './bubudle-lines';
import { MEMBER_COLUMNS, MEMBER_NICKNAMES } from './bubudle-config';
import { cutoutUrls } from './bubudle-card';
import { FaceInfo, decorateMemberButton, face, portraitUrls } from './bubudle-faces';
import { currentDateEst } from './bubudle-daily';
import { getFavorites } from './favorite';
import { addMarks, versusMarks } from './feat-marks';
import { audioSources } from './game';
import { MEMBER_COLORS, groupLabel, memberName } from './groups';
import { announce } from './notice';
import { penlightWave } from './penlights';
import * as player from './player';
import { Strip, barHeights, clipLevels, loadEnvelope, mountStrip } from './songguess-viz';
import { getStorage } from './storage';
import { coverThumbUrl, setCoverSrc } from './thumbs';
import type { MenuSong } from './types';
import { buildMenu, menuGroups } from './ui-menu';
import { initThemeToggle } from './ui-about';
import { Ended, Room, createRoom, openRoom } from './versus-client';
import type { Strength } from './versus-cpu';
import type { CpuRoom } from './versus-cpu-room';
import { ANSWER_MS, CODE_RE, Clip, Mark, MatchView, Member, PlayerView, ROUNDS, VERSUS_GROUPS, VersusGroup, VersusScope, isScope } from './versus-protocol';
import { startWin } from './win-start';
import { setWallWhenIdle } from './nx/cover-wall';
import { setPageGroup } from './nx/page-base';
import { songColours, tintPage } from './nx/tint';
import './songguess.css';
import './versus.css';

// Versus: two people, one link, five clips. The server (workers/versus) runs
// the match and sends it whole after every change; this page draws whatever it
// was last sent, plays the clip, and times the answer from the moment the clip
// is actually heard, so a slow connection doesn't cost points. Against the CPU
// the same match runs in the page (versus-cpu-room.ts) and no server is asked.

const CONTENT_BASE = (import.meta.env.VITE_CONTENT_BASE || import.meta.env.BASE_URL) as string;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let index = new Map<string, MenuSong>();
let scope: VersusScope = 'all';
let me: Member = { group: 'muse', id: 1 };
let code = '';
let room: Room | null = null;
/** The room again when the other player is the CPU, else null. */
let cpu: CpuRoom | null = null;
let strength: Strength = 'normal';
let view: MatchView | null = null;
let strip: Strip;

/** The clip loaded or loading now, and when it was first heard. `ready` once its song is in the player; `silent` while a CPU match can't play it. */
let live: { clip: Clip; heardAt: number | null; stopAt: number | null; ready: boolean; silent: boolean } | null = null;
let startTimer: ReturnType<typeof setTimeout> | undefined;
let clock: Animation | null = null;
/** A CPU match waiting for its tab to be looked at again. */
let held: { at: number; playing: boolean; restart: boolean } | null = null;

// ─── Members ────────────────────────────────────────────────────

const nameOf = (m: Member) => memberName(m.group, m.id) ?? `#${m.id}`;
const colourOf = (m: Member) => MEMBER_COLORS[m.group]?.[m.id];
const faceOf = (m: Member): FaceInfo => ({ name: nameOf(m), color: colourOf(m), urls: portraitUrls(CONTENT_BASE, [m.group], m.id) });

/** The group's singers in the site's usual order, across the three columns. Yu sings alone in one song only, so she has no button. */
function roster(group: VersusGroup): number[] {
  const cols = MEMBER_COLUMNS[group];
  const rows = Math.max(...cols.map((c) => c.length));
  return Array.from({ length: rows }, (_, r) => cols.map((c) => c[r])).flat()
    .filter((id): id is number => id !== undefined && !(group === 'nijigasaki' && id === 13));
}

const groupsIn = (s: VersusScope): readonly VersusGroup[] => (s === 'all' ? VERSUS_GROUPS : [s]);

/** Your favourite from a group in this match, the last one picked first, else whoever you had, else someone from it. */
function defaultMember(s: VersusScope): Member {
  const inPlay = (m: { group: string; id: number } | null): m is Member =>
    !!m && (groupsIn(s) as readonly string[]).includes(m.group) && roster(m.group as VersusGroup).includes(m.id);
  const fav = getFavorites().find(inPlay);
  if (fav) return fav;
  if (inPlay(me)) return me;
  const group = groupsIn(s)[0];
  return { group, id: roster(group)[0] };
}

function drawPicker(host: HTMLElement, s: VersusScope): void {
  if (host.dataset.scope !== s) {
    host.dataset.scope = s;
    host.replaceChildren(...groupsIn(s).flatMap((group) => roster(group).map((id) => {
      const m: Member = { group, id };
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vs-face';
      b.dataset.member = `${group} ${id}`;
      b.title = nameOf(m);
      b.setAttribute('aria-label', nameOf(m));
      b.append(face(faceOf(m), 'bf-face'));
      b.addEventListener('click', () => {
        me = m;
        room?.send({ t: 'member', member: m });
        drawPicker(host, s);
        if (!room) drawStartSides();
      });
      return b;
    })));
  }
  host.querySelectorAll<HTMLElement>('button').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.member === `${me.group} ${me.id}`)));
}

// ─── Page ───────────────────────────────────────────────────────

export async function initVersusPage(): Promise<void> {
  initThemeToggle();
  if (import.meta.env.VITE_APP_MODE === 'kpop') { notice('Versus is Love Live! only for now.'); return; }

  player.initPlayer({
    onTick(time) {
      if (!live) return;
      const { clip } = live;
      if ((live.heardAt === null || live.silent) && time >= clip.start - 0.05) onHeard(live);
      strip.progress((time - clip.start) / (clip.end - clip.start));
      if (live.stopAt !== null && time >= live.stopAt) { player.pause(); setPlaying(false); }
    },
    onEnd: () => setPlaying(false),
    onError: () => onSilent(live),
  });
  strip = mountStrip($('vs-wave'), (f) => { if (live && view?.phase !== 'load') playFrom(live.clip.start + f * (live.clip.end - live.clip.start)); },
    () => (live ? Math.max(1, Math.round(live.clip.end - live.clip.start)) : 1));

  const songs = await loadIndex();
  index = new Map(songs.map((s) => [s.id, s]));
  buildMenu(songs);
  const lately = getStorage('group');
  scope = isScope(lately) ? lately : 'aqours';
  me = defaultMember(scope);
  buildScopes();
  wire();

  const given = new URLSearchParams(location.search).get('m')?.toUpperCase() ?? '';
  if (CODE_RE.test(given)) enter(given);
  else showStart(given ? "That match link isn't right. Ask for it again, or make your own." : '');
}

function notice(text: string): void {
  $('vs-notice').textContent = text;
  $('vs-notice').hidden = !text;
}

const LEVELS: Record<Strength, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

const PANELS = ['vs-start', 'vs-lobby', 'vs-round', 'vs-over'] as const;

function show(panel: (typeof PANELS)[number]): void {
  $('vs-match').hidden = false;
  $('vs-match').classList.toggle('vs-solo', !!cpu);
  for (const p of PANELS) $(p).hidden = p !== panel;
}

/** Before there's a match: your member on one side, the friend still to come. */
function drawStartSides(): void {
  drawSide($('vs-you'), { member: me, online: true, ready: false, score: 0, wins: 0, answered: false, marks: [] }, 'You');
  drawSide($('vs-them'), null, 'Friend');
}

/** The match's group colours, with its covers drifting behind. */
function dress(s: VersusScope): void {
  setPageGroup(s === 'all' ? null : s);
  const covers = [...index.values()].filter((x) => (groupsIn(s) as readonly string[]).includes(x.menu ?? x.group)).map((x) => x.cover);
  setWallWhenIdle(s, covers.filter((c): c is string => !!c));
}

function showStart(why = ''): void {
  room?.close();
  room = null;
  cpu = null;
  held = null;
  view = null;
  quiet();
  code = '';
  history.replaceState(null, '', location.pathname);
  notice(why);
  show('vs-start');
  setScope(scope);
}

function buildScopes(): void {
  const icons = new Map(menuGroups().map((g) => [g.slug, g.icon]));
  $('vs-scopes').append(...([...VERSUS_GROUPS, 'all'] as VersusScope[]).map((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sg-chip';
    b.dataset.scope = s;
    const icon = icons.get(s);
    if (icon) {
      const img = document.createElement('img');
      img.src = icon;
      img.alt = groupLabel(s);
      b.append(img);
    } else b.textContent = s === 'all' ? 'All' : groupLabel(s);
    b.addEventListener('click', () => setScope(s));
    return b;
  }));
}

function setScope(s: VersusScope): void {
  scope = s;
  $('vs-scopes').querySelectorAll<HTMLElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === s)));
  me = defaultMember(s);
  drawPicker($('vs-pick'), s);
  drawStartSides();
  dress(s);
  tintPage(null);
}

function wire(): void {
  const starts = [$<HTMLButtonElement>('vs-create'), $<HTMLButtonElement>('vs-cpu')];
  const starting = (match: Promise<void>, failed: string) => {
    starts.forEach((b) => { b.disabled = true; });
    notice('');
    match.catch(() => notice(failed)).finally(() => starts.forEach((b) => { b.disabled = false; }));
  };
  starts[0].addEventListener('click', () => starting(createRoom(scope).then(enter),
    "Couldn't reach the match server. Check your connection and try again, or play the CPU."));
  starts[1].addEventListener('click', () => starting(enterCpu(), "Couldn't load the clips. Check your connection and try again."));
  const levels = $('vs-levels').querySelectorAll<HTMLElement>('button');
  const setStrength = (s: Strength) => {
    strength = s;
    levels.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === s)));
  };
  levels.forEach((b) => b.addEventListener('click', () => setStrength(b.dataset.level as Strength)));
  setStrength(strength);
  document.addEventListener('visibilitychange', holdWhileHidden);
  $('vs-copy').addEventListener('click', () => void shareLink());
  $<HTMLInputElement>('vs-url').addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
  $('vs-ready').addEventListener('click', ready);
  $('vs-again').addEventListener('click', ready);
  $('vs-share').addEventListener('click', () => void copy(resultText(), $('vs-share')));
  $('vs-leave').addEventListener('click', () => showStart());
  $('vs-quit').addEventListener('click', () => showStart());
  $('vs-play').addEventListener('click', () => {
    if (!live || view?.phase === 'load') return;
    if (player.isPlaying()) { player.pause(); setPlaying(false); } else playFrom(live.clip.start);
  });
}

function enter(c: string): void {
  code = c;
  history.replaceState(null, '', `?m=${c}`);
  $<HTMLInputElement>('vs-url').value = matchUrl();
  room = openRoom(c, () => me, {
    onMessage,
    onOnline: (on) => { if (view) notice(on ? '' : 'Connection lost. Reconnecting…'); },
    onEnded,
  });
}

/** Straight into the first clip: there's nobody to wait for. The clips and rules load on demand, since a friend match never needs them. */
async function enterCpu(): Promise<void> {
  const { openCpuRoom } = await import('./versus-cpu-room');
  room = cpu = openCpuRoom(scope, strength, me, onMessage);
  $('vs-match').scrollIntoView({ block: 'nearest' });
}

/** Nobody is kept waiting by a CPU match, so it stops while its tab is hidden and carries on from there. */
function holdWhileHidden(): void {
  if (!cpu || !live || !view) return;
  if (document.hidden) {
    if (held || view.phase === 'over') return;
    const restart = view.phase === 'play' && live.heardAt === null;
    const playing = $('vs-play').classList.contains('sg-playing');
    held = { at: performance.now(), playing: playing && !restart, restart };
    clearTimeout(startTimer);
    clock?.pause();
    if (playing) player.pause();
    cpu.hold();
  } else if (held) {
    if (live.heardAt !== null) live.heardAt += performance.now() - held.at;
    if (view.phase === 'play') clock?.play();
    if (held.playing) player.play();
    cpu.resume();
  }
}

const ENDED: Record<Ended, string> = {
  gone: "That match isn't there any more. Make a new one and send the link.",
  full: 'That match already has two players. Make your own and send the link.',
  replaced: 'This match is open in another tab.',
};
const onEnded = (why: Ended) => showStart(ENDED[why]);

const matchUrl = () => `${location.origin}${location.pathname}?m=${code}`;

async function copy(text: string, button: HTMLElement): Promise<void> {
  const label = button.dataset.label ??= button.textContent ?? '';
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = "Couldn't copy"; }
  announce(button.textContent);
  setTimeout(() => { button.textContent = label; }, 1600);
}

async function shareLink(): Promise<void> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'BubuDesuWho Versus', text: 'Who knows their voices better?', url: matchUrl() }); return; } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await copy(matchUrl(), $('vs-copy'));
}

function ready(): void {
  room?.send({ t: 'ready' });
}

// ─── The match ──────────────────────────────────────────────────

function onMessage(v: MatchView): void {
  const before = view;
  view = v;
  const restart = held?.restart;
  held = null;
  if (!before) {
    if (isScope(v.scope)) scope = v.scope;
    // A guest arrives before knowing which group is played.
    const mine = groupsIn(scope).includes(v.you.member.group) ? v.you.member : defaultMember(scope);
    if (mine !== v.you.member) room?.send({ t: 'member', member: mine });
    me = mine;
    dress(scope);
    tintPage(null);
  }
  const moved = before?.phase !== v.phase || before.round !== v.round;

  drawSide($('vs-you'), v.you, 'You');
  drawSide($('vs-them'), v.them, cpu ? `CPU (${LEVELS[strength]})` : 'Friend');
  show(v.phase === 'lobby' ? 'vs-lobby' : v.phase === 'over' ? 'vs-over' : 'vs-round');

  if (v.phase === 'lobby') drawLobby(v);
  else if (v.phase === 'over') drawOver(v, moved);
  else {
    if (v.clip && live?.clip.song !== v.clip.song) openClip(v.clip, v.round);
    else if (v.phase === 'load' && moved) openClip(v.clip!, v.round);
    if (v.phase === 'play' && (moved || restart)) startClip(v.startsIn);
    drawRound(v, moved);
    if (v.phase === 'reveal' && moved) onReveal(v);
  }
}

const sideKey = (p: PlayerView | null) => (p ? `${p.member.group} ${p.member.id}` : '');

/** One player's card: their member, name, score and the five rounds. */
function drawSide(host: HTMLElement, p: PlayerView | null, who: string): void {
  if (host.dataset.who !== sideKey(p) || !host.childElementCount) {
    host.dataset.who = sideKey(p);
    host.style.setProperty('--mc', p ? colourOf(p.member) ?? '#8a94a3' : '#8a94a3');
    const art = document.createElement('div');
    art.className = 'vs-art';
    if (p) {
      const [cutout] = cutoutUrls(CONTENT_BASE, p.member.group, p.member.id, currentDateEst());
      const portrait = () => { art.classList.add('vs-art-face'); art.replaceChildren(face(faceOf(p.member), 'bf-face')); };
      if (cutout) {
        const img = document.createElement('img');
        img.alt = '';
        img.onerror = portrait;
        img.src = cutout;
        art.append(img);
      } else portrait();
    } else art.textContent = '?';
    const text = document.createElement('div');
    text.className = 'vs-side-text';
    text.innerHTML = '<b class="vs-who"></b><span class="vs-for"></span><span class="vs-score"></span><span class="vs-pips"></span>';
    host.replaceChildren(art, text);
  }
  const put = (cls: string, text: string) => { const el = host.querySelector(cls)!; if (el.textContent !== text) el.textContent = text; };
  put('.vs-who', who);
  put('.vs-for', !p ? 'Not here yet' : !p.online ? 'Lost connection' : p.ready ? 'Ready' : `Team ${nameOf(p.member)}`);
  put('.vs-score', p ? String(p.score) : '0');
  host.classList.toggle('vs-away', !p?.online);
  host.classList.toggle('vs-locked', !!p && view?.phase === 'play' && p.answered);
  host.classList.toggle('vs-is-ready', !!p?.ready);
  const pips = host.querySelector('.vs-pips')!;
  pips.innerHTML = Array.from({ length: ROUNDS }, (_, i) => {
    const m = p?.marks[i];
    return `<i class="${m ? (m.right ? 'vs-hit' : 'vs-miss') : ''}"></i>`;
  }).join('');
  pips.setAttribute('aria-label', `${p?.marks.filter((m) => m.right).length ?? 0} right`);
}

function drawLobby(v: MatchView): void {
  const what = v.scope === 'all' ? 'every group' : groupLabel(v.scope);
  $('vs-lobby-title').textContent = v.them ? `Five clips from ${what}` : 'Waiting for your friend';
  $('vs-invite').hidden = !!v.them?.online;
  drawPicker($('vs-lobby-pick'), v.scope);
  $('vs-lobby-pick').classList.toggle('vs-picked', v.you.ready);
  const b = $<HTMLButtonElement>('vs-ready');
  b.disabled = v.you.ready || !v.them;
  b.textContent = !v.them ? "You can start once they're here" : v.you.ready ? 'Waiting for them…' : "I'm ready";
}

// ─── A round ────────────────────────────────────────────────────

/** Get a clip ready to play, then tell the server. */
function openClip(clip: Clip, round: number): void {
  quiet();
  const mine: NonNullable<typeof live> = live = { clip, heardAt: null, stopAt: null, ready: false, silent: false };
  $('vs-disc').style.setProperty('--cover', 'none');
  $('vs-play').classList.remove('sg-revealed');
  strip.draw(clip.song + clip.start);
  strip.levels(barHeights(clip.song + clip.start));
  strip.progress(0);
  setLyric('', '');
  drawTiles(clip.group);
  void loadEnvelope(clip.song).then((env) => { if (env && live === mine) strip.levels(clipLevels(env, clip.start, clip.end - clip.start)); });
  void loadSongById(clip.song).then(async (song) => {
    if (live !== mine) return;
    if (!song) { onSilent(mine); return; }
    const line = songLines(song)?.lines.find((l) => Math.abs(l.range[0] - clip.start) < 0.01 && Math.abs(l.range[1] - clip.end) < 0.01);
    setLyric(line?.lyric ?? '', line?.lyricJp ?? '');
    const src = audioSources(song);
    player.setPreload(true);
    player.loadSong(src.ogg, src.m4a, src.fallback);
    mine.ready = true;
    await player.cue(clip.start);
    if (live === mine) room?.send({ t: 'loaded', round });
  });
}

function setLyric(text: string, jp: string): void {
  const line = $('vs-lyric');
  line.textContent = text;
  line.dataset.len = text.length > 56 ? 'longer' : text.length > 36 ? 'long' : '';
  $('vs-lyric-jp').textContent = jp;
}

function setPlaying(on: boolean): void {
  $('vs-play').classList.toggle('sg-playing', on);
  $('vs-play').setAttribute('aria-label', on ? 'Pause' : 'Play the clip again');
  strip.playing(on);
}

/** Play the current song from here: to the end of the clip while it's being guessed, on through the song after. */
function playFrom(time: number): void {
  if (!live) return;
  live.stopAt = view?.phase === 'play' ? live.clip.end + 0.25 : null;
  // Its song never arrived; the player still holds the one before.
  if (!live.ready) return;
  player.play(time);
  setPlaying(true);
}

/** The clip starts for both players `inMs` from now; negative when we're coming back to one already running. */
function startClip(inMs: number): void {
  const mine = live;
  clearTimeout(startTimer);
  startTimer = setTimeout(() => {
    if (live !== mine || !live || view?.phase !== 'play') return;
    playFrom(live.clip.start);
    // Never heard (audio blocked or failed): time from when it should have been.
    const due = performance.now() + Math.min(0, inMs);
    setTimeout(() => {
      if (live !== mine || !mine || mine.heardAt !== null || held) return;
      onSilent(mine);
      mine.heardAt = due;
    }, 2500);
  }, Math.max(0, inMs));
  clock?.cancel();
  clock = $('vs-clock').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ANSWER_MS, delay: inMs, fill: 'both' });
}

/** The clip can be heard: both answers are timed from here. */
function onHeard(clip: NonNullable<typeof live>): void {
  const late = clip.silent;
  clip.heardAt = performance.now();
  clip.silent = false;
  cpu?.heard();
  if (late && view?.phase === 'play') drawRound(view, false);
}

/** The clip can't be heard, so the CPU mustn't score on it. Two people sort that out between them. */
function onSilent(clip: typeof live): void {
  if (!cpu || !clip || clip !== live || clip.silent || clip.heardAt !== null) return;
  clip.silent = true;
  cpu.silent();
  if (view?.phase === 'play') drawRound(view, false);
}

/** Stop whatever's playing or about to. */
function quiet(): void {
  clearTimeout(startTimer);
  clock?.cancel();
  clock = null;
  live = null;
  player.stop();
  if (strip) setPlaying(false);
}

function drawTiles(group: VersusGroup): void {
  const host = $('vs-tiles');
  if (host.dataset.group === group) return;
  host.dataset.group = group;
  host.replaceChildren(...roster(group).map((id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-default';
    b.dataset.value = String(id);
    decorateMemberButton(b, faceOf({ group, id }), (MEMBER_NICKNAMES[group] ?? {})[id]);
    const c = colourOf({ group, id });
    if (c) b.style.setProperty('--mc', c);
    b.addEventListener('click', () => answer(id));
    return b;
  }));
}

function answer(pick: number): void {
  if (!view || !live || view.phase !== 'play' || view.yourPick !== null || view.startsIn > 0 && !live.stopAt) return;
  const ms = live.heardAt === null ? 0 : performance.now() - live.heardAt;
  view.yourPick = pick;
  room?.send({ t: 'answer', round: view.round, pick, ms: Math.round(ms) });
  drawRound(view, false);
}

const last = (p: PlayerView | null): Mark | undefined => p?.marks[p.marks.length - 1];

function drawRound(v: MatchView, moved: boolean): void {
  const revealed = v.phase === 'reveal' ? v.played[v.played.length - 1] : null;
  const say = revealed ? verdict(v, revealed.answer)
    : v.phase === 'load' ? `Clip ${v.round + 1} of ${ROUNDS}`
      : v.yourPick === null ? (live?.silent ? "No sound. CPU sits out." : "Who's singing?")
        : cpu ? 'Locked in. CPU next…' : v.them?.online ? 'Locked in. Waiting for your friend…' : 'Locked in.';
  if ($('vs-say').textContent !== say) $('vs-say').textContent = say;

  const [mine, theirs] = revealed ? [last(v.you)?.pick, last(v.them)?.pick] : [v.yourPick, null];
  const tiles = $('vs-tiles');
  tiles.classList.toggle('vs-open', v.phase === 'play' && v.yourPick === null);
  tiles.classList.toggle('vs-shown', !!revealed);
  tiles.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    const id = Number(b.dataset.value);
    b.classList.toggle('vs-mine', id === mine);
    b.classList.toggle('vs-theirs', id === theirs);
    b.classList.toggle('vs-answer', id === revealed?.answer);
    b.classList.toggle('vs-wrong', !!revealed && id !== revealed.answer && (id === mine || id === theirs));
    b.setAttribute('aria-pressed', String(id === mine));
  });

  if (moved) {
    const song = revealed && index.get(revealed.clip.song);
    $('vs-song').textContent = song ? `${song.name} · ${groupLabel(song.group)}` : '';
  }
}

function verdict(v: MatchView, answerId: number): string {
  const name = nameOf({ group: v.clip!.group, id: answerId });
  const mine = last(v.you);
  if (mine?.right) return `Yes, ${name}! +${mine.points}`;
  return mine?.pick == null ? `Time's up. It was ${name}.` : `It was ${name}.`;
}

function onReveal(v: MatchView): void {
  clock?.pause();
  const { clip } = v.played[v.played.length - 1];
  const cover = index.get(clip.song)?.cover;
  if (cover) {
    $('vs-disc').style.setProperty('--cover', `url("${coverThumbUrl(cover)}")`);
    $('vs-play').classList.add('sg-revealed');
  }
  // The song carries on past the clip until the next one.
  if (live) {
    live.stopAt = null;
    if (!player.isPlaying()) playFrom(Math.max(live.clip.start, player.getCurrentTime()));
  }
  if (v.next) {
    const { song, start } = v.next;
    void loadEnvelope(song);
    void loadSongById(song).then((s) => {
      if (!s || view?.next?.song !== song) return;
      const src = audioSources(s);
      player.prepare([{ ogg: src.ogg, m4a: src.m4a, at: start }]);
    });
  }
}

// ─── The end ────────────────────────────────────────────────────

const result = (v: MatchView) => Math.sign(v.you.score - (v.them?.score ?? 0));

function drawOver(v: MatchView, moved: boolean): void {
  const again = $<HTMLButtonElement>('vs-again');
  again.disabled = v.you.ready;
  again.textContent = v.you.ready ? 'Waiting for them…' : v.them?.ready ? 'Rematch (they want one)' : 'Rematch';
  if (!moved) return;
  const won = result(v);
  const wins = v.you.wins + (v.them?.wins ?? 0) > 1 ? ` (${v.you.wins}–${v.them?.wins ?? 0} in matches)` : '';
  $('vs-verdict').textContent = `${won > 0 ? 'You win!' : won < 0 ? `${cpu ? 'The CPU' : 'Your friend'} wins` : "It's a tie"} ${v.you.score}–${v.them?.score ?? 0}${wins}`;
  announce($('vs-verdict').textContent!);
  const heads = document.createElement('li');
  heads.className = 'vs-heads';
  heads.innerHTML = `<span>You</span><span>${cpu ? 'CPU' : 'Friend'}</span>`;
  $('vs-recap').replaceChildren(heads, ...v.played.map(({ clip, answer: id }, i) => {
    const song = index.get(clip.song);
    const row = document.createElement('li');
    const img = document.createElement('img');
    img.alt = '';
    if (song?.cover) setCoverSrc(img, song.cover);
    const words = document.createElement('a');
    words.href = `play.html#${clip.song}`;
    words.innerHTML = '<b></b><span></span>';
    words.firstElementChild!.textContent = song?.name ?? clip.song;
    words.lastElementChild!.textContent = nameOf({ group: clip.group, id });
    const points = (m: Mark | undefined) => {
      const el = document.createElement('span');
      el.className = `vs-points ${m?.right ? 'vs-hit' : 'vs-miss'}`;
      el.textContent = m?.right ? `+${m.points}` : m?.pick == null ? '–' : nameOf({ group: clip.group, id: m.pick });
      return el;
    };
    row.append(img, words, points(v.you.marks[i]), points(v.them?.marks[i]));
    return row;
  }));
  if (live) tintPage(live.clip.song);
  $('vs-won').replaceChildren();
  if (cpu && won > 0) {
    addMarks(versusMarks(v.scope, v.you.marks.map((m) => m.points), v.them!.marks.map((m) => m.points)));
    void startWin(v).then((section) => { if (section && view?.phase === 'over') $('vs-won').replaceChildren(section); });
  }
  if (won > 0) penlightWave([colourOf(v.you.member) ?? songColours(v.played[0].clip.song).ac]);
}

function resultText(): string {
  if (!view) return '';
  const row = (p: PlayerView | null) => (p?.marks ?? []).map((m) => (m.right ? '🟩' : m.pick === null ? '⬛' : '🟥')).join('');
  const what = view.scope === 'all' ? 'Love Live!' : groupLabel(view.scope);
  return [
    `BubuDesuWho Versus · ${what}`,
    `${row(view.you)} ${view.you.score} me (${nameOf(view.you.member)})`,
    `${row(view.them)} ${view.them?.score ?? 0} ${cpu ? `CPU, ${LEVELS[strength]}` : 'friend'}${view.them ? ` (${nameOf(view.them.member)})` : ''}`,
    `${location.origin}${location.pathname}`,
  ].join('\n');
}
