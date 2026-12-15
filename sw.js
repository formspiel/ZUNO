/* =========================================
   ZUNO SERVICE WORKER
   Netz zuerst, bei fehlender Verbindung aus dem Speicher.
   So bekommt man online immer die neueste Version und
   offline die zuletzt geladene.

   Neue Datei in der App? -> unten in FILES eintragen.
========================================= */

const CACHE = "zuno-v4";

const FILES = [
  "./",
  "index.html",
  "zuno-neural.html",
  "css/app.css",
  "css/games.css",
  "css/animations.css",
  "css/navigation.css",
  "css/neural.css",
  "data/en.js",
  "data/fr.js",
  "data/fr-units.js",
  "data/de.js",
  "js/version.js",
  "js/core.js",
  "js/speech.js",
  "js/navigation.js",
  "js/actions.js",
  "js/french-units.js",
  "js/zuno-ai.js",
  "js/zuno-examples.js",
  "js/progress.js",
  "js/games.js",
  "js/neural-engine.js",
  "js/neural-evaluator.js",
  "js/neural-model-worker.js",
  "js/neural.js",
  "js/offline.js",
  "assets/background/waves-light.svg",
  "assets/background/waves-dark.svg",
  "assets/icons/icon-32.png",
  "assets/icons/icon-180.png",
  "assets/mascot/welcome.png",
  "assets/mascot/study.png",
  "assets/mascot/celebrate.png",
  "assets/mascot/think.png",
  "assets/mascot/sleep.png",
  "assets/mascot/thumbs-up.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  /* App-Dateien werden lokal gecacht; optionale Modell-Dateien laufen über das Netz. */
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then(cached =>
          cached ||
          (request.mode === "navigate" ? caches.match("index.html") : undefined) ||
          Response.error()
        )
      )
  );
});
