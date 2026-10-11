/* Oplex service worker — push notifications + opening the right screen. No caching (keeps dev & deploys simple). */
self.addEventListener("install", () => self.skipWaiting());
// Browsers want a fetch handler before they offer «Install app». It does nothing: requests go to the network as usual.
self.addEventListener("fetch", () => {});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    (async () => {
      // Tell open tabs to refresh their inbox right away.
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      tabs.forEach((c) => c.postMessage({ type: "nova:push" }));
      await self.registration.showNotification(d.title || "Oplex", {
        body: d.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: d.tag,
        renotify: !!d.tag,
        dir: "rtl",
        lang: "ar",
        vibrate: [80, 40, 80],
        data: { url: d.url || "/chat" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/chat", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = tabs.find((c) => new URL(c.url).origin === self.location.origin);
      if (same) {
        await same.focus();
        return same.navigate(url).catch(() => undefined);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
