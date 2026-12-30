import { defineConfig, Plugin } from 'vite';
import { resolve } from 'path';
import { cpSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { pwaPlugin } from './pwa/vite-plugin';
import { htmlPartialsPlugin } from './partials/vite-plugin';

function copyAssetsPlugin(): Plugin {
  return {
    name: 'copy-assets',
    closeBundle() {
      const root = resolve(__dirname);
      const dist = resolve(root, 'dist');
      for (const dir of ['css', 'fonts', 'songs']) {
        cpSync(resolve(root, dir), resolve(dist, dir), { recursive: true });
      }
      if (existsSync(resolve(root, 'learn-data'))) cpSync(resolve(root, 'learn-data'), resolve(dist, 'learn-data'), { recursive: true });
      // Each PAGE_REPO ships only its own mode's changelog; copy whichever is present.
      for (const file of ['changelog.anime.json', 'changelog.kpop.json', 'robots.txt', 'sitemap.xml']) {
        const src = resolve(root, file);
        if (existsSync(src)) cpSync(src, resolve(dist, file));
      }
      // Thumbnails are only loaded from css/images/thumbs; skip the duplicate.
      cpSync(resolve(root, 'css', 'images'), resolve(dist, 'assets', 'images'), {
        recursive: true,
        filter: (src) => !/[\\/]thumbs([\\/]|$)/.test(src),
      });
      cpSync(resolve(root, 'sound'), resolve(dist, 'sound'), { recursive: true });
    },
  };
}

function resolveBuildVersion(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return String(Date.now());
  }
}

export default defineConfig(({ command }) => ({
  root: '.',
  base: '/',
  publicDir: false,
  plugins: [htmlPartialsPlugin(), copyAssetsPlugin(), pwaPlugin(resolveBuildVersion())],
  define: {
    __BUILD_VERSION__: JSON.stringify(resolveBuildVersion()),
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        play: resolve(__dirname, 'play.html'),
        changelog: resolve(__dirname, 'changelog.html'),
        stats: resolve(__dirname, 'stats.html'),
        bubudle: resolve(__dirname, 'bubudle.html'),
        utadle: resolve(__dirname, 'utadle.html'),
        versus: resolve(__dirname, 'versus.html'),
        submission: resolve(__dirname, 'submission.html'),
        guide: resolve(__dirname, 'guide.html'),
        extra: resolve(__dirname, 'extra.html'),
        learn: resolve(__dirname, 'learn.html'),
        album: resolve(__dirname, 'album.html'),
        account: resolve(__dirname, 'account.html'),
      },
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/howler')) return 'howler';
          return undefined;
        },
      },
    },
  },
}));
