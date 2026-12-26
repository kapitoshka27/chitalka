/* Сама читалка открывается без интернета. Книги кладёт в память устройства страница (home.js), здесь только оболочка. */
const V = 'shell-cc8c16c08063', FILES = ["./", "manifest.webmanifest", "home.js", "app.css", "app.js", "book.js", "fonts/literata-cyrillic.woff2", "fonts/literata-latin.woff2", "fonts/shantell-cyrillic.woff2", "fonts/shantell-latin.woff2", "snd/page1.mp3", "snd/page2.mp3", "snd/page3.mp3", "snd/page4.mp3", "icons/icon.webp", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-mask.png", "icons/apple-touch-icon.png", "room/wall.webp"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('shell-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const home = e.request.mode === 'navigate', p = home ? './' : u.pathname.slice(new URL('./', location).pathname.length); if (!home && !FILES.includes(p)) return;
  e.respondWith(caches.open(V).then(c => c.match(p)).then(r => r || fetch(e.request)));
});
