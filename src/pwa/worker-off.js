// 緊急時に sw.js として公開する、自分を消すための Service Worker。使い方は README の「公開」。
self.addEventListener("install", () => void self.skipWaiting());

self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith("narqse-")) await caches.delete(name);
      await self.registration.unregister();
    })(),
  ),
);
