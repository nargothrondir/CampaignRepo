// Retire legacy authenticated page caches without affecting other apps.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("campaignrepo-")) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => new Response("Offline", {
      status: 503, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" }
    })));
  }
});
