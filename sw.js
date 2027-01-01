/* Lets the installed app open without internet. It stores the app's own files only, never your entries.
 * Online, the newest files are used; offline or on a very slow connection, the stored copies are. */
const CACHE = 'money-manager-app';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/96.png', 'icons/180.png', 'icons/192.png', 'icons/512.png',
  'js/core.js', 'js/store.js', 'js/photos.js', 'js/ui.js', 'js/dialogs.js', 'js/install.js', 'js/app.js'];
const URLS = new Set(FILES.map((f) => new URL(f, self.location).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = event.request.url.split(/[?#]/)[0];
  if (event.request.method !== 'GET' || !URLS.has(url)) return;
  const fresh = fetch(url, { cache: 'no-cache' }).then(async (response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await (await caches.open(CACHE)).put(url, response.clone());
    return response;
  });
  const stored = () => caches.match(url, { cacheName: CACHE });
  const slow = new Promise((resolve) => { setTimeout(resolve, 3000); }).then(stored).then((r) => r || fresh);
  event.respondWith(Promise.race([fresh, slow]).catch(async () => (await stored()) || Response.error()));
  event.waitUntil(fresh.catch(() => {}));
});
