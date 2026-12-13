/* travel service worker. Bump VERSION on every release that changes the shell. */
const VERSION = 'v1';
const SHELL = `travel-shell-${VERSION}`;
const API = `travel-api-${VERSION}`;
const FONTS = 'travel-fonts-v1';
const KEEP = [SHELL, API, FONTS];

// App shell. Missing files are tolerated (each one is cached on its own).
const PRECACHE = [
  '/',
  '/config.json',
  '/index.html',
  '/manifest.webmanifest',
  '/css/app.css',
  '/css/features.css',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-192.png',
  '/icons/maskable-512.png',
  '/js/main.js',
  '/js/core/api.js',
  '/js/core/auth.js',
  '/js/core/boot.js',
  '/js/core/dom.js',
  '/js/core/i18n.js',
  '/js/core/router.js',
  '/js/core/store.js',
  '/js/core/ui.js',
  '/js/features/checklists.js',
  '/js/features/documents.js',
  '/js/features/expenses.js',
  '/js/features/index.js',
  '/js/features/itinerary.js',
  '/js/features/pwa.js',
  '/js/features/reminders.js',
  '/js/features/strings.js',
  '/js/features/util.js',
  '/js/views/common.js',
  '/js/views/invite.js',
  '/js/views/legs.js',
  '/js/views/login.js',
  '/js/views/members.js',
  '/js/views/overview.js',
  '/js/views/recap.js',
  '/js/views/settings.js',
  '/js/views/shell.js',
  '/js/views/stays.js',
  '/js/views/tickets.js',
  '/js/views/trip.js',
  '/js/views/trips.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(PRECACHE.map((url) =>
      fetch(url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => (res.ok ? cache.put(url, res) : null))
        .catch(() => null)));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('travel-') && !KEEP.includes(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  // Sent on sign-out so another person on this device never sees cached trips offline.
  if (type === 'CLEAR_API_CACHE') event.waitUntil(caches.delete(API));
});

async function networkFirst(request, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok && res.type !== 'opaque') cache.put(key || request, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(key || request);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone()).catch(() => {});
  return res;
}

async function staleWhileRevalidate(event, cacheName) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: false });
  const net = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
    return res;
  });
  if (hit) {
    event.waitUntil(net.catch(() => null));
    return hit;
  }
  return net;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // never cache writes
  const url = new URL(request.url);

  // Google Fonts: cache-first (CSS and font files).
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request, FONTS));
    return;
  }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;

  // Public recap and dev uploads are not part of the app.
  if (path.startsWith('/recap/') || path === '/recap' || path.startsWith('/dev-upload/')) return;

  if (path.startsWith('/api/')) {
    // Signed download URLs and exports are never cached.
    if (/\/download\/?$/.test(path) || path.startsWith('/api/me/export')) return;
    if (/^\/api\/(trips|me)(\/|$)/.test(path)) {
      event.respondWith(networkFirst(request, API));
    }
    return; // other API calls go straight to the network
  }

  if (path === '/config.json') {
    event.respondWith(networkFirst(request, SHELL, '/config.json'));
    return;
  }

  // SPA navigations: network-first, offline falls back to the cached shell.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        if (res && res.ok && url.pathname === '/') {
          const copy = res.clone();
          event.waitUntil(caches.open(SHELL).then((c) => c.put('/index.html', copy)).catch(() => {}));
        }
        return res;
      } catch {
        const cache = await caches.open(SHELL);
        return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
      }
    })());
    return;
  }

  event.respondWith(staleWhileRevalidate(event, SHELL));
});
