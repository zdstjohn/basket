// Keeps the shopping list page and its scripts so it opens with no signal.
// The list's data comes from localStorage (see lib/list/offline.ts); this file only serves the page itself.
const CACHE = "basket-offline-v1";
const PAGE = "/list";
const MAX_STATIC = 150;
importScripts("/sw-trim.js", "/sw-nav.js");

// What a push shows, and where a tap goes. Inline (not importScripts) so install needs no extra fetch; nothing here is secret.
const PUSH_FALLBACK_BODY = "Open Basket to see what’s next.";
const PUSH_FALLBACK_PATH = "/week";

// Always returns something to show, even when the data is missing or unreadable.
function notificationFrom(data) {
  const n = data && typeof data === "object" && data.notification && typeof data.notification === "object" ? data.notification : null;
  const str = (v) => (typeof v === "string" && v ? v : undefined);
  const title = n && str(n.title);
  const body = n && str(n.body);
  const tag = n && str(n.tag);
  const navigate = n && str(n.navigate);
  const options = {
    body: body || PUSH_FALLBACK_BODY,
    data: { url: navigate || PUSH_FALLBACK_PATH },
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };
  if (tag) options.tag = tag;
  return { title: title || "Basket", options };
}

// The url when it is on our own origin, else the week page.
function openTarget(url, origin) {
  const fallback = origin + PUSH_FALLBACK_PATH;
  if (typeof url !== "string" || !url) return fallback;
  try {
    const u = new URL(url, origin);
    return u.origin === origin ? u.href : fallback;
  } catch {
    return fallback;
  }
}
if (typeof self !== "undefined") Object.assign(self, { notificationFrom, openTarget });
if (typeof module !== "undefined") module.exports = { notificationFrom, openTarget };

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

const SLOW_MS = 4000; // the list waits this long for the network before opening from the saved page

const save = (cache, path) => self.saveOnce(cache, path, (p) => fetch(p, { credentials: "same-origin" }));

// The one signed-in user the page is being saved for, when the worker can tell (see signedInUsers in sw-nav.js).
async function ownerNow() {
  const users = await self.signedInUsers(self.cookieStore);
  return users && users.length === 1 ? users[0] : undefined;
}

// Diagnostic only: what the last savePage did or threw (read by the {type:"diag"} message below; lost if the worker is stopped).
let lastSave = null;

