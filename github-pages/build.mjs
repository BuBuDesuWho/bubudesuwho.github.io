// The GitHub Pages copy of the site: every page sends people on to the main
// address. The songs, pictures and changelog stay, because installed Android
// apps read them from here (VITE_CONTENT_BASE in the source's build-android.sh).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const TO = 'https://bubudesuwho.vercel.app/';
const page = readFileSync(new URL('redirect.html', import.meta.url), 'utf8');
for (const name of [...readdirSync('dist').filter((f) => f.endsWith('.html')), '404.html']) {
  writeFileSync(`dist/${name}`, page.replaceAll('__TO__', TO + (/^(index|404)\.html$/.test(name) ? '' : name)));
}
// Browsers that were here before check for a new worker: this one clears up and goes.
writeFileSync('dist/sw.js', `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.map((k) => caches.delete(k)))).then(() => self.registration.unregister())));
`);
