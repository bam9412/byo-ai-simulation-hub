// Outpost Hub minimal PWA service worker (FIX-LIST item 4).
// Caches ONLY the static install assets listed in SHELL. Everything else
// (pages, /api/*, /api/video/*, voices) always goes to the network, so private
// board data and videos are never stored in the cache.
const CACHE = "outposthub-shell-v2";
const SHELL = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("outposthub-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // never touch API or video streams
  if (!SHELL.includes(url.pathname)) return; // pages and everything else: network only
  // Manifest is network-first so installed apps pick up manifest changes (e.g. orientation) promptly.
  if (url.pathname === "/manifest.webmanifest") {
    event.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {}); return res; }).catch(() => caches.match(req).then((hit) => hit || Response.error())));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
