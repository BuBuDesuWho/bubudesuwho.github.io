// Bubudle's lyric fills with colour in step with the clip, and the play button
// shows bouncing bars while it runs. Fed by the player's tick, which only comes
// while audio is playing, so this module notices for itself when ticks dry up.

import './bubudle-karaoke.css';
import { reducedMotion } from './motion';

/** The player ticks once a frame, so a gap this long means it stopped. */
const STOPPED_AFTER_MS = 120;
/** How far the sweep may run on between two ticks. */
const COAST_MS = 60;
/** A track position that hasn't moved for this long is buffering, not playing. */
const STALLED_AFTER_MS = 250;
/** Further apart than this is a seek or a replay: jump there instead of easing. */
const JUMP_S = 0.35;
const HOLD_MS = 400;
const FADE_MS = 300;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** How much of the line has been sung, 0 to 1. */
export function karaokeProgress(time: number, range: [number, number]): number {
  const length = range[1] - range[0];
  if (!(length > 0)) return time >= range[1] ? 1 : 0;
  return clamp01((time - range[0]) / length);
}

export interface SweepClock {
  /** Last position the audio element reported, and when it last changed. */
  raw: number;
  movedAt: number | null;
  /** Position the sweep is drawn at, and when that was worked out. */
  shown: number;
  at: number;
}

/**
 * Next drawn position. Some browsers only refresh an audio element's
 * currentTime a few times a second, which would move the sweep in visible
 * steps, so run on the wall clock in between and ease toward each new report.
 */
export function followClock(clock: SweepClock | null, raw: number, now: number): SweepClock {
  if (!clock) return { raw, movedAt: null, shown: raw, at: now };
  const moved = raw !== clock.raw;
  const movedAt = moved ? now : clock.movedAt;
  const running = movedAt !== null && now - movedAt < STALLED_AFTER_MS;
  const predicted = clock.shown + (running ? (now - clock.at) / 1000 : 0);
  if (Math.abs(raw - predicted) > JUMP_S) return { raw, movedAt: null, shown: raw, at: now };
  // The first movement says how far the audio got before we heard of it.
  if (moved && clock.movedAt === null) return { raw, movedAt, shown: raw, at: now };
  const eased = moved ? predicted + (raw - predicted) * 0.2 : predicted;
  return { raw, movedAt, shown: Math.max(clock.shown, eased), at: now };
}

let tick: { time: number; range: [number, number]; at: number } | null = null;
let clock: SweepClock | null = null;
let progress = 0;
let stoppedAt: number | null = null;
let frameId: number | null = null;

function lines(): HTMLElement[] {
  return ['bubudle-lyric', 'bubudle-lyric-jp']
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => !!el);
}

/** The inline span the fill is painted on. Each puzzle sets the line's
 *  textContent, which drops the span, so look for it every time. */
function ensureSpan(line: HTMLElement): void {
  const text = line.textContent;
  if (!text || line.firstElementChild?.classList.contains('kara')) return;
  const span = document.createElement('span');
  span.className = 'kara';
  span.textContent = text;
  line.replaceChildren(span);
}

function paint(kp: number, strength: number): void {
  progress = kp;
  for (const line of lines()) {
    ensureSpan(line);
    line.style.setProperty('--kp', kp.toFixed(4));
    line.style.setProperty('--kara-strength', `${(strength * 100).toFixed(1)}%`);
    line.classList.toggle('kara-on', kp > 0 && strength > 0);
  }
}

function setPlaying(playing: boolean): void {
  const btn = document.getElementById('bubudle-play');
  if (!btn) return;
  if (playing && !btn.querySelector('.kara-bars')) {
    const bars = document.createElement('span');
    bars.className = 'kara-bars';
    bars.setAttribute('aria-hidden', 'true');
    bars.append(...[0, 1, 2].map(() => document.createElement('i')));
    btn.append(bars);
  }
  btn.classList.toggle('is-playing', playing);
}

function stop(now: number): void {
  if (!tick) return;
  tick = null;
  clock = null;
  stoppedAt = now;
  setPlaying(false);
}

function frame(): void {
  frameId = null;
  const now = performance.now();
  if (tick && now - tick.at > STOPPED_AFTER_MS) stop(now);

  if (tick) {
    if (reducedMotion()) {
      const inside = tick.time >= tick.range[0] && tick.time <= tick.range[1];
      paint(inside ? 1 : 0, 1);
    } else {
      if (!clock || now - tick.at < COAST_MS) clock = followClock(clock, tick.time, now);
      paint(karaokeProgress(clock.shown, tick.range), 1);
    }
  } else if (stoppedAt !== null) {
    const fade = reducedMotion() ? 1 : clamp01((now - stoppedAt - HOLD_MS) / FADE_MS);
    paint(fade < 1 ? progress : 0, 1 - fade);
    if (progress === 0) stoppedAt = null;
  }
  if (tick || stoppedAt !== null) run();
}

function run(): void {
  if (frameId === null) frameId = requestAnimationFrame(frame);
}

/** A new puzzle is on screen: drop whatever the last one was showing. */
export function karaokeReset(): void {
  if (frameId !== null) cancelAnimationFrame(frameId);
  frameId = null;
  tick = null;
  clock = null;
  stoppedAt = null;
  setPlaying(false);
  paint(0, 0);
}

/** Every player tick. `range` is the sung part of the clip, in track seconds. */
export function karaokeUpdate(time: number, range: [number, number], playing: boolean): void {
  const now = performance.now();
  if (!playing) {
    stop(now);
  } else {
    if (!tick) setPlaying(true);
    tick = { time, range, at: now };
    stoppedAt = null;
  }
  if (tick || stoppedAt !== null) run();
}
