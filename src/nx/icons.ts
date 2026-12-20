const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

/** Line icons for the new look. Inline so they take the button's colour. */
export const ICON = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/>'),
  play: svg('<path d="M8 5v14l11-7z" fill="currentColor"/>'),
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
  star: svg('<path d="m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/>'),
  dice: svg('<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>'),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"/>'),
  back: svg('<path d="m15 5-7 7 7 7"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  moon: svg('<path d="M19 14.5A8 8 0 0 1 9.5 5a8 8 0 1 0 9.5 9.5z"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  loop: svg('<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>'),
  rack: svg('<path fill="currentColor" stroke="none" d="M3 4h2v16H3zM6 4h2v16H6zM9 6h9v12H9zM19 4h2v16h-2z"/>'),
  carousel: svg('<path fill="currentColor" stroke="none" d="M2 8h4v8H2zM7 5h10v14H7zM18 8h4v8h-4z"/>'),
  wheel: svg('<path fill="currentColor" stroke="none" d="M2 6h8v12H2zM13 4h8v3h-8zM11 10h11v4H11zM13 17h8v3h-8z"/>'),
  wall: svg('<path fill="currentColor" stroke="none" d="M3 3h5v5H3zM10 3h5v5h-5zM17 3h4v5h-4zM3 10h5v5H3zM10 10h5v5h-5zM17 10h4v5h-4zM3 17h5v4H3zM10 17h5v4h-5zM17 17h4v4h-4z"/>'),
};
