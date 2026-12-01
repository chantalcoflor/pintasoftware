/* Pinta service worker (Stage 12).
 * - Static assets: cache first (they are content-hashed).
 * - Employee pages (/me…): network first, cached copy when offline, else the offline page.
 * - Never cached: /api/* (payslip PDFs, personal data), payslip pages, POSTs and server actions.
 * - Web push: shows the notification and opens its link.
 */
const VERSION = "pinta-v1";
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
const OFFLINE = "/offline";
// Registered as /sw.js?dev=1 by `next dev`: dev chunks aren't content-hashed, so don't cache them
const DEV = new URL(self.location.href).searchParams.has("dev");
const PRECACHE = [OFFLINE, "/icons/icon-192.png", "/icons/badge-96.png", "/brand/pinta-logo-primary.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Pages with pay figures or other people's data are never stored on the phone. */
function isPrivate(url) {
  return url.pathname.startsWith("/api/") || url.pathname.startsWith("/me/payslips") || url.pathname.includes("/pdf");
}

function isShellPage(url) {
  return url.pathname === "/me" || url.pathname.startsWith("/me/");
}

self.addEventListener("message", (event) => {
  // Sent on sign-out so the next person on a shared phone sees nothing cached
  if (event.data === "pinta:clear") event.waitUntil(caches.delete(PAGES));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || isPrivate(url)) return;

  if (DEV && url.pathname.startsWith("/_next/")) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Signed out (redirected to the login page): forget cached pages
          if (res.redirected && new URL(res.url).pathname.startsWith("/login")) caches.delete(PAGES);
          else if (res.ok && isShellPage(url)) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { cacheName: PAGES }).then((hit) => hit || caches.match(OFFLINE))),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Pinta", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Pinta", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag || undefined,
      data: { href: data.href || "/me" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = (event.notification.data && event.notification.data.href) || "/me";
  const target = new URL(href, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url === target && "focus" in w) return w.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
