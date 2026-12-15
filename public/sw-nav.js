// When a page opens with no signal and the shopping list is saved, send the person to the list.
// `match` looks a path up in the cache; `redirect` builds the redirect response (Response.redirect in the worker).
async function offlineStart(match, page, redirect) {
  const saved = await match(page);
  return saved ? redirect(page, 302) : null;
}

// Serves the network's answer, unless it is slower than `ms` and `early` finds a copy: then that copy.
// `network` is the page request (already saving its own copy); `saved` looks the saved copy up; `sleep(ms)` is the timer;
// `early` (default `saved`) is the lookup used when the timer fires, which may refuse a copy that is not the signed-in person's.
// A failed network falls back to `saved`. With nothing found, it keeps waiting for the network.
function raceSaved(network, saved, ms, sleep, early = saved) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      fn(v);
    };
    network.then(
      (res) => finish(resolve, res),
      (err) =>
        saved().then(
          (hit) => (hit ? finish(resolve, hit) : finish(reject, err)),
          () => finish(reject, err),
        ),
    );
    sleep(ms).then(async () => {
      if (done) return;
      const hit = await early().catch(() => undefined);
      if (hit) finish(resolve, hit);
    });
  });
}

// Keeps one path in the cache. A path already there is left alone (no second request, and the page the
// navigation just stored is not rendered again). A redirect means signed out: never keep a login page.
async function saveOnce(cache, path, fetchPath) {
  if (await cache.match(path)) return;
  const res = await fetchPath(path);
  if (res.ok && !res.redirected) await cache.put(path, res);
}