// The page is saved again (not skipped) when the plan says so; the copy carries the time it was saved and whose it is.
async function savePage(cache, path) {
  const res = await fetch(path, { credentials: "same-origin" });
  lastSave = { path, status: res.status, ok: res.ok, redirected: res.redirected, stored: false };
  // A redirect means signed out: never keep a login page as the list.
  if (res.ok && !res.redirected) {
    await cache.put(path, await self.stampSaved(res, Date.now(), await ownerNow()));
    lastSave.stored = true;
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "clear") {
    event.waitUntil(caches.delete(CACHE));
    return;
  }
  if (data && data.type === "diag") {
    // Diagnostic only: tell the sender what this worker holds. App paths only, nothing private.
    event.waitUntil(
      (async () => {
        let names = null;
        let urls = null;
        let error = null;
        try {
          names = await caches.keys();
          urls = (await (await caches.open(CACHE)).keys()).map((r) => new URL(r.url).pathname);
        } catch (e) {
          error = String(e && e.message ? e.message : e);
        }
        if (event.source) event.source.postMessage({ type: "diag", id: data.id, cacheNames: names, cachedPaths: urls, lastSave, error });
      })(),
    );
    return;
  }
  if (!data || data.type !== "precache") return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const ok = (p) => typeof p === "string" && p.startsWith("/");
      const assets = (data.assets || []).filter(ok);
      const plan = self.savedPage(data.page) ? await self.precachePlan((p) => cache.match(p), data.page, assets, Date.now()) : { page: false, assets };
      await Promise.all([
        ...plan.assets.map((p) => save(cache, p).catch(() => {})),
        ...(plan.page
          ? [
              savePage(cache, data.page).catch((e) => {
                lastSave = { path: data.page, error: String(e && e.message ? e.message : e) };
              }),
            ]
          : []),
      ]);
      await trimStatic(cache, MAX_STATIC).catch(() => {});
      // Say whether the page itself is kept now; the page only claims "saved" on ok.
      const kept = self.savedPage(data.page) ? Boolean(await cache.match(data.page).catch(() => undefined)) : false;
      if (event.source) event.source.postMessage({ type: "precached", page: data.page, ok: kept });
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    // File names carry a hash, so a saved copy never goes stale.
    event.respondWith(
      caches.match(url.pathname).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(
                caches.open(CACHE).then(async (c) => {
                  await c.put(url.pathname, copy);
                  await trimStatic(c, MAX_STATIC);
                }),
              );
            }
            return res;
          }),
      ),
    );
    return;
  }

  // The cook page: the same weak-signal race as the list, but the network's answer is never put in the cache.
  // The only /cook copy is the one the precache message saves (the plain /cook render).
  if (req.mode === "navigate" && url.pathname === "/cook") {
    const network = fetch(req);
    const early = async () => self.savedForUser(await caches.match("/cook"), await self.signedInUsers(self.cookieStore));
    const fallback = async () =>
      (await self.offlineStart((p) => caches.match(p), PAGE, (to, status) => Response.redirect(to, status))) || Response.error();
    event.respondWith(
      self.cookNavigation(network, () => caches.match("/cook"), SLOW_MS, (ms) => new Promise((r) => setTimeout(r, ms)), early, fallback),
    );
    event.waitUntil(network.catch(() => {}));
    return;
  }

  if (req.mode === "navigate" && url.pathname === PAGE) {
    const network = fetch(req).then((res) => {
      if (res.ok && !res.redirected) {
        const copy = res.clone();
        // Keep the worker alive until the copy is saved, even if the page was already served from the saved one.
        event.waitUntil(
          Promise.all([caches.open(CACHE), ownerNow().then((owner) => self.stampSaved(copy, Date.now(), owner))])
            .then(([c, stamped]) => c.put(PAGE, stamped))
            .catch(() => {}),
        );
      }
      return res;
    });
    // Only the list goes on a timer: on weak signal it opens from the saved page after SLOW_MS instead of waiting,
    // but only for the person it was saved for (a signed-out or different visitor waits for the network).
    // With no network at all it opens from the saved page as before.
    const early = async () => self.savedForUser(await caches.match(PAGE), await self.signedInUsers(self.cookieStore));
    event.respondWith(
      self
        .raceSaved(network, () => caches.match(PAGE), SLOW_MS, (ms) => new Promise((r) => setTimeout(r, ms)), early)
        .catch(() => Response.error()),
    );
    // The page keeps loading after the timer; let it finish so the saved copy is refreshed.
    event.waitUntil(network.catch(() => {}));
    return;
  }

  // Any other page: only step in when the network is down (a cold start from the Home Screen at /week).
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(
        async () =>
          (await self.offlineStart((p) => caches.match(p), PAGE, (to, status) => Response.redirect(to, status))) ||
          Response.error(),
      ),
    );
  }
});

// A push always shows something, even when its data can't be read (see notificationFrom above).
self.addEventListener("push", (event) => {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {}
  const n = self.notificationFrom(data);
  event.waitUntil(self.registration.showNotification(n.title, n.options));
});

// A tap opens our own page: an open window is moved there, otherwise a new one opens.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data;
  const url = self.openTarget(data && data.url, self.location.origin);
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const win = list[0];
      if (win && typeof win.navigate === "function") {
        try {
          const moved = await win.navigate(url);
          await (moved || win).focus();
          return;
        } catch {}
      }
      await self.clients.openWindow(url);
    })(),
  );
});
