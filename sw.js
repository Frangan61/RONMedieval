// Service worker minimal : met le jeu en cache pour qu'il s'ouvre même hors ligne.
// Les navigations sont en "réseau d'abord" pour que la page affichée soit toujours à jour.
const CACHE = "ronm-v21";
const SHELL = ["./", "./index.html", "./app.tsx", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const isNav = e.request.mode === "navigate";
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request)
        .then((res) => {
          if (res && res.ok && (e.request.url.startsWith(self.registration.scope) || e.request.url.includes("cdn.tailwindcss.com"))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        })
        .catch(() => hit);
      // Navigation : réseau d'abord (page toujours à jour), cache en secours hors ligne.
      return isNav ? net : (hit || net);
    })
  );
});
