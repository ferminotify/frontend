// No caching here: a new version can take over right away
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  // A push must always show a notification (userVisibleOnly)
  event.waitUntil(
    self.registration.showNotification(data.title || "Fermi Notify", {
      body: data.body || "Hai ricevuto una notifica.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      data: data.url || "/",
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data || "/", self.location.origin);

  event.waitUntil((async () => {
    // Same-site link: reuse a window already showing the site
    if (url.origin === self.location.origin) {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = windows.find((c) => new URL(c.url).origin === url.origin);
      if (win) {
        await win.focus();
        if (win.url === url.href) return;
        if (await win.navigate(url.href).catch(() => null)) return;
      }
    }
    await self.clients.openWindow(url.href);
  })());
});

// Browser renewed the subscription while the site was closed: tell the backend.
// Saved by the page (src/stores/push.js): { apiUrl, vapidKey, endpoint, auth }
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const saved = await idb("get");
    if (!saved || (!event.newSubscription && !saved.vapidKey)) return;

    const sub = event.newSubscription || await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(saved.vapidKey),
    });
    const json = sub.toJSON();
    if (json.endpoint === saved.endpoint) return;

    const res = await fetch(`${saved.apiUrl}/user/push/resubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ old_endpoint: saved.endpoint, old_auth: saved.auth, endpoint: json.endpoint, keys: json.keys }),
    });
    if (res.ok) await idb("put", { ...saved, endpoint: json.endpoint, auth: json.keys.auth });
  })());
});

function base64UrlToBytes(base64) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

// Same store as src/stores/push.js
function idb(op, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("fermi-notify-push", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const store = db.transaction("kv", op === "get" ? "readonly" : "readwrite").objectStore("kv");
      const req = op === "get" ? store.get("subscription") : store.put(value, "subscription");
      req.onsuccess = () => { db.close(); resolve(op === "get" ? req.result : undefined); };
      req.onerror = () => { db.close(); reject(req.error); };
    };
  });
}
