import './cover-wall.css';
import { coverThumbUrl } from '../thumbs';
import { reducedMotion } from '../motion';

// The cover wall behind Utadle and Bubudle: the picked group's covers (every group's
// on All), blurred and dimmed, drifting slowly upward. It's drawn from everything the
// page could ask, so it never points at the answer.

/** Covers fetched per wall; they repeat to fill the screen, so this is what it costs. */
const UNIQUE = 30;
const COLUMNS = 10;
const ROWS = 9;

let wall: HTMLElement | null = null;
let shownKey = '';

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Show these covers on the wall; the same set again (same key) leaves it alone. */
function setWall(key: string, covers: string[]): void {
  if (key === shownKey) return;
  shownKey = key;
  if (!wall) {
    wall = document.createElement('div');
    wall.className = 'nx-wall';
    wall.setAttribute('aria-hidden', 'true');
    const shade = document.createElement('div');
    shade.className = 'nx-wall-shade';
    document.body.prepend(wall, shade);
  }
  const picks = shuffled([...new Set(covers)]).slice(0, UNIQUE);
  if (picks.length === 0) { wall.replaceChildren(); return; }
  // Two copies of the same tiles stacked, so drifting up by one copy loops without a seam.
  const tiles = Array.from({ length: COLUMNS * ROWS }, (_, i) => picks[(i * 7) % picks.length]);
  const track = document.createElement('div');
  track.className = 'nx-wall-track';
  if (reducedMotion()) track.classList.add('nx-still');
  for (const copy of [0, 1]) {
    for (const cover of tiles) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.src = coverThumbUrl(cover);
      if (copy) img.setAttribute('aria-hidden', 'true');
      track.append(img);
    }
  }
  wall.replaceChildren(track);
}

/** setWall once the page is idle, so the clip has the network to itself first. */
export function setWallWhenIdle(key: string, covers: string[]): void {
  const draw = () => setWall(key, covers);
  // A busy phone may never go idle, so it's only waited for so long.
  if (window.requestIdleCallback) window.requestIdleCallback(draw, { timeout: 3000 });
  else setTimeout(draw, 800);
}
