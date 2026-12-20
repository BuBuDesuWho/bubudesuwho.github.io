import { songColours } from './tint';

// The library rail: every song is one bar as tall as its best score, so the
// whole group's progress shows at once and any part of it is one press away.

export interface RailSong { id: string; title: string; best: number; tick: string }

export interface Rail {
  el: HTMLElement;
  set(songs: RailSong[]): void;
  /** Redraw after a resize or a colour change. */
  draw(): void;
  mark(pos: number): void;
}

export function makeRail(go: (index: number) => void): Rail {
  const el = document.createElement('div');
  el.className = 'nxs-rail';
  el.innerHTML = '<div class="track" role="slider" tabindex="0" aria-label="Jump through the songs" aria-valuemin="1"><canvas></canvas><i></i></div>';
  const track = el.querySelector<HTMLElement>('.track')!;
  const canvas = el.querySelector('canvas')!;
  const pin = el.querySelector<HTMLElement>('i')!;
  let songs: RailSong[] = [];
  let width = 0;
  let marked = -1;

  function draw(): void {
    const box = track.getBoundingClientRect();
    width = box.width;
    if (!width) return;
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    const c = canvas.getContext('2d')!;
    c.scale(dpr, dpr);
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink');
    const dark = document.documentElement.classList.contains('dark-mode');
    const w = box.width / Math.max(1, songs.length);
    const top = 10;
    const H = box.height - 20;
    c.font = '700 12px "Zen Kaku Gothic New", sans-serif';
    let tick = '';
    let free = -1;
    songs.forEach((s, i) => {
      const colours = songColours(s.id);
      const h = s.best ? 5 + ((H - top - 5) * s.best) / 100 : 4;
      c.globalAlpha = s.best ? 1 : 0.35;
      c.fillStyle = s.best ? (dark ? colours.ti : colours.ac) : ink;
      c.fillRect(i * w, H - h, Math.max(1, w - 1), h);
      c.globalAlpha = 1;
      if (s.tick === tick) return;
      tick = s.tick;
      const size = c.measureText(tick).width;
      const x = Math.min(i * w, box.width - size);
      if (x < free) return;
      c.fillStyle = ink;
      c.fillText(tick, x, H + 15);
      free = x + size + 10;
    });
  }

  function mark(pos: number): void {
    const i = Math.max(0, Math.min(songs.length - 1, pos));
    pin.style.transform = `translateX(${((i + 0.5) * width) / Math.max(1, songs.length)}px)`;
    const at = Math.round(i);
    if (at === marked) return;
    marked = at;
    track.setAttribute('aria-valuenow', String(at + 1));
    track.setAttribute('aria-valuetext', songs[at]?.title ?? '');
  }

  const scrub = (e: PointerEvent) => {
    const box = track.getBoundingClientRect();
    go(((e.clientX - box.left) / box.width) * songs.length - 0.5);
  };
  track.addEventListener('pointerdown', (e) => {
    track.setPointerCapture(e.pointerId);
    track.addEventListener('pointermove', scrub);
    scrub(e);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    track.addEventListener(type, () => track.removeEventListener('pointermove', scrub));
  }

  return {
    el, draw, mark,
    set(next) {
      songs = next;
      marked = -1;
      el.hidden = songs.length === 0;
      track.setAttribute('aria-valuemax', String(songs.length));
      draw();
    },
  };
}
