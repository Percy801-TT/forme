const CACHE = "forme-audio-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!/^\/api\/sessions\/[^/]+\/audio$/.test(url.pathname)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(event.request);
      if (cached) return cached;
      return fetch(event.request);
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data.url !== "string") return;
  if (data.type === "CACHE_AUDIO") {
    event.waitUntil(
      (async () => {
        const response = await fetch(data.url, { credentials: "include" });
        if (!response.ok) return;
        const cache = await caches.open(CACHE);
        await cache.put(data.url, response);
      })(),
    );
  }
  if (data.type === "DELETE_AUDIO") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        await cache.delete(data.url);
      })(),
    );
  }
});
