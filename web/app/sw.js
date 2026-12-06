const cacheName = "home-power-shell-v14";
const shell = [
  "/app/",
  "/app/app.css",
  "/app/app.mjs",
  "/app/battery-view.mjs",
  "/app/dtek-schedule-view.mjs",
  "/app/dashboard-view.mjs",
  "/app/daily-statistics-view.mjs",
  "/app/icon-192.png",
  "/app/icon-512.png",
  "/app/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                name.startsWith("home-power-shell-") && name !== cacheName,
            )
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    shell.includes(url.pathname)
  ) {
    event.respondWith(
      fetch(event.request)
        .then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(cacheName);
            await cache.put(url.pathname, response.clone());
          }
          return response;
        })
        .catch(
          async () => (await caches.match(url.pathname)) ?? Response.error(),
        ),
    );
  }
});
