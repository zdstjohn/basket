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

// The signed-in user the pages last told us about (precache-all carries it). Safari has no cookieStore in workers, so
// there this is the only way to know whose copy a page is.
let lastUser;

// lastUser is also kept in the cache, because iPhone starts a fresh worker on a cold open.
const USER_KEY = "/__offline/user.json";

async function rememberUser(user) {
  lastUser = user;
  const cache = await caches.open(CACHE);
  await cache.put(USER_KEY, new Response(JSON.stringify({ user }), { headers: { "content-type": "application/json" } }));
}

async function recalledUser() {
  if (lastUser) return lastUser;
  try {
    const hit = await caches.match(USER_KEY);
    const user = hit ? (await hit.json()).user : undefined;
    if (typeof user === "string" && user) lastUser = user;
  } catch {}
  return lastUser;
}

// Who is signed in now: the cookie store when the browser has one, else the user the pages last named.
async function usersNow() {
  const users = await self.signedInUsers(self.cookieStore);
  if (users) return users;
  const user = await recalledUser();
  return user ? [user] : null;
}

// The one signed-in user the page is being saved for, when the worker can tell (see signedInUsers in sw-nav.js).
async function ownerNow() {
  const users = await usersNow();
  return users && users.length === 1 ? users[0] : undefined;
}

// Trims old script/style files, but never one a kept screen needs, and nothing at all until every screen's record
// for the newest build is in (so an update can never leave half an app).
async function trimKept(cache) {
  const keep = await self.recordedAssets(cache);
  if (keep) await trimStatic(cache, MAX_STATIC, keep);
}

// One precache-all at a time: a second message waits for the first, then finds its files already kept.
let precacheRun = Promise.resolve();

async function precacheAll(pages) {
  const cache = await caches.open(CACHE);
  const owner = await ownerNow();
  const result = {};
  for (const page of pages) {
    result[page] = await self.precachePage(page, {
      fetch: (p) => fetch(p, { credentials: "same-origin" }),
      match: (p) => cache.match(p),
      put: (p, r) => cache.put(p, r),
      owner,
      now: Date.now(),
    });
  }
  await trimKept(cache).catch(() => {});
  return { type: "precached", ok: pages.every((p) => result[p].ok), pages: result };
}

// The page is saved again (not skipped) when the plan says so; the copy carries the time it was saved and whose it is.
async function savePage(cache, path) {
  const res = await fetch(path, { credentials: "same-origin" });
  // A redirect means signed out: never keep a login page as the list.
  if (res.ok && !res.redirected) await cache.put(path, await self.stampSaved(res, Date.now(), await ownerNow()));
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "clear") {
    lastUser = undefined;
    event.waitUntil(caches.delete(CACHE));
    return;
  }
  if (data && data.type === "precache-all") {
    const user = typeof data.user === "string" && data.user ? data.user : undefined;
    const asked = Array.isArray(data.pages) ? data.pages : [];
    const pages = self.ALL_PAGES.filter((p) => asked.includes(p));
    const run = precacheRun.then(async () => {
      if (user) await rememberUser(user).catch(() => {});
      return precacheAll(pages);
    });
    precacheRun = run.catch(() => {});
    event.waitUntil(
      run.then(
        (reply) => event.source && event.source.postMessage(reply),
        () => event.source && event.source.postMessage({ type: "precached", ok: false, pages: {} }),
      ),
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
        ...(plan.page ? [savePage(cache, data.page).catch(() => {})] : []),
      ]);
      await trimKept(cache).catch(() => {});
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
                  await trimKept(c);
                }),
              );
            }
            return res;
          }),
      ),
    );
    return;
  }

  // A kept screen that opens with no signal (SERVE_OFFLINE): on weak signal it opens from its saved copy after SLOW_MS,
  // but only for the person it was saved for; with no network at all it opens from the saved copy. Only the list's
  // network answer refreshes its copy; the other screens' copies come from precache-all (the plain render).
  const kept = self.savedPage(url.pathname);
  if (req.mode === "navigate" && kept && self.SERVE_OFFLINE.includes(kept)) {
    const network =
      kept !== PAGE
        ? fetch(req)
        : fetch(req).then((res) => {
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
    const early = async () => self.savedForUser(await caches.match(kept), await usersNow());
    const fallback = async () =>
      (kept !== PAGE && (await self.offlineStart((p) => caches.match(p), PAGE, (to, status) => Response.redirect(to, status)))) ||
      Response.error();
    event.respondWith(
      self.cookNavigation(network, () => caches.match(kept), SLOW_MS, (ms) => new Promise((r) => setTimeout(r, ms)), early, fallback),
    );
    // The page keeps loading after the timer; let it finish so the list's copy is refreshed.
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
