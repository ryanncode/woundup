const CACHE_VERSION = "woundup-album-v3";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const ARTWORK_CACHE = `${CACHE_VERSION}-artwork`;

const PRECACHE_URLS = [
  "/album/",
  "/album/manifest.webmanifest",
  "/album/icons/icon-192.png",
  "/album/icons/icon-512.png",
  "/album/icons/apple-touch-icon.png",
];

const BYPASS_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "music.youtube.com",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
  "www.googleapis.com",
  "s.ytimg.com",
  "w.soundcloud.com",
  "api-widget.soundcloud.com",
  "soundcloud.com",
  "m.soundcloud.com",
]);

const ARTWORK_HOSTS = new Set([
  "i.ytimg.com",
  "i9.ytimg.com",
  "img.youtube.com",
  "lh3.googleusercontent.com",
  "yt3.googleusercontent.com",
  "yt3.ggpht.com",
  "i1.sndcdn.com",
  "i2.sndcdn.com",
  "i3.sndcdn.com",
  "i4.sndcdn.com",
]);

function isArtworkHost(hostname) {
  return ARTWORK_HOSTS.has(hostname) || /^i\d*\.ytimg\.com$/.test(hostname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !k.startsWith(CACHE_VERSION))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never intercept YouTube / SoundCloud embeds, player APIs, or Google APIs
  if (BYPASS_HOSTS.has(url.hostname) || url.hostname.endsWith(".googlevideo.com")) {
    return;
  }

  // Opportunistically cache album artwork thumbnails for offline browsing
  if (isArtworkHost(url.hostname)) {
    event.respondWith(
      caches.open(ARTWORK_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok || response.type === "opaque") {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          return new Response("", { status: 404 });
        }
      }),
    );
    return;
  }

  // Bypass SoundCloud audio streams and any remaining non-artwork CDN subdomains
  if (url.hostname.endsWith(".sndcdn.com")) {
    return;
  }

  // Only handle same-origin requests from here on, and never cache localhost dev chunks
  if (
    url.origin !== self.location.origin ||
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1"
  ) {
    return;
  }

  // Navigation requests under /album/: Network-first with cached shell fallback
  if (request.mode === "navigate" && url.pathname.startsWith("/album")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ||
            (await caches.match("/album/"));
          return (
            cached ||
            new Response("Offline — open /album/ once online to cache shell.", {
              status: 503,
              headers: { "Content-Type": "text/plain" },
            })
          );
        }),
    );
    return;
  }

  // Immutable Next.js static chunks & /album/ assets: Cache-first
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/album/")
  ) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      }),
    );
  }
});
