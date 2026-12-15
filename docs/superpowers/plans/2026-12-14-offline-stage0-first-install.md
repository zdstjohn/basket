# Offline stage 0: every screen saved on first open — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The first time Basket opens with a signal, on any screen, the phone keeps all five screens and every file they need, and "saved" is only shown when that is really true.

**Architecture:** The worker gets a new `precache-all` message. For each page it fetches the HTML, finds every `/_next/static/…` file in it (and fonts inside the CSS), saves the files, then the page, then a small record of what the page needs. The reply says `ok` only when the page and every recorded file are in the cache. The pure parts live in `public/sw-nav.js` and `public/sw-trim.js` (unit-tested through `module.exports`); `public/sw.js` only wires them.

**Tech Stack:** Next.js 16 App Router, React 19, plain-JS service worker (`importScripts`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-offline-week-design.md`, sections "The first-install fix" and "Stage 0: first install".

**Branch:** `offline-0`, cut from `family-g` after `main` (0.8.2) is merged into it (the controller does this merge before Task 1; `family-g` already changes `public/sw.js` for push). Ships as **0.10.0**, after 0.9.0.

## Global Constraints

- Pages kept: `/week`, `/list`, `/cook`, `/favorites`, `/week/add`. Match on pathname only; the query is ignored (`/week/add?day=…&slot=…` is `/week/add`).
- Cache name stays `basket-offline-v1`. Record key per page: `/__offline/<page>.json` (e.g. `/__offline/week/add.json`), body `{ "assets": string[] }`.
- Reply shape: `{ type: "precached", ok: boolean, pages: { [page]: { ok: boolean, asked: number, kept: number } } }`. `ok` is true only when every page is ok. Asset fetch errors are counted, never swallowed.
- The old `{ type: "precache", page, assets }` message keeps working for this release.
- **Ruling (stage 0 only):** offline navigations to `/week`, `/favorites` and `/week/add` keep today's behaviour (send to `/list` if saved). Those screens read their data live and would open on an error until stage 1 adds the phone copy. Their pages are saved now; serving them starts in stage 1 by adding them to `SERVE_OFFLINE`. Cost if wrong: one line to change.
- Never cache a redirected response (signed out). A copy is served early (weak signal) only to its owner.
- Old build files are deleted only after every page's record for the new build is complete.
- e2e runs only through `flock /tmp/basket-e2e.lock scripts/e2e-local.sh …`. Wait for `navigator.serviceWorker.ready` before any other navigation in offline tests.
- Never read or print any `.env*` file. Search only the named folders. No real household data in fixtures.

## Review Focus

1. A page fetched while signed out comes back as the login page (redirected): nothing is saved and `ok` is false, never "saved". → Task 2 test.
2. Two `precache-all` messages arrive together (two tabs, or a retry during a slow save): no duplicate fetches beyond one per file, and the second reply is still correct. → Task 3 test (single-flight per worker).
3. A new deploy: the phone holds two builds' files; trimming must not delete a file the newest complete record lists, and must not delete the old build's files before the new records are complete. → Task 2 test.
4. iPhone (no `cookieStore`): the copy is stamped with the `user` from the message, and the weak-signal race serves it to that user only. → Task 3 test.
5. The cache is full or `cache.put` throws for one file: that page is `ok: false` with `kept < asked`, the others are unaffected. → Task 2 test.

---

### Task 1: Pure helpers in `sw-nav.js`

**Files:**
- Modify: `public/sw-nav.js`
- Test: `tests/unit/sw-nav.test.ts`, new fixture `tests/unit/fixtures/week-page.html`

**Interfaces:**
- Produces (exported on `self` and `module.exports`):
  - `ALL_PAGES: string[]` = `["/week", "/list", "/cook", "/favorites", "/week/add"]`
  - `SERVE_OFFLINE: string[]` = `["/list", "/cook"]`
  - `savedPage(pathname: string): string | null` — returns the page for any of `ALL_PAGES` (pathname only), else null.
  - `assetsIn(html: string, css: string[]): string[]` — unique `/_next/static/…` paths from script `src`, link `href`, the inline flight data (paths may appear with `\"` escapes), and `url(/_next/static/media/…)` in each CSS text. Sorted, de-duplicated, no query or hash.
  - `recordKey(page: string): string` — `"/__offline" + page + ".json"`.

- [ ] **Step 1: Make the fixture.** Build locally (README build workaround), sign in as the e2e fixture household, save the HTML of `/week`. Keep only what `assetsIn` reads; replace any name, email or id with placeholders. Commit nothing else from the build.
- [ ] **Step 2: Write failing tests**

```ts
it("savedPage keeps all five pages and ignores the query", () => {
  for (const p of ["/week", "/list", "/cook", "/favorites", "/week/add"]) expect(nav.savedPage(p)).toBe(p);
  expect(nav.savedPage("/week/add?day=mon&slot=dinner")).toBe(null); // callers pass url.pathname
  expect(nav.savedPage("/weekly")).toBe(null);
  expect(nav.savedPage("/household")).toBe(null);
});
it("assetsIn finds scripts, styles, flight-data chunks and CSS fonts", () => {
  const html = readFileSync(fixture, "utf8");
  const found = nav.assetsIn(html, ['@font-face{src:url(/_next/static/media/a1.woff2) format("woff2")}']);
  expect(found).toContain("/_next/static/media/a1.woff2");
  expect(found.every((p: string) => p.startsWith("/_next/static/") && !/[?#"\\]/.test(p))).toBe(true);
  expect(new Set(found).size).toBe(found.length);
  // every <script src> in the fixture is found
  for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) expect(found).toContain(m[1]);
});
it("assetsIn reads escaped paths inside inline flight data", () => {
  expect(nav.assetsIn('self.__next_f.push([1,"[\\"/_next/static/chunks/x9.js\\"]"])', [])).toEqual(["/_next/static/chunks/x9.js"]);
});
it("recordKey nests sub-pages", () => expect(nav.recordKey("/week/add")).toBe("/__offline/week/add.json"));
```

- [ ] **Step 3: Run** `npx vitest run tests/unit/sw-nav.test.ts` — expect FAIL (not defined / old `savedPage`).
- [ ] **Step 4: Implement** the four exports above. Fix existing `savedPage` callers to pass `url.pathname`.
- [ ] **Step 5: Run** the same command — PASS; also `tests/unit/sw-cook-branch.test.ts` stays green.
- [ ] **Step 6: Commit** `feat(sw): know all five pages and find their files from the HTML`.

### Task 2: Saving one page completely, and trimming that respects records

**Files:**
- Modify: `public/sw-nav.js`, `public/sw-trim.js`
- Test: `tests/unit/sw-nav.test.ts`, `tests/unit/sw-trim.test.ts`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces:
  - `precachePage(page: string, deps: { fetch(path): Promise<Response>, match(path): Promise<Response|undefined>, put(path, res): Promise<void>, owner?: string, now: number }): Promise<{ ok: boolean, asked: number, kept: number }>` in `sw-nav.js`. Order: fetch page (`credentials: "same-origin"` is the caller's fetch); if not ok or `redirected` → `{ ok: false, asked: 0, kept: 0 }`, nothing written. Read text; fetch each CSS asset's text for `assetsIn`; save every asset not already matched; then put the page stamped with `stampSaved(…, now, owner)`; then put the record. `asked` = asset count + 1 (the page); `kept` = how many of those are in the cache afterwards; `ok` = `kept === asked`.
  - `trimStatic(cache, max, keep?: Set<string>)` in `sw-trim.js`: never deletes a path in `keep`; otherwise oldest-first as today.
  - `recordedAssets(cache): Promise<Set<string> | null>` in `sw-trim.js`: union of every `/__offline/*.json` record's assets, or **null** if any of the `ALL_PAGES` records is missing or unreadable (meaning "new build not complete: trim nothing").

- [ ] **Step 1: Failing tests** (fake cache = `Map`):
  - all fetches ok → `{ ok: true, asked: n+1, kept: n+1 }`, record holds exactly `assetsIn(...)`, page stored last (check put order).
  - one asset fetch rejects → `ok: false`, `kept === asked - 1`, page and record still written.
  - `put` throws for one asset → same as above, no throw out of `precachePage`.
  - page response `redirected: true` → `{ ok: false, asked: 0, kept: 0 }` and zero puts.
  - asset already in the cache → not fetched again.
  - `trimStatic(cache, 2, new Set(["/_next/static/a.js"]))` with a.js oldest of four → a.js survives, the two next-oldest go.
  - `recordedAssets` returns null when `/__offline/cook.json` is missing; a set when all five exist.
- [ ] **Step 2: Run** `npx vitest run tests/unit/sw-nav.test.ts tests/unit/sw-trim.test.ts` — FAIL.
- [ ] **Step 3: Implement** the three functions.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(sw): save a page only as complete, and never trim a file a page needs`.

### Task 3: Wire `precache-all` and the fetch handler in `sw.js`

**Files:**
- Modify: `public/sw.js`
- Test: `tests/unit/sw-cook-branch.test.ts` (extend its `boot` fake), new `tests/unit/sw-precache-all.test.ts`

**Interfaces:**
- Consumes: `precachePage`, `recordedAssets`, `trimStatic(cache, max, keep)`, `savedPage`, `SERVE_OFFLINE`, `ALL_PAGES`.
- Produces: worker message `{ type: "precache-all", pages: string[], user?: string }` → reply as in Global Constraints, posted to `event.source`.

- [ ] **Step 1: Failing tests:**
  - `precache-all` with all fetches ok → reply `ok: true` with five page entries.
  - one asset fails on `/cook` → reply `ok: false`, `pages["/cook"].ok === false`, the other four ok.
  - two messages at once → each file fetched once (single-flight: a second message while one runs waits for it, then re-checks with `match`), both get a reply.
  - `cookieStore` missing, message `user: "u1"` → the stored `/list` copy has `x-basket-saved-for: u1`; a later weak-signal `/list` navigation serves it early when the worker's last posted user is `u1`, and not when it is `u2`.
  - offline navigation to `/week` with `/week` and `/list` saved → redirect to `/list` (stage 0 ruling); to `/cook` → the saved `/cook`.
  - the old `precache` message still replies `{ type: "precached", page, ok }`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/sw-precache-all.test.ts tests/unit/sw-cook-branch.test.ts` — FAIL.
- [ ] **Step 3: Implement** in `sw.js`: the message handler (validate `pages` against `ALL_PAGES`, remember `user` in a worker variable `lastUser`, run `precachePage` for each, then `recordedAssets` → `trimStatic(cache, MAX_STATIC, keep)` only when not null); `ownerNow()` falls back to `lastUser` when `cookieStore` is missing; the early-serve check accepts an owner equal to `lastUser` when `signedInUsers` is null. Fetch handler: one general branch for `req.mode === "navigate"` whose `savedPage(url.pathname)` is in `SERVE_OFFLINE` (same race as the list today; the network answer is cached only for `/list`, never for `/cook`), replacing the `/cook` special case; other navigations keep `offlineStart` to `/list`. The static-file branch calls `trimStatic` with the recorded set (or skips trimming when it is null).
- [ ] **Step 4: Run** — PASS, plus `npx vitest run tests/unit/sw-*.test.ts`.
- [ ] **Step 5: Commit** `feat(sw): precache-all saves every screen and says ok only when complete`.

### Task 4: The page side: ask, retry, show the saved mark

**Files:**
- Modify: `components/RegisterServiceWorker.tsx`, `components/useOfflineShell.ts`, `components/ListScreen.tsx`, `components/cook/CookScreen.tsx`, the Household screen (where `SignOutButton` is rendered)
- Create: `components/household/OfflineSavedLine.tsx`
- Test: `tests/unit/offline-shell-message.test.ts`, new `tests/unit/offline-saved-line.test.tsx`

**Interfaces:**
- Consumes: Task 3 message and reply.
- Produces:
  - `readPrecached(data: unknown): { ok: boolean; kept: number; asked: number } | null` in `useOfflineShell.ts` (sums over pages; null for anything else, including the old shape).
  - `useOfflineSaved(): { saved: boolean; kept: number; asked: number }` in `useOfflineShell.ts`, used by List, Cook and the line. `useOfflineShell(enabled, page)` keeps its signature and returns `saved`.
  - `RegisterServiceWorker` posts `{ type: "precache-all", pages: ALL_PAGES, user }` after `navigator.serviceWorker.ready`, where `user` is the id from `supabase.auth.getSession()` (local read; omit when none). On `ok: false` it asks again via `retryWithBackoff` (`lib/list/single-flight.ts`), and again on `online` and on `visibilitychange` to visible.

- [ ] **Step 1: Failing tests:** `readPrecached` sums `{ "/week": {ok:true,asked:10,kept:10}, "/cook": {ok:false,asked:8,kept:7} }` to `{ ok:false, kept:17, asked:18 }`; returns null for the old `{type:"precached",page,ok}`; `OfflineSavedLine` renders "Saved for offline · all screens" when saved and "Saving for offline… 17 of 18" otherwise, and nothing in dev builds / without a worker.
- [ ] **Step 2: Run** `npx vitest run tests/unit/offline-shell-message.test.ts tests/unit/offline-saved-line.test.tsx` — FAIL.
- [ ] **Step 3: Implement.** List and Cook set `data-offline-ready="on"` from the all-pages `saved`. Copy is exact: `Saved for offline · all screens` / `Saving for offline… {kept} of {asked}`. Use `--bk-*` tokens; the design guard must pass.
- [ ] **Step 4: Run** the tests, `npm run lint`, `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(offline): ask the worker to save every screen and show when it has`.

### Task 5: Tab taps with no signal are full page loads

**Files:**
- Modify: `components/BottomNav.tsx`, `components/cook/goWeek.ts`
- Test: new `tests/unit/bottom-nav-offline.test.tsx`

**Interfaces:**
- Produces: `navOffline(href: string): boolean` in `BottomNav.tsx` (exported for the test) — when `navigator.onLine === false`, calls `location.assign(href)` and returns true; the `Link`'s `onClick` calls it and `preventDefault`s on true.

- [ ] **Step 1: Failing test:** with `onLine` false, clicking the List tab calls `location.assign("/list")` and does not soft-navigate; with `onLine` true it does not call `assign`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/bottom-nav-offline.test.tsx` — FAIL.
- [ ] **Step 3: Implement.** `goWeek` is unchanged in stage 0 (the `/week` page is not served offline yet; its `/list` fallback stays). Add a one-line comment there pointing to stage 1.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `fix(nav): with no signal a tab tap loads the saved page`.

### Task 6: End to end, version, changelog

**Files:**
- Create: `e2e/offline-install.spec.ts`
- Modify: `package.json` (version `0.10.0`), the in-app changelog/version file if the project has one (follow 0.9.0's commit)

- [ ] **Step 1: Write the e2e** (iPhone and Pixel projects, using `waitForWorkerReady` from `e2e/helpers/worker.ts`):
  - fresh household; open `/week` once; wait for worker ready **before any other navigation**; open Household and wait for "Saved for offline · all screens"; go offline; `page.goto("/list")` and `page.goto("/cook")` (never visited online) each hydrate (a button responds); `page.goto("/week")` lands on `/list`.
  - with `page.route` aborting one `/_next/static/` CSS file during the first save: the line shows "Saving for offline…" and never "Saved…"; remove the route: within the retry it shows "Saved for offline · all screens".
  - signed out then offline: `/list` does not show the old household (redirect or error, no list rows).
- [ ] **Step 2: Run** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/offline-install.spec.ts e2e/list.spec.ts e2e/cook.spec.ts e2e/pwa.spec.ts` — all pass.
- [ ] **Step 3: Full checks:** `npm run lint`, `npm run typecheck`, `npx vitest run`, build — all green.
- [ ] **Step 4: Commit** `test(offline): first install saves every screen; 0.10.0`.
- [ ] **Step 5: CI:** push the branch; count first-attempt failures (retries included) over 5 full CI runs (as the spec asks) against the known-flake list. Any new flake in an offline or worker test blocks the release.
