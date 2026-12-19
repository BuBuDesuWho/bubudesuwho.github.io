import './bubudle-reveal.css';
import { setPressed } from './a11y';
import { EASE, inkOn, reducedMotion, shade } from './motion';

// The answer on the board: the right tiles turn over into member-coloured
// cards, the last wrong pick greys out, the rest step back. Everything here is
// decoration on buttons game.ts owns; the result is already stored and the
// controls already swapped by the time it runs.

export type RevealOutcome = 'win' | 'loss' | 'skip';

export interface RevealInput {
  slotEl: HTMLElement;
  ans: number[];
  /** The last wrong guess; [] when it isn't known. */
  lastGuess: number[];
  outcome: RevealOutcome;
  colors: Record<number, string>;
  animate: boolean;
}

/** Members without a colour of their own (some K-pop groups) use the site blue. */
const FALLBACK_COLOR = '#076CC4';
const STAGGER_MS = 70;
const STAGGER_TOTAL_MS = 420;
const FLIP_OUT_MS = 140;
const FLIP_IN_MS = 260;
const SPARKLED_TILES = 3;
const SHAKE_MS = 320;
const SHAKE = [0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` }));

export function shake(el: HTMLElement): void {
  if (!reducedMotion()) el.animate(SHAKE, { duration: SHAKE_MS, easing: EASE.out });
}

/** Which tiles are the answer or a miss, and when each answer tile turns. */
export function revealPlan(ans: number[], lastGuess: number[], tileIds: number[]): { answer: number[]; missed: number[]; delays: number[] } {
  const answer = tileIds.filter((id) => ans.includes(id));
  const missed = tileIds.filter((id) => lastGuess.includes(id) && !ans.includes(id));
  const step = answer.length > 1 ? Math.min(STAGGER_MS, STAGGER_TOTAL_MS / (answer.length - 1)) : 0;
  return { answer, missed, delays: answer.map((_, i) => Math.round(i * step)) };
}

const membersOf = (btn: HTMLElement): number[] => btn.dataset.value!.split(',').map(Number);

function layer(cls: string, parent: HTMLElement): HTMLElement {
  const el = document.createElement('span');
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  parent.appendChild(el);
  return el;
}

function removeAfter(el: HTMLElement, anim: Animation): void {
  anim.onfinish = () => el.remove();
  anim.oncancel = () => el.remove();
}

function impact(btn: HTMLElement, color: string, win: boolean, sparkle: boolean, small: boolean): void {
  const face = btn.querySelector<HTMLElement>('.bf-face');
  const x = face ? face.offsetLeft + face.offsetWidth / 2 : btn.offsetWidth / 2;
  const y = face ? face.offsetTop + face.offsetHeight / 2 : btn.offsetHeight / 2;

  const ring = layer('br-ring', btn);
  Object.assign(ring.style, { left: `${x}px`, top: `${y}px`, borderColor: win ? color : 'var(--text-muted)' });
  removeAfter(ring, ring.animate([
    { transform: 'translate(-50%, -50%) scale(.6)', opacity: win ? 0.9 : 0.5 },
    { transform: `translate(-50%, -50%) scale(${small ? 2 : 2.4})`, opacity: 0 },
  ], { duration: 520, easing: EASE.out, fill: 'forwards' }));
  if (!win) return;

  const foil = layer('br-foil', btn);
  const band = layer('br-foil-band', foil);
  removeAfter(foil, band.animate([
    { transform: 'translateX(-150%) skewX(-18deg)' },
    { transform: 'translateX(350%) skewX(-18deg)' },
  ], { duration: 520, easing: 'ease-in-out', fill: 'forwards' }));

  if (!sparkle) return;
  const count = small ? 4 : 6;
  for (let i = 0; i < count; i++) {
    const spark = layer('br-spark', btn);
    const angle = (360 / count) * i + 20;
    const from = (face?.offsetWidth ?? 24) / 2;
    Object.assign(spark.style, { left: `${x}px`, top: `${y}px`, background: color });
    const at = (dist: number, scale: number) => `translate(-50%, -50%) rotate(${angle}deg) translateX(${dist}px) scale(${scale})`;
    removeAfter(spark, spark.animate([
      { transform: at(from, 1), opacity: 1 },
      { transform: at(from + 26 + (i % 3) * 7, 0.3), opacity: 0 },
    ], { duration: 460, easing: EASE.out, fill: 'forwards' }));
  }
}

function wearCard(btn: HTMLElement, color: string): void {
  btn.style.setProperty('--br-c', color);
  btn.style.setProperty('--br-hi', shade(color, 0.35));
  btn.style.setProperty('--br-lo', shade(color, -0.2));
  btn.style.setProperty('--br-ink', inkOn(color));
  btn.classList.add('bf-answer');
}

export function revealBoard({ slotEl, ans, lastGuess, outcome, colors, animate }: RevealInput): void {
  const buttons = [...slotEl.querySelectorAll<HTMLElement>('.slot-body button[data-value]')];
  for (const btn of buttons) {
    setPressed(btn, false);
    btn.style.removeProperty('--member-accent');
    btn.style.removeProperty('--member-accent-border');
  }

  const single = buttons.filter((b) => membersOf(b).length === 1);
  const plan = revealPlan(ans, lastGuess, [...new Set(single.map((b) => membersOf(b)[0]))]);
  for (const btn of buttons) {
    const members = membersOf(btn);
    if (members.length > 1 && members.every((m) => ans.includes(m))) btn.classList.add('bf-answer-group');
  }
  slotEl.classList.add('bf-revealed');

  const move = animate && !reducedMotion();
  const small = window.innerWidth < 768;
  const win = outcome === 'win';
  for (const btn of single) {
    const id = membersOf(btn)[0];
    if (plan.missed.includes(id)) {
      btn.classList.add('bf-miss');
      if (move) shake(btn);
    }
    const i = plan.answer.indexOf(id);
    if (i < 0) continue;
    const color = colors[id] || FALLBACK_COLOR;
    if (!move) { wearCard(btn, color); continue; }

    const turnAway = btn.animate(
      [{ transform: 'perspective(600px) rotateX(0)' }, { transform: 'perspective(600px) rotateX(90deg)' }],
      { duration: FLIP_OUT_MS, delay: plan.delays[i], easing: EASE.in, fill: 'forwards' },
    );
    turnAway.onfinish = () => {
      wearCard(btn, color);
      turnAway.cancel();
      btn.animate(
        [{ transform: 'perspective(600px) rotateX(-90deg)' }, { transform: 'perspective(600px) rotateX(0) scale(1.04)' }],
        { duration: FLIP_IN_MS, easing: EASE.pop },
      ).onfinish = () => impact(btn, color, win, i < SPARKLED_TILES, small);
    };
  }
}