const SAVED_AT = "x-basket-saved-at";
const SAVED_FOR = "x-basket-saved-for";
const PAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// The same response with the time it was saved, and the user it was saved for when known, so a later visit can tell
// how old the saved page is and whose it is.
async function stampSaved(res, now, owner) {
  const headers = new Headers(res.headers);
  headers.set(SAVED_AT, String(now));
  if (typeof owner === "string" && owner) headers.set(SAVED_FOR, owner);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// Supabase keeps the session in sb-<ref>-auth-token, split into .0, .1, ... when long (the code verifier is not a session).
const AUTH_COOKIE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;

// The user id in one session cookie value: "base64-" + base64url(JSON) (@supabase/ssr), or older plain JSON. Null if unreadable.
function sessionUserId(value) {
  try {
    let text;
    if (value.startsWith("base64-")) {
      const b64 = value.slice(7).replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
      text = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } else {
      text = decodeURIComponent(value);
    }
    const id = JSON.parse(text)?.user?.id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

// The user ids of the Supabase sessions in `cookies` ([{ name, value }]).
function sessionUsers(cookies) {
  const byKey = new Map();
  for (const c of cookies || []) {
    const m = AUTH_COOKIE.exec(c.name);
    if (!m) continue;
    const entry = byKey.get(m[1]) || { whole: null, parts: [] };
    if (m[2] === undefined) entry.whole = c.value;
    else entry.parts[Number(m[2])] = c.value;
    byKey.set(m[1], entry);
  }
  const ids = [];
  for (const { whole, parts } of byKey.values()) {
    let value = whole;
    if (value === null) {
      value = "";
      for (let i = 0; parts[i] !== undefined; i++) value += parts[i];
    }
    const id = value ? sessionUserId(value) : null;
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Who is signed in now, read from the worker's cookie store. Null when this browser cannot tell (Safari has no
// cookieStore in workers), which callers treat as "not the owner".
async function signedInUsers(store) {
  if (!store || typeof store.getAll !== "function") return null;
  try {
    return sessionUsers(await store.getAll());
  } catch {
    return null;
  }
}

// The saved page, only when it was saved for someone signed in now. On a shared phone the next person, or an
// expired session, waits for the network (which sends them to log in) instead of seeing the last account's list.
function savedForUser(hit, users) {
  if (!hit || !users) return undefined;
  const owner = hit.headers.get(SAVED_FOR);
  return owner && users.includes(owner) ? hit : undefined;
}

// What a precache message needs done: the assets not yet saved, and whether the page itself is to be saved again
// (it is missing or unstamped, older than a day, or the message names an asset not saved yet, which means a new build).
async function precachePlan(match, page, assets, now) {
  const missing = [];
  for (const a of assets) if (!(await match(a))) missing.push(a);
  const hit = await match(page);
  const at = hit ? Number(hit.headers.get(SAVED_AT)) : NaN;
  const stale = !hit || !Number.isFinite(at) || now - at > PAGE_MAX_AGE_MS;
  return { page: stale || missing.length > 0, assets: missing };
}
// Every screen the worker keeps for no-signal use. Callers pass url.pathname, so a query never reaches here.
// Add a dinner (/week/add) is not here: without its day and slot it bounces to /week, so its copy would not be the
// Add screen. It joins when the meal editor works offline (stage 4a), saved with a real day and slot.
const ALL_PAGES = ["/week", "/list", "/cook", "/favorites"];
// The kept screens a no-signal visit opens. The others read their data live; they join once the phone keeps their data.
const SERVE_OFFLINE = ["/list", "/cook"];

// The pages the worker keeps for no-signal use: the path itself only, never a look-alike.
function savedPage(pathname) {
  return ALL_PAGES.includes(pathname) ? pathname : null;
}

// Where the list of files a kept page needs is stored in the cache.
function recordKey(page) {
  return "/__offline" + page + ".json";
}

const STATIC_PATH = /\/_next\/static\/[^"'\\\s)<>?#]+/g;

// Every /_next/static file a page needs: its scripts and styles, the chunks named in the inline flight data
// (where quotes are escaped), and the fonts and images its CSS points to. Sorted, each once, without query or hash.
function assetsIn(html, css) {
  const found = new Set();
  for (const text of [html, ...(css || [])]) for (const m of String(text).matchAll(STATIC_PATH)) found.add(m[0]);
  return [...found].sort();
}

// How whole the kept copy of `page` is now: the page, its record, and every file the record lists. Null with no record.
async function keptStatus(page, match) {
  try {
    const rec = await match(recordKey(page));
    if (!rec) return null;
    const { assets } = await rec.json();
    if (!Array.isArray(assets)) return null;
    let kept = 0;
    for (const path of [...assets, page]) if (await match(path).catch(() => undefined)) kept++;
    return { ok: kept === assets.length + 1, asked: assets.length + 1, kept };
  } catch {
    return null;
  }
}

const NOTHING = { ok: false, asked: 0, kept: 0 };

// Keeps one screen whole: every file it needs first, then the page (stamped with when and for whom), then a record of
// those files. `deps.fetch` is the network, `match`/`put` the cache.
// - A whole copy less than a day old is left alone (no new server render).
// - With no network, a whole kept copy still counts as kept.
// - A page that redirects or bounces (signed out, or a redirect inside the page) keeps nothing.
// - The page and its record are written only when every file is in, so an update on weak signal never replaces a
//   working copy with one that cannot come alive. ok only when the page and every file are in the cache.
async function precachePage(page, deps) {
  const before = await keptStatus(page, deps.match);
  if (before && before.ok) {
    const hit = await deps.match(page).catch(() => undefined);
    const at = hit ? Number(hit.headers.get(SAVED_AT)) : NaN;
    if (Number.isFinite(at) && deps.now - at <= PAGE_MAX_AGE_MS) return before;
  }
  let res;
  try {
    res = await deps.fetch(page);
  } catch {
    return before || NOTHING;
  }
  if (!res || !res.ok) return before || NOTHING;
  if (res.redirected) return NOTHING;
  const html = await res.clone().text();
  if (html.includes("NEXT_REDIRECT")) return NOTHING;
  const fetched = new Map();
  const get = async (path) => {
    const hit = await deps.match(path).catch(() => undefined);
    if (hit) return hit;
    const r = await deps.fetch(path);
    if (!r.ok) throw new Error("status " + r.status);
    fetched.set(path, r);
    return r;
  };
  const css = [];
  for (const path of assetsIn(html, []).filter((p) => p.endsWith(".css"))) {
    try {
      css.push(await (await get(path)).clone().text());
    } catch {}
  }
  const assets = assetsIn(html, css);
  await Promise.all(
    assets.map(async (path) => {
      try {
        if (!fetched.has(path) && (await deps.match(path).catch(() => undefined))) return;
        const r = fetched.get(path) || (await get(path));
        if (fetched.has(path)) await deps.put(path, r);
      } catch {}
    }),
  );
  let files = 0;
  for (const path of assets) if (await deps.match(path).catch(() => undefined)) files++;
  const asked = assets.length + 1;
  if (files < assets.length) return { ok: false, asked, kept: files };
  try {
    await deps.put(page, await stampSaved(res, deps.now, deps.owner));
    await deps.put(recordKey(page), new Response(JSON.stringify({ assets }), { headers: { "content-type": "application/json" } }));
  } catch {}
  return (await keptStatus(page, deps.match)) || { ok: false, asked, kept: files };
}

// Every file any kept screen needs, or null while one screen's record is missing or unreadable (a new build is not
// complete yet), which means: trim nothing.
async function recordedAssets(cache) {
  const keep = new Set();
  for (const page of ALL_PAGES) {
    try {
      const hit = await cache.match(recordKey(page));
      if (!hit) return null;
      const rec = await hit.json();
      if (!rec || !Array.isArray(rec.assets)) return null;
      for (const a of rec.assets) if (typeof a === "string") keep.add(a);
    } catch {
      return null;
    }
  }
  return keep;
}

// The /cook navigation: the same weak-signal race as the list, and when it rejects (no network, nothing kept) the
// fallback's answer. It never caches: the one kept /cook page is the one the precache message saved.
function cookNavigation(network, saved, ms, sleep, early, fallback) {
  return raceSaved(network, saved, ms, sleep, early).catch(() => fallback());
}
if (typeof self !== "undefined") Object.assign(self, { ALL_PAGES, SERVE_OFFLINE, savedPage, recordKey, assetsIn, precachePage, recordedAssets, cookNavigation, offlineStart, raceSaved, saveOnce, stampSaved, precachePlan, sessionUsers, signedInUsers, savedForUser });
if (typeof module !== "undefined") module.exports = { ALL_PAGES, SERVE_OFFLINE, savedPage, recordKey, assetsIn, precachePage, recordedAssets, cookNavigation, offlineStart, raceSaved, saveOnce, stampSaved, precachePlan, sessionUsers, signedInUsers, savedForUser };
