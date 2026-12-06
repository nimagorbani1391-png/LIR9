/* LIR9 PWA service worker — Cloudflare Pages root deployment. */
let messaging = null;
try {
  importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js");
  firebase.initializeApp({
    apiKey: "AIzaSyAEwVm8kBW-9qRl3-EMCIPv3spcQEvHbL0",
    authDomain: "lir9-6d47c.firebaseapp.com",
    projectId: "lir9-6d47c",
    storageBucket: "lir9-6d47c.firebasestorage.app",
    messagingSenderId: "661296771428",
    appId: "1:661296771428:web:1fbc7159d559a8e8be0a71",
    measurementId: "G-NZFFJYY6CS"
  });
  messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || "LIR9";
    return self.registration.showNotification(title, {
      body: payload.notification?.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: payload.data || {}
    });
  });
} catch (error) {
  console.error("LIR9 background push could not initialize:", error);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || "/";
  let targetUrl = "/";
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin) targetUrl = parsed.href;
  } catch {
    targetUrl = "/";
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        if ("navigate" in client) await client.navigate(targetUrl);
        return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});

const CACHE_NAME = "lir9-shell-v6";
const APP_BASE = "/";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/lir9-icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("lir9-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Never intercept cross-origin traffic, API calls, or non-GET requests.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(APP_BASE)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        return (await caches.match("/index.html")) || Response.error();
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
