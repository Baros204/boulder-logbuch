"use strict";
// Offline-Start: App-Dateien werden auf dem Gerät zwischengespeichert.
// Online wird immer zuerst die aktuelle Version geladen (bei schlechtem Netz nach 4 s der Zwischenspeicher).
// Daten (Supabase) laufen nie über diesen Speicher.

const CACHE = "boulderlog-v1";
const CORE = [
  "./", "index.html", "style.css", "theme.js", "help.js", "extras.js", "app.js", "stats.js", "config.js", "sync.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/apple-touch-icon.png",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function fromNetwork(req, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    fetch(req).then((res) => {
      clearTimeout(t);
      if (res && (res.ok || res.type === "opaque")) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      resolve(res);
    }, (err) => { clearTimeout(t); reject(err); });
  });
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const cdn = url.hostname === "cdn.jsdelivr.net";
  if (!sameOrigin && !cdn) return; // Supabase usw. nicht anfassen

  // Skizzen ändern sich kaum: erst Zwischenspeicher, sonst Netz
  if (sameOrigin && url.pathname.includes("/bilder/")) {
    ev.respondWith(caches.match(req).then((hit) => hit || fromNetwork(req, 15000)));
    return;
  }

  ev.respondWith(
    fromNetwork(req, 4000).catch(() =>
      caches.match(req, { ignoreSearch: true }).then((hit) => {
        if (hit) return hit;
        if (req.mode === "navigate") return caches.match("index.html");
        return Response.error();
      })),
  );
});
