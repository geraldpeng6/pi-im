const VERSION = "pi-im-v1";
const SHELL = ["/", "/offline.html", "/manifest.webmanifest", "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png"];
const DB = "pi-im";
const STORE = "outbox";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function networkFirst(request, fallback) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || (fallback ? (await cache.match(fallback)) ?? Response.error() : Response.error());
  }
}

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "requestId" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function flushOutbox() {
  const db = await idb();
  const rows = await new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  for (const row of rows) {
    try {
      const response = await fetch(`/v1/threads/${row.threadId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${row.token ?? ""}` },
        body: JSON.stringify({ content: row.content, requestId: row.requestId, whenBusy: "steer", clientId: row.requestId }),
      });
      if (response.ok || (response.status >= 400 && response.status < 500)) {
        await new Promise((resolve, reject) => {
          const req = db.transaction(STORE, "readwrite").objectStore(STORE).delete(row.requestId);
          req.onsuccess = resolve;
          req.onerror = () => reject(req.error);
        });
      }
    } catch {
      /* keep for the next sync */
    }
  }
  db.close();
  const clients = await self.clients.matchAll({ type: "window" });
  for (const client of clients) client.postMessage({ type: "outbox-flushed" });
}

self.addEventListener("sync", (event) => {
  if (event.tag === "flush-outbox") event.waitUntil(flushOutbox());
});

self.addEventListener("message", (event) => {
  if (event.data === "flush-outbox") event.waitUntil(flushOutbox());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/v1/threads") && !url.pathname.endsWith("/stream")) {
    event.respondWith(networkFirst(event.request));
    return;
  }
  if (event.request.mode === "navigate") {
    event.respondWith(networkFirst(event.request, "/offline.html"));
    return;
  }
  if (url.pathname.startsWith("/v1/") || url.pathname.endsWith(".js") || url.pathname.endsWith(".css") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(event.request));
  }
});
