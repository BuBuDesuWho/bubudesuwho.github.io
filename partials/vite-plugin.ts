// Expands <!-- @include partials/x.html --> markers when a page is built.
// Shared by vite.config.ts and the PAGE_REPO config that scripts/deploy-page.sh
// generates (it copies this folder over), the same way pwa/ is.
import type { Plugin, ResolvedConfig } from 'vite';
import { readFileSync } from 'fs';
import { basename, resolve } from 'path';
import { colourTable, pageColoursBoot } from './page-colours';

// The sidebar lists both sites' groups, but a deploy ships only its own icons.
// Hiding the other buttons at runtime is too late: their images are requested
// as soon as the page is parsed.
export function keepGroupButtons(html: string, groups: string[]): string {
  return html.replace(/<button\b[^>]*\bgroup-button\b[^>]*\bdata-value="([^"]+)"[^>]*>[\s\S]*?<\/button>/g,
    (button, slug) => (groups.includes(slug) ? button : ''));
}

// Runs before the first paint: the saved view (see src/ui-mode.ts) decides which
// half of the page is visible, so waiting for the bundle would flash the other.
// Only the new look moves between pages (nx.css): the rule for it can't be scoped to a class, so it's added here.
const VIEW_BOOT = `<script>(function(){var d=document.documentElement,c=false;try{c=localStorage.getItem('ui')==='classic'}catch(e){}if(c)return;d.classList.add('nx');var s=document.createElement('style');s.textContent='@view-transition{navigation:auto}';document.head.append(s);var m=document.querySelector('meta[name=theme-color]'),k;try{var a=JSON.parse(localStorage.getItem('strip-colours')),n=location.pathname+location.hash+(d.classList.contains('dark-mode')?' dark':'');k=(a.filter(function(x){return x[0]===n})[0]||a[0])[1]}catch(e){}if(!m){m=document.createElement('meta');m.name='theme-color';document.head.append(m)}m.dataset.classic=m.content;m.content=k||'#d9d3ee'})()</script>`;

// The same for the menu: whether the page starts beside the open sidebar. Must
// agree with src/nx/menu-mode.ts, which takes over from it.
export const MENU_BOOT = `(function(){var d=document.documentElement.dataset,m,s;try{m=localStorage.getItem('nx-menu');s=localStorage.getItem('nx-sidebar')}catch(e){}d.menu=m==='side'||m==='cast'?m:matchMedia('(min-width: 1000px)').matches?'side':'cast';d.rail=s===null||s===undefined||s==='true'?'open':'shut'})()`;

export function addViewBoot(html: string): string {
  return html.replace('</head>', () => `${VIEW_BOOT}\n<script>${MENU_BOOT}</script>\n</head>`);
}

/** extra.html is play.html without the tags that would list it anywhere. */
export function extraPage(play: string): string {
  return play
    .replace(/<link rel="canonical"[^>]*>\n?|<meta (?:property="og:|name="(?:description|twitter:))[^>]*>\n?/g, '')
    .replace(/<title>[^<]*<\/title>/, '<title>Extra | BubuDesuWho</title>\n<meta name="robots" content="noindex">');
}

export function htmlPartialsPlugin(): Plugin {
  let config: ResolvedConfig;
  const root = resolve(__dirname, '..');

  return {
    name: 'html-partials',
    configResolved(c) { config = c; },
    transformIndexHtml: {
      order: 'pre',
      handler(source, ctx) {
        const extra = /(^|[\\/])extra\.html$/.test(ctx.filename);
        const html = extra ? extraPage(readFileSync(resolve(root, 'play.html'), 'utf-8')) : source;
        const mode = config.mode === 'kpop' || config.env.VITE_APP_MODE === 'kpop' ? 'kpop' : 'anime';
        const { groups } = JSON.parse(readFileSync(resolve(root, `songs/groups.${extra ? 'extra' : mode}.json`), 'utf-8')) as { groups: string[] };
        const read = (slug: string) => JSON.parse(readFileSync(resolve(root, `songs/${slug}/group.json`), 'utf-8'));
        // Only Love Live has the art and group colours this goes with.
        const colours = mode === 'anime' ? pageColoursBoot(basename(ctx.filename), colourTable(groups.map(read))) : '';
        return addViewBoot(html).replace('</head>', () => `${colours}\n</head>`).replace(/<!--\s*@include\s+(\S+)\s*-->/g, (_match, partialPath) =>
          keepGroupButtons(readFileSync(resolve(root, partialPath), 'utf-8'), groups));
      },
    },
  };
}
