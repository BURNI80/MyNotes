/* Service worker de Mis Notas. Guarda el shell de la PWA para poder abrir la
   app sin conexión; el cuaderno se guarda en el dispositivo. */

const VERSION = '2026-12-16.3';
const CACHE = `misnotas-shell-${VERSION}`;
const SCOPE_URL = new URL(self.registration.scope);
const CORE_PATHS = [
  '',
  'index.html',
  'manifest.webmanifest',
  'icons/favicon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];

function absolute(path) {
  try {
    return new URL(path, SCOPE_URL).href;
  } catch {
    return null;
  }
}

function isSameOrigin(url) {
  try {
    return new URL(url, SCOPE_URL).origin === self.location.origin;
  } catch {
    return false;
  }
}

async function cacheAsset(cache, reference, { parseCss = false } = {}) {
  const url = absolute(reference);
  if (!url || !isSameOrigin(url)) return;
  if (url === absolute('sw.js')) return;
  if (await cache.match(url)) return;
  try {
    const response = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
    if (!response.ok) return;
    await cache.put(url, response.clone());
    if (parseCss && /text\/css/i.test(response.headers.get('content-type') || '')) {
      const css = await response.text();
      const references = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)]
        .map((match) => match[2])
        .filter((value) => value && !value.startsWith('data:') && !value.startsWith('#'));
      await Promise.allSettled(references.map((value) => cacheAsset(cache, new URL(value, url).href)));
    }
  } catch {
    // Un recurso que falla no debe impedir que la app arranque sin conexión.
  }
}

async function precacheShell() {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(CORE_PATHS.map((path) => cacheAsset(cache, path)));

  try {
    const indexUrl = absolute('index.html');
    const response = await fetch(indexUrl, { cache: 'reload', credentials: 'same-origin' });
    if (!response.ok) return;
    const html = await response.clone().text();
    await cache.put(absolute(''), response.clone());
    await cache.put(indexUrl, response.clone());

    const references = [...html.matchAll(/(?:src|href)="([^"]+)"/gi)]
      .map((match) => match[1])
      .filter((value) => value && !value.startsWith('data:') && !value.startsWith('#') && !value.startsWith('http'));
    await Promise.allSettled(references.map((reference) => {
      const url = new URL(reference, SCOPE_URL).href;
      return cacheAsset(cache, url, { parseCss: /\.css(?:\?|$)/i.test(url) });
    }));
  } catch {
    // Si no se puede leer el HTML, quedan los recursos básicos ya guardados.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await precacheShell();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('misnotas-shell-') && key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.href === absolute('sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request);
        if (response.ok && !request.url.includes('?')) {
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return (await cache.match(request, { ignoreVary: true }))
          || (await cache.match(absolute(''), { ignoreVary: true }))
          || (await cache.match(absolute('index.html'), { ignoreVary: true }))
          || new Response('Sin conexión. Abre Mis Notas de nuevo cuando tengas internet.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreVary: true });
    const network = fetch(request)
      .then(async (response) => {
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })
      .catch(() => null);

    if (cached) return cached;

    const response = await network;
    if (response) return response;
    return new Response('', { status: 504, statusText: 'Sin conexión' });
  })());
});
