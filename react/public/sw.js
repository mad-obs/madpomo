/* ==========================================================================
   madpomo (React) — service worker

   Same job as the one at the project root: let the app open with no network,
   so an installed madpomo behaves like an installed app. The strategy has to
   differ in one way, though.

   The plain build can list its files, because they are called what they are
   called. This one is bundled: Vite writes `assets/index-Bq7xK2.js` and the
   hash changes on every build, so nobody can write the list down by hand.
   The build does it instead: vite.config.js fills BUNDLE in below with the
   names it just made. All four views are stored on the first visit, so one
   visit is enough to open any of them with no network.

   The version below is still the only way to clear old bundles out: bump
   CACHE on release, and the activate step drops everything from the one
   before it.
   ========================================================================== */

const CACHE = "madpomo-react-v8";

/* Empty in this file and in `npm run dev`; filled in by the build. */
const BUNDLE = [];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        return Promise.all(
          ["./", "./index.html", "./manifest.webmanifest", "./favicon.ico",
           "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"]
            .concat(BUNDLE)
            .map(function (url) {
              return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
            })
        );
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (names) {
        return Promise.all(names.map(function (name) {
          return name === CACHE ? null : caches.delete(name);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  const request = event.request;

  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  /* The page first, always from the network when there is one: it carries the
     <script> tag that names this build's bundle, and a stale one would point
     at files this cache no longer has. */
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          const copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          return response;
        })
        .catch(function () {
          /* settings.html?legal=terms is still settings.html. The page reads
             the rest of the address itself. */
          return caches.match(request, { ignoreSearch: true }).then(function (hit) {
            // the app routes on the hash, so every URL is this one page
            return hit || caches.match("./index.html");
          });
        })
    );
    return;
  }

  /* Everything else is hashed, so a cached copy can never be the wrong
     version of anything — a new build asks for a new name. */
  event.respondWith(
    caches.match(request).then(function (hit) {
      if (hit) return hit;

      return fetch(request).then(function (response) {
        if (!response || response.status !== 200 || response.type !== "basic") return response;

        const copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        return response;
      });
    })
  );
});

/* A notification shown from here (Chrome on Android) does nothing by itself
   when it is tapped, so it brings madpomo back to the front. */
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (windows) {
      return windows.length > 0 ? windows[0].focus() : self.clients.openWindow("./");
    })
  );
});
