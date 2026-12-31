const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

const ASKED = '<path d="M16.6 5.2a2.6 2.6 0 1 1 3.700 2.400c-1 .5-1.400 1-1.400 2"/><circle fill="currentColor" cx="18.900" cy="13" r=".6"/>';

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

/** One for each page in the menus: a line drawing with one part filled in. */
export const PAGE_ICON = {
  songs: svg('<circle cx="12" cy="12" r="9.500"/><circle fill="currentColor" cx="12" cy="12" r="2.200"/><path d="M6.500 12A5.500 5.500 0 0 1 12 6.500"/>'),
  bubudle: svg(`<circle fill="currentColor" cx="8.500" cy="9" r="3.600"/><path fill="currentColor" d="M2 20.500c0-3.800 2.600-5.600 6.500-5.600s6.500 1.800 6.500 5.600z"/>${ASKED}`),
  utadle: svg(`<ellipse fill="currentColor" cx="5.800" cy="18" rx="3.200" ry="2.600"/><path d="M9 18V4.500c.6 2.500 3.800 3 3.800 6.300"/>${ASKED}`),
  versus: svg('<circle fill="currentColor" cx="7" cy="8" r="2.800"/><path fill="currentColor" d="M2 19.500c0-3.600 2-5.200 5-5.200s5 1.600 5 5.200z"/><circle cx="17.200" cy="8" r="2.800"/><path d="M15.500 14.600c.5-.2 1.100-.3 1.700-.3 3 0 5 1.600 5 5.200H16"/>'),
  album: svg('<path d="M8.500 5 9 3l12 3.300L18 18"/><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M3 7h12.500v15H3zM9.250 9.800l1.400 2.900 3.200.4-2.350 2.200.6 3.200-2.850-1.600-2.850 1.600.6-3.200-2.350-2.200 3.200-.4z"/>'),
  account: svg('<path d="M8.500 8 12 2l3.500 6"/><rect x="4" y="8" width="16" height="13.500" rx="2"/><circle fill="currentColor" cx="12" cy="13" r="1.700"/><path fill="currentColor" d="M8.500 18.500c.3-1.700 1.600-2.200 3.500-2.200s3.200.5 3.500 2.200z"/>'),
  stats: svg('<path d="M3 21h18M5 13h3v5H5zM10.500 9h3v9h-3z"/><path fill="currentColor" d="M16 4h3v14h-3z"/>'),
  learn: svg('<path d="M12 6.500C9.500 4.500 6.500 4 3 4v14.500c3.500 0 6.500.5 9 2.500 2.500-2 5.500-2.500 9-2.500V4c-3.500 0-6.500.5-9 2.500z"/><path fill="currentColor" d="M12 6.500C14.500 4.500 17.500 4 21 4v14.500c-3.500 0-6.500.5-9 2.500z"/>'),
  guide: svg('<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path fill="currentColor" d="M4 14.500h2.500v5.500H4zM17.500 14.500H20v5.500h-2.500z"/>'),
  changelog: svg('<path fill="currentColor" stroke-width="3" d="M5 5.500h.01M5 12h.01M5 18.500h.01"/><path d="M10.500 5.500H20M10.500 12H20M10.500 18.500H16"/>'),
  submission: svg('<path d="M12 20.500H4V3.500h13V8M7.500 8H13M7.500 12.500h3"/><path fill="currentColor" d="m13 17 6.500-6.500 2 2L15 19l-2.700.7z"/>'),
  about: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500"/><circle fill="currentColor" cx="12" cy="7.500" r=".7"/>'),
  theme: svg('<circle cx="12" cy="12" r="8.500"/><path fill="currentColor" d="M12 3.500a8.500 8.500 0 0 1 0 17z"/>'),
  classic: svg('<rect x="3" y="4" width="18" height="16" rx="1.500"/><path d="M3 9h18M12 9v11"/><path fill="currentColor" d="M3 5h18v4H3z"/>'),
  side: svg('<rect x="3" y="4" width="18" height="16" rx="1.500"/><path fill="currentColor" d="M3 5.500h6v13H3z"/>'),
  cast: svg('<rect fill="currentColor" x="3" y="4" width="18" height="6.500" rx="1"/><rect x="3" y="14" width="7.500" height="6.500" rx="1"/><rect x="13.500" y="14" width="7.500" height="6.500" rx="1"/>'),
  close: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
};
