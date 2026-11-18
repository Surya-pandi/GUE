const CACHE = "gue-offline-v2";
const OFFLINE_URL = "/offline.html";

self.addEventListener("push", (event) => {
  let data;
  try { data = event.data?.json(); } catch { return; }
  if (!data || typeof data.url !== "string" || !/^\/counselling\/join\/[a-f0-9-]{36}$/.test(data.url)) return;
  event.waitUntil(self.registration.showNotification("Your video session is ready", {
    body: "Your counsellor has started. Tap to join your private room.",
    icon: "/images/gue-logo.png", tag: data.tag, data: { url: data.url },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  if (typeof path !== "string" || !/^\/counselling\/join\/[a-f0-9-]{36}$/.test(path)) return;
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href));
});

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_URL)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key.startsWith("gue-offline-") && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    }),
  );
});

// Only a generic offline document is cached. Account pages, API responses,
// form submissions, and videos always use the network.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    event.request.mode !== "navigate" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  event.respondWith(
    fetch(event.request).catch(async () => {
      const fallback = await caches.match(OFFLINE_URL);
      return (
        fallback ||
        new Response("You are offline. Reconnect and try again.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
      );
    }),
  );
});
