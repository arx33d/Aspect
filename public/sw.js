const SHELL_CACHE = 'aspect-shell-v1';
const DEM_CACHE = 'aspect-dem-tiles-v1';
const MAX_DEM_ENTRIES = 260;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/']).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== DEM_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function trimDemCache(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_DEM_ENTRIES) {
    const removeCount = keys.length - MAX_DEM_ENTRIES;
    await Promise.all(keys.slice(0, removeCount).map((k) => cache.delete(k)));
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cache AWS Terrarium DEM tiles for offline trailhead elevation/route scrubbing
  if (
    url.hostname === 's3.amazonaws.com' &&
    url.pathname.startsWith('/elevation-tiles-prod/terrarium/')
  ) {
    event.respondWith(
      caches.open(DEM_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone()).then(() => trimDemCache(cache));
        }
        return response;
      })
    );
    return;
  }

  // Same-origin app shell & bundled assets: network-first for HTML, cache-first for /assets/
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(
        caches.open(SHELL_CACHE).then(async (cache) => {
          const cached = await cache.match(request);
          if (cached) return cached;
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        })
      );
      return;
    }

    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
            }
            return response;
          })
          .catch(() => caches.match('/'))
      );
    }
  }
});
