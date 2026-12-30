import { inject } from '@vercel/analytics';
import { injectSpeedInsights } from '@vercel/speed-insights';
import { initAboutPage, initChangelogPage } from './ui-about';
import { initBuddy } from './buddy';
import { showLoadError } from './notice';
import { initUiMode } from './ui-mode';
import { IS_EXTRA } from './extra';
import { getStorage } from './storage';
import { ACCOUNT_LINK } from './account-link';
import './nx/pages.css';
import './sw-register';

// Vercel Analytics + Speed Insights — only on the Vercel production host.
// Skips localhost, GH Pages, and preview deploys (which would inflate counts).
const VERCEL_HOSTS = new Set(['bubudesuwho.vercel.app', 'whoranghae.vercel.app']);
if (VERCEL_HOSTS.has(location.hostname)) {
  inject();
  injectSpeedInsights();
}

// Cloudflare Web Analytics — only on the GH Pages deploys it's registered for.
// Off Vercel/local because the beacon endpoint is commonly blocked, producing
// connection-refused stalls; @vercel/analytics covers Vercel separately.
const CF_BEACON_TOKENS: Record<string, string> = {
  'bubudesuwho.github.io': '3971b4c780524ef4a0e30c8c1347d44d',
  'whoranghae.github.io': '24916978afb649059f68f3628b744568',
};
const cfToken = CF_BEACON_TOKENS[location.hostname];
if (cfToken) {
  const s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: cfToken }));
  document.head.appendChild(s);
}

// New look / classic switch, on every page.
initUiMode();

// Favorite-member buddy portrait (every page, no-op when no favorite set).
initBuddy();

// The Voice Guide only has Love-Live dossiers, and Utadle, Versus and the album are Love Live only, so
// hide their nav links on the kpop build (the sidebar partial is shared by both modes).
if (import.meta.env.VITE_APP_MODE === 'kpop') {
  document.querySelectorAll('.guide-nav-link, .anime-only-nav-link').forEach(el => {
    (el.closest('li') ?? el).remove();
  });
}

document.querySelectorAll('.account-nav-link').forEach((a) => {
  if (!ACCOUNT_LINK) a.closest('li')?.remove();
});

// The album draws its own band: it follows the group that's open.
if (import.meta.env.VITE_APP_MODE !== 'kpop' && document.documentElement.classList.contains('titled') && !/\/album(\.html)?$/.test(location.pathname)) {
  import('./nx/title-band').then(m => m.mountTitleBand()).catch(console.error);
}

// Without the song list neither game page gets as far as drawing a board.
function startFailed(err: unknown): void {
  console.error(err);
  if (!document.querySelector('#slots .slot')) {
    showLoadError("Couldn't load the songs. Check your connection and reload the page.");
  }
}

// Someone logged in has their progress kept in step from every page. The account page does its own.
if (import.meta.env.VITE_APP_MODE !== 'kpop' && getStorage('account') && !/\/account(\.html)?$/.test(location.pathname)) {
  import('./sync-start').then(m => m.startSync()).catch(console.error);
}

if (import.meta.env.VITE_APP_MODE !== 'kpop' && location.hash.startsWith('#moved=')) {
  import('./moved').then(m => m.takeIn()).catch(console.error);
}

// detect which page we're on and initialize accordingly
const path = location.pathname;

// `./ui` pulls in player → howler (~36 KB). About / Changelog / Stats don't
// need it, so play.html is the only page that statically loads it.
if (path.endsWith('play.html') || IS_EXTRA) {
  import('./ui').then(m => m.initPlayPage()).catch(startFailed);
} else if (import.meta.env.VITE_APP_MODE !== 'kpop' && /\/learn(\.html)?$/.test(path)) {
  import('./learn/page').then(m => m.initLearnPage()).catch(startFailed);
} else if (path.endsWith('bubudle.html')) {
  import('./bubudle').then(m => m.initBubudlePage()).catch(startFailed);
} else if (path.endsWith('utadle.html')) {
  import('./songguess').then(m => m.initSongGuessPage()).catch(startFailed);
} else if (import.meta.env.VITE_APP_MODE !== 'kpop' && /\/album(\.html)?$/.test(path)) {
  import('./album-page').then(m => m.initAlbumPage()).catch(startFailed);
} else if (import.meta.env.VITE_APP_MODE !== 'kpop' && /\/account(\.html)?$/.test(path)) {
  import('./account-page').then(m => m.initAccountPage()).catch(startFailed);
} else if (path.endsWith('versus.html')) {
  import('./versus').then(m => m.initVersusPage()).catch(startFailed);
} else if (path.endsWith('submission.html')) {
  import('./submission').then(m => m.initSubmissionPage());
} else if (path.endsWith('changelog.html')) {
  initChangelogPage();
} else if (path.endsWith('stats.html')) {
  import('./stats').then(m => m.initStatsPage());
} else if (path.endsWith('guide.html')) {
  import('./guide').then(m => m.initGuidePage());
} else {
  // index.html or /
  initAboutPage();
}
