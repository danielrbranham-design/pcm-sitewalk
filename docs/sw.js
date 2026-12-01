/* Service worker (v3): app files are fetched fresh whenever there's signal, so updates arrive the next time the app opens;
   the saved copy is used offline or when the network is slow. Drawings + previews precached; full-res 360s cached on first view
   (or all at once via "Save for offline" on a project). */
importScripts("config.js");
const V = self.APP_CONFIG.version;
const PFX = self.APP_CONFIG.instance ? `pcm-${self.APP_CONFIG.instance}-` : "pcm-"; // the test copy has its own caches
const SHELL = PFX + "shell-" + V;
const PANOS = PFX + "panos"; // kept across versions (large)
const SHELL_FILES = [
  "./", "index.html", "theme.css", "config.js", "css/app.css", "js/app.js", "js/planview.js", "js/pano.js", "js/exif.js", "js/match.js", "js/zip.js", "js/store.js", "js/sync.js", "js/imageio.js", "js/video.js", "js/ms.js", "js/shared.js",
  "vendor/pannellum/pannellum.js", "vendor/pannellum/pannellum.css", "manifest.webmanifest",
  "brand/pcm-mark-256.png", "brand/pcm-logo.png", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png",
  "data/projects.json"
];
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: "reload" }))); // never store stale copies
    // derive drawings + previews from the data file
    const data = await (await fetch("data/projects.json")).json();
    const extra = [];
    for (const s of data.sheets) extra.push(s.plan, s.planMd, s.thumb);
    for (const w of data.walks) for (const sh of w.shots) extra.push(sh.preview);
    // PDF reader is only needed for "Try with your own"; cache it too so it works offline
    extra.push("vendor/pdfjs/pdf.min.js", "vendor/pdfjs/pdf.worker.min.js", "vendor/msal/msal-browser.min.js");
    for (let i = 0; i < extra.length; i += 12) await c.addAll(extra.slice(i, i + 12).map((u) => new Request(u, { cache: "reload" })));
    self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PFX + "shell-") && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Microsoft sign-in / Graph calls go straight to the network
  if (url.pathname.includes("/api/")) {
    // team-sync API: files are immutable → cache-first; everything else network-only
    if (/\/api\/file\//.test(url.pathname)) {
      e.respondWith(caches.open(PANOS).then(async (c) => { const hit = await c.match(req); if (hit) return hit; const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res; }));
    }
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(fetch(req, { cache: "no-cache" }).catch(() => caches.match("index.html")));
    return;
  }
  const isPano = /\/data\/.+\/p\d\d\.jpg$/.test(url.pathname);
  if (isPano) {
    e.respondWith((async () => {
      const c = await caches.open(PANOS);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
    return;
  }
  if (url.pathname.endsWith("/data/projects.json")) {
    // network first so data updates show up; cache fallback offline
    e.respondWith(fetch(req).then((res) => { const cl = res.clone(); caches.open(SHELL).then((c) => c.put(req, cl)); return res; }).catch(() => caches.match(req)));
    return;
  }
  // app files: network first (checked against the server so updates show up), saved copy if offline or slower than 4 s
  e.respondWith((async () => {
    const net = fetch(req, { cache: "no-cache" }).then((res) => {
      if (res.ok && res.type === "basic") { const cl = res.clone(); caches.open(SHELL).then((c) => c.put(req, cl)); }
      return res;
    });
    try { return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 4000))]); }
    catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    }
  })());
});
