// Expands <!-- @include partials/x.html --> markers when a page is built.
// Shared by vite.config.ts and the PAGE_REPO config that scripts/deploy-page.sh
// generates (it copies this folder over), the same way pwa/ is.
import type { Plugin, ResolvedConfig } from 'vite';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// The sidebar lists both sites' groups, but a deploy ships only its own icons.
// Hiding the other buttons at runtime is too late: their images are requested
// as soon as the page is parsed.
export function keepGroupButtons(html: string, groups: string[]): string {
  return html.replace(/<button\b[^>]*\bgroup-button\b[^>]*\bdata-value="([^"]+)"[^>]*>[\s\S]*?<\/button>/g,
    (button, slug) => (groups.includes(slug) ? button : ''));
}

export function htmlPartialsPlugin(): Plugin {
  let config: ResolvedConfig;
  const root = resolve(__dirname, '..');

  return {
    name: 'html-partials',
    configResolved(c) { config = c; },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const mode = config.mode === 'kpop' || config.env.VITE_APP_MODE === 'kpop' ? 'kpop' : 'anime';
        const { groups } = JSON.parse(readFileSync(resolve(root, `songs/groups.${mode}.json`), 'utf-8')) as { groups: string[] };
        return html.replace(/<!--\s*@include\s+(\S+)\s*-->/g, (_match, partialPath) =>
          keepGroupButtons(readFileSync(resolve(root, partialPath), 'utf-8'), groups));
      },
    },
  };
}
