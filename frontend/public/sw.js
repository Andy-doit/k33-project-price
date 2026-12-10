const CACHE_VERSION = 'k33-shell-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Strict NetworkOnly for all API requests and mutations: never serve stale prices or P0 status
  if (url.pathname.startsWith('/api/') || event.request.method !== 'GET') {
    return;
  }
});
