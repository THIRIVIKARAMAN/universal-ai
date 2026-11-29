// Universal AI service worker: lets the app open with no internet.
const VERSION = "universal-ai-v16";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];
const FONT_CSS = "https://fonts.googleapis.com/css2?family=Anek+Latin:wdth,wght@75..125,400..800&family=Mukta:wght@400;500;700&display=swap";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    // Cache every small app file (including tools that load later, like the photo and PDF readers).
    try {
      const list = await (await fetch("/precache.json", { cache: "no-store" })).json();
      await cache.addAll(list.core);
    } catch {
      // Older builds without precache.json: at least cache what index.html points to.
      try {
        const html = await (await fetch("/index.html", { cache: "no-store" })).text();
        await cache.addAll([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]));
      } catch {}
    }
    // Cache the fonts so the app looks the same offline.
    try {
      const cssRes = await fetch(FONT_CSS);
      const css = await cssRes.clone().text();
      await cache.put(FONT_CSS, cssRes);
      const fonts = [...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
      await Promise.all(fonts.map((u) => fetch(u, { mode: "cors" }).then((r) => cache.put(u, r)).catch(() => {})));
    } catch {}
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Remove only older versions of the app's own files. Saved AI models and map tiles stay.
    for (const key of await caches.keys()) if (key.startsWith("universal-ai-v") && key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
  // Then quietly fetch the big engines (photo background remover, PDF reader) for offline use.
  cacheHeavyFiles();
});

async function cacheHeavyFiles() {
  try {
    const cache = await caches.open(VERSION);
    const list = await (await fetch("/precache.json", { cache: "no-store" })).json();
    for (const url of list.heavy) {
      if (await cache.match(url)) continue;
      try {
        const res = await fetch(url, { mode: url.startsWith("/") ? "same-origin" : "cors" });
        if (res.ok) await cache.put(url, res);
      } catch {}
    }
  } catch {}
}

// The page can ask for this again (for example when it comes back online).
self.addEventListener("message", (event) => {
  if (event.data === "cache-heavy") event.waitUntil(cacheHeavyFiles());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  const isModel = url.hostname === "storage.googleapis.com" && url.pathname.startsWith("/mediapipe-models/");
  // Map tiles: keep a copy of every tile the student looks at, so viewed areas work offline.
  // Only tiles that are actually viewed are saved (no bulk downloading, per the tile providers' policies).
  if (TILE_HOSTS.some((h) => url.hostname.endsWith(h))) { event.respondWith(tile(req)); return; }
  if (sameOrigin && url.pathname.startsWith("/offline-maps/")) return; // saved by the map itself, not here
  if (!sameOrigin && !isFont && !isModel) return; // AI, App Check and map search go straight to the network.

  // Pages: try the network for the latest version, fall back to the saved copy.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).then((res) => {
        caches.open(VERSION).then((c) => c.put("/index.html", res.clone()));
        return res;
      }).catch(async () => (await caches.match("/index.html")) || (await caches.match("/")))
    );
    return;
  }

  // Everything else: saved copy first, update it in the background.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req);
    const network = fetch(req).then((res) => {
      if (res.ok || res.type === "opaque") cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await network) || new Response("", { status: 504 });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow("/"))));
});

const TILE_CACHE = "universal-ai-map-tiles";
const TILE_HOSTS = ["tile.openstreetmap.org", "tile.openstreetmap.fr", "tile.opentopomap.org", "tiles.openrailwaymap.org"];
const MAX_TILES = 4000; // about 60-100 MB at most
let tileWrites = 0;
async function tile(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req.url);
  // Use the saved copy straight away; refresh it from the network when there is signal.
  const fresh = fetch(req).then(async (res) => {
    if (res.ok && res.type !== "opaque") {
      await cache.put(req.url, res.clone());
      if (++tileWrites % 100 === 0) trimTiles(cache);
    }
    return res;
  });
  if (hit) { fresh.catch(() => {}); return hit; }
  try { return await fresh; } catch { return new Response("", { status: 504, statusText: "Offline: this map area wasn't viewed before" }); }
}
async function trimTiles(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(k);
}
