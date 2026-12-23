// Saved copy first, so a bad connection never blanks the app.
// CHANGE THE NUMBER in CACHE on every release, or phones never get the update.
// An update appears after the app is fully closed and reopened.
const CACHE = 'outfit-picker-v10';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'logic.js', 'photo.js', 'segment.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

// Fonts are a bonus: the app still installs without them.
async function saveFonts(cache) {
  const page = await (await cache.match('index.html')).text();
  const href = page.match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/)[0].replaceAll('&amp;', '&');
  const css = await fetch(href);
  if (!css.ok) return;
  await cache.put(href, css.clone());
  await cache.addAll([...new Set((await css.text()).match(/https:\/\/fonts\.gstatic\.com\/[^)"']+/g))]);
}

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  const limit = new Promise(done => setTimeout(done, 8000));
  await Promise.race([saveFonts(cache).catch(() => {}), limit]);
})()));

self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('outfit-picker-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const { origin } = new URL(e.request.url);
  const font = FONTS.includes(origin);
  if (e.request.method !== 'GET' || (origin !== location.origin && !font)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreSearch: !font, ignoreVary: true });
    if (saved) return saved;
    const fresh = await fetch(e.request);
    if (font && fresh.ok) e.waitUntil(cache.put(e.request, fresh.clone()));
    return fresh;
  })());
});
