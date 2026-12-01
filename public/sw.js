const CACHE_NAME = 'playhub-pwa-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache
          .addAll(['./', './index.html', './manifest.webmanifest', './icons/icon-192.png'])
          .catch(() => {})
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Nunca intercepta requisições cross-origin (TMDB, Stremio, imdb.su, streams externos)
  if (url.origin !== self.location.origin) return;

  // Nunca intercepta APIs locais, proxy ou streams de vídeo/mídia
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/stream') ||
    req.headers.has('range') ||
    /\.(mp4|mkv|webm|m3u8|ts|mp3|srt|vtt)(\?|$)/i.test(url.pathname)
  ) {
    return;
  }

  // Estratégia Network-First para assets estáticos do app shell (fallback para cache offline)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
