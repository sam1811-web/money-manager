/* Lets the installed app open without internet. It stores the app's own files only, never your entries.
 * Online, the newest files are used; offline or on a very slow connection, the stored copies are. */
const CACHE = 'money-manager-app';
// Only what the app needs to run. The home-screen icons are left out: the phone keeps its own copy.
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/96.png', 'icons/192.png',
  'js/core.js', 'js/store.js', 'js/photos.js', 'js/icons.js', 'js/ui.js', 'js/dialogs.js', 'js/install.js', 'js/app.js'];
const URLS = new Set(FILES.map((f) => new URL(f, self.location).href));

/** Saves one file, trying again if the connection drops. */
async function store(cache, file, tries = 4) {
  try {
    await cache.add(new Request(file, { cache: 'no-cache' }));
  } catch (error) {
    if (tries <= 1) throw error;
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    await store(cache, file, tries - 1);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => Promise.all(FILES.map((f) => store(cache, f))))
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
