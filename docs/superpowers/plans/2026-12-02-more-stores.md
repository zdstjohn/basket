# More Stores (QFC and Safeway) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The family can choose a QFC store and get its prices and sales just as they do for Fred Meyer, with every label naming the chosen store. They can also send the week's Safeway items to an Instacart shopping-list page with one tap.

**Architecture:** The QFC part needs no migration. The chain is read from the saved `kroger_location_name` by a pure `krogerStore()`. Everything the family sees about the Kroger store, and whether a cart send is offered, comes from it. QFC prices go through the existing Products/match path, and QFC weekly sales go through 0023 unchanged. Safeway is a fourth `Store` value, `'safeway'`. It shows only while a server-only Instacart check is true, and that boolean is the only thing passed to the browser. A form post goes to `/api/instacart/list`, which makes a fresh Instacart `products_link` with the server-held key and answers 303 to it.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4 (`--bk-*` tokens, components/ui), Supabase (RLS), Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-02-more-stores-design.md

## Global Constraints

- Never order or spend money. Instacart: Basket only makes a link, and the family picks the store, reviews and pays in Instacart. Kroger: the cart send stays behind the review screen and the family's tap, and only for chains in `KROGER_CART_CHAINS` (default `FRED`).
- Official APIs only. No retailer passwords and no scraping. No secrets in client bundles. Kroger tokens are never readable in the browser and never logged.
- `INSTACART_API_KEY` and `INSTACART_ENV` are read only in `lib/instacart/config.ts` (`import 'server-only'`). Logs carry status codes only. Never log the key, the Authorization header, the request body or the link.
- With no Instacart key, the app is exactly today's plus the QFC naming. No Safeway word appears anywhere, and nothing errors.
- Never open, cat, grep or source any `.env*` file. Search only lib, app, components, tests, e2e, supabase and docs.
- No migration in this phase (0001–0023 are frozen). No service-role key.
- Hosts: dev `https://connect.dev.instacart.tools`, prod `https://connect.instacart.com`, path `/idp/v1/products/products_link`, `link_type: "shopping_list"`, `expires_in: 7`.
- Fixed copy (curly apostrophes, as the app already uses):
  - Safeway button: "Shop at Safeway on Instacart".
  - Under the button: "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order."
  - After the tap: "Instacart opened with {n} {item|items}. Pick Safeway there, check the cart, and pay in Instacart. Basket doesn’t see your order."
  - Total note: "Safeway items aren’t in this total."
  - Safeway tab detail: "Instacart · {count}".
  - Store without a cart send: "Basket can’t send to a {name} cart yet. Shop this list in the {name} app or at the store."
- Design guard: no hex, no rem, no env(); bracket tokens with no spaces; accent only where allowed; 44 px targets; Butter and Cast Iron; reduced motion. `allergy-wording.test.ts` and `design-guard.test.ts` stay green. Never write the bare word "safe" in strict files.
- Version 0.7.0.

## Review Focus

1. **Instacart turned off after the family moved foods to Safeway.** The key is removed, or `INSTACART_ENV` is wrong. Those rows appear under their category's store, or else the Kroger store, with nothing lost, and no "Safeway" text shows. *(Task 5 test.)*
2. **A household with QFC reaches the cart another way.** Examples: an old page posts to `/api/kroger/cart`, or someone opens `/list/review` directly. The route refuses with 409 `store_cannot_send` before any Kroger call, and the page goes back to the list. Nothing claims items went to QFC. *(Task 3 tests.)*
3. **Instacart says no.** Examples: 401 from a dev key on prod, 429, a 5xx, or a 10 s timeout. The new tab lands on `/list?store=safeway&ic=…` with a plain sentence, and the key and the link never reach a log line. *(Task 4 and Task 5 tests.)*
4. **Odd amounts on Safeway rows.** "To taste", 0.33 cup, "1 + 7.1 oz", 7 eggs or a 150-row list. Each line has a valid unit from Instacart's list, a quantity above 0 rounded up to 2 decimals, and at most 100 lines go. *(Task 4 tests.)*
5. **A store saved before this release from a chain that isn't Fred Meyer.** For example, "QFC - Tacoma Proctor" was picked when the app called it Fred Meyer. It now reads "QFC" everywhere and offers no cart send. *(Task 1 and Task 3 tests.)*

## Review tiers

Every task names its tier. `full` means the task gets its own review. `batched` means it is reviewed together with the task named beside it.

---

### Task 1: Store naming from the chain — review tier: **full**

**Files:**
- Create: `lib/kroger/banner.ts` (no `server-only`, so client components can import it)
- Modify: `lib/kroger/locations.ts` (normalize names; sort order)
- Test: `tests/unit/kroger-banner.test.ts`, `tests/unit/kroger-locations.test.ts` (create if missing)

**Interfaces:**
- Produces:
  - `type KrogerChain = 'FRED' | 'QFC' | 'OTHER'`
  - `interface KrogerStore { chain: KrogerChain; name: string; place: string | null; canSendCart: boolean; cartUrl: string | null }`
  - `krogerStore(locationName: string | null | undefined, cartChains?: readonly KrogerChain[]): KrogerStore` (default `cartChains` `['FRED']`)
  - `chainDisplayName(chain: string): string | null` (`FRED` → `Fred Meyer`, `QFC` → `QFC`, `KROGER` → `Kroger`, `RALPHS` → `Ralphs`, `KINGSOOPERS` → `King Soopers`, `SMITHS` → `Smith’s`, `FRYS` → `Fry’s`, otherwise null)
  - `findLocations(zip)` returns `name` always starting with the display name when one is known, sorted `FRED`, then `QFC`, then the rest in Kroger's order.

- [ ] **Step 1: Write the failing tests**

```ts
expect(krogerStore('Fred Meyer - Tacoma-Sprague')).toEqual({ chain: 'FRED', name: 'Fred Meyer', place: 'Tacoma-Sprague', canSendCart: true, cartUrl: 'https://www.fredmeyer.com/cart' });
expect(krogerStore('QFC - Tacoma Proctor')).toEqual({ chain: 'QFC', name: 'QFC', place: 'Tacoma Proctor', canSendCart: false, cartUrl: null });
expect(krogerStore('QFC - Tacoma Proctor', ['FRED', 'QFC']).canSendCart).toBe(true);
expect(krogerStore('QFC - Tacoma Proctor', ['FRED', 'QFC']).cartUrl).toBe('https://www.qfc.com/cart');
expect(krogerStore('Ralphs - Pasadena')).toMatchObject({ chain: 'OTHER', name: 'Ralphs', canSendCart: false, cartUrl: null });
expect(krogerStore(null)).toMatchObject({ chain: 'FRED', name: 'Fred Meyer', place: null });
expect(krogerStore('fred meyer-Stevens').chain).toBe('FRED'); // case and spacing around "-" vary
expect(krogerStore('Odd Store Name')).toMatchObject({ chain: 'OTHER', name: 'Odd Store Name', canSendCart: false });
// locations (KROGER_FAKE fixture 98402): order and names
expect((await findLocations('98402')).map((s) => [s.chain, s.name])).toEqual([
  ['FRED', 'Fred Meyer - Tacoma-Stevens'], ['FRED', 'Fred Meyer - Tacoma-Sprague'], ['QFC', 'QFC - Tacoma Proctor'],
]);
// a QFC answer whose name lacks the prefix gets it
```

- [ ] **Step 2: Run `npx vitest run tests/unit/kroger-banner.test.ts tests/unit/kroger-locations.test.ts`.** Expected: FAIL, because the module is not found.
- [ ] **Step 3: Implement `lib/kroger/banner.ts` and update `findLocations`.** A name is split at the first `-` with optional spaces. The head matches `Fred Meyer` or `QFC` case-insensitively; anything else is OTHER, named by the head. A name with no `-` is OTHER, named by the whole name. In `findLocations`, prefix `"<display> - "` when `chainDisplayName(chain)` is known and the name does not already start with it.
- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(stores): name the Kroger store from its chain`.

---

### Task 2: Name the store everywhere (copy pass) — review tier: **batched** (with Task 6)

**Files (every user-facing "Fred Meyer" about the family's store):**
- `lib/list/prices.ts`: `STORE_NAMES.fred_meyer` stays as the fallback. Add `storeLabel(store: Store, kroger: KrogerStore): string`.
- `components/StoreTabs.tsx`: tab label via `storeLabel`; new prop `kroger: KrogerStore`.
- `components/ListScreen.tsx`: line 240 "{name} prices may be out of date."; line 247 "Choose your store in Household …" (keep the link); line 306 via `storeLabel`; line 337 "Review and send to {name}".
- `components/ListRow.tsx`: line 96 "{name} price"; line 133 "No {name} match yet"; line 135 "Looking up {name}…"; `STORE_NAMES` uses become `storeLabel`. New prop `storeName: string`.
- `components/ListSheet.tsx`: line 92 and line 130 "Move to {storeLabel(s)}".
- `components/SwapSheet.tsx`: line 99 "Nothing matched at your {name}. Try other words."
- `components/StorePicker.tsx`: line 76 "Store prices aren’t set up yet."; each row shows `s.name` (now prefixed).
- `app/(app)/household/HouseholdScreen.tsx`: the `STORES` row for the Kroger store has the title "Your {name}" once chosen, else "Fred Meyer or QFC". Its detail is the place, or "Pick your store for real shelf prices". `chooseFredMeyer` is renamed `chooseKrogerStore`. The account row title is "{name} account", and its detail is "You’ll sign in on {name}’s own page. Basket never sees your password."
- `lib/list/fm-notices.ts`: these become `fmNotices(name)`, returning "{name} is connected." and "{name} wasn’t connected." (keep the third entry's wording with the name).
- `lib/sales/words.ts`: `STORE` const becomes a `storeName` parameter on the functions that use it. `noStoreTitle` becomes "Pick your store first." The line-107 strip uses `krogerStore(locationName).place`.
- `lib/domain/plan-words.ts` (strict allergy file): lines 183 and 185 take `storeName`, giving "{name} prices today, whole packages." and "Getting {name} prices…".
- `lib/ai/estimate.ts`: `STORE_NAMES.fred_meyer` in the model prompt uses `ctx.storeName ?? 'Fred Meyer'`. The estimates route passes `krogerStore(household.kroger_location_name).name`.
- Tests: existing unit tests whose expected strings change (`sales-words.test.ts`, `plan-words.test.ts`, `words.test.ts` and others as found), plus `tests/unit/store-label.test.ts`.

The review screen's copy is in Task 3. Comments and internal keys (`fred_meyer`, `FRED_MEYER_CART_URL`, file names) stay as they are.

**Interfaces:**
- Consumes: `krogerStore`, `KrogerStore` (Task 1).
- Produces: `storeLabel(store: Store, kroger: KrogerStore): string`, which returns `kroger.name` for `fred_meyer`, and `STORE_NAMES[store]` otherwise. `fmNotices(name: string): Record<'connected'|'denied'|'failed', string>`.

- [ ] **Step 1: Write the failing tests.**
  - `storeLabel('fred_meyer', krogerStore('QFC - X')) === 'QFC'`.
  - `storeLabel('amazon', …) === 'Amazon'`.
  - A sales-words test: `saleHeader('QFC', 'QFC - Tacoma Proctor', …)` contains "QFC · Tacoma Proctor" (use the real function name in `lib/sales/words.ts`).
  - A plan-words test with `storeName: 'QFC'` reads "QFC prices today, whole packages.".
  - Update the existing expectations for "Pick your store first."
- [ ] **Step 2: Run `npx vitest run`.** Expected: the new tests FAIL.
- [ ] **Step 3: Make the copy changes listed above.** Thread `kroger = krogerStore(household.kroger_location_name)`, using the live household the screen already holds.
- [ ] **Step 4: Run `npx vitest run`, `npm run lint` and `npm run typecheck`.** Expected: PASS. `grep -rn "Fred Meyer" app components lib` then shows only comments, `STORE_NAMES`/`krogerStore` fallbacks, `chainDisplayName`, the household row's "Fred Meyer or QFC", and Task 3's files.
- [ ] **Step 5: Commit** `feat(stores): every label names the chosen store`.

---

### Task 3: Cart send only where it is known to land — review tier: **full**

**Files:**
- Modify: `app/api/kroger/cart/route.ts` (refuse first)
- Modify: `app/api/kroger/connect/route.ts` (refuse to start connecting when the store can't send and nobody is connected)
- Modify: `app/(app)/list/review/page.tsx` (redirect to `/list` when `!canSendCart`)
- Modify: `components/ListScreen.tsx` (hide the send button, show the line)
- Modify: `app/(app)/household/HouseholdScreen.tsx` (account row only when `canSendCart || connected`)
- Modify: `components/ReviewScreen.tsx`, `lib/list/review.ts` (copy takes `name` and uses `cartUrl`)
- Create: `lib/kroger/cart-chains.ts` (`server-only`)
- Test: `tests/unit/kroger-cart-route.test.ts` (extend), `tests/unit/kroger-cart-chains.test.ts`, `tests/unit/review-words.test.ts` (or the existing review test)

**Interfaces:**
- Consumes: `krogerStore(name, cartChains)`.
- Produces: `cartChains(): KrogerChain[]` reads `KROGER_CART_CHAINS` (comma list, trimmed, upper-cased, only `FRED`/`QFC` kept; unset or empty → `['FRED']`). The server pages pass `canSendCart` and `cartUrl` to client components as props. The cart route's new error code is `'store_cannot_send'` (409), and `lib/list/cart-client.ts` treats it as "nothing was sent".

- [ ] **Step 1: Write the failing tests.**
  - `cartChains()` gives `['FRED']` when unset, `['FRED','QFC']` for `"fred, qfc"`, and `['FRED']` for `"ralphs"`.
  - In the cart route, a household with `kroger_location_name: 'QFC - Tacoma Proctor'` → 409 `{ error: 'store_cannot_send' }`. `fetch` is not called, and no `kroger_cart_sends` (or equivalent) row is written. A Fred Meyer household is unchanged and its existing tests stay green.
  - The connect route, for a QFC household with no Kroger account connected, answers 303 to `/household` and makes no Kroger authorize redirect.
  - In the review copy, with name "Fred Meyer" every existing string is unchanged.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement the changes.**
  - The route's check comes right after `no_store` and before any token read.
  - On the list, the line from the Global Constraints sits where the send button was. It is `text-small text-ink-soft`, with no accent.
  - Review copy: every "Fred Meyer" in `ReviewScreen.tsx` (lines 269, 280, 289, 302, 304, 364, 369, 392, 427, 470, 472, 477, 491, 494–498, 514, 541) and in `lib/list/review.ts` (lines 9, 131, 132) becomes `{name}`. "Open my {name} cart" uses `cartUrl`.
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(stores): no cart send for a store we can't confirm`.

---

### Task 4: Instacart link maker (server) — review tier: **full**

**Files:**
- Create: `lib/instacart/config.ts` (`server-only`)
- Create: `lib/instacart/line-items.ts` (pure)
- Create: `lib/instacart/link.ts` (`server-only`)
- Test: `tests/unit/instacart-config.test.ts`, `tests/unit/instacart-line-items.test.ts`, `tests/unit/instacart-link.test.ts` (mock `fetch`; no network)

**Interfaces:**
- Produces:
  - `isInstacartConfigured(): boolean` and `instacartHost(): string`. With the fake on, the host is unused.
  - `interface SendItem { canonical: string; text: string; qty: Quantity }` (`text` is the row's own amount words, e.g. "2 lb").
  - `interface InstacartLineItem { name: string; display_text: string; line_item_measurements: { quantity: number; unit: string }[] }`
  - `toLineItems(items: SendItem[]): InstacartLineItem[]`
  - `class InstacartError extends Error { constructor(readonly reason: 'not_authorized' | 'refused' | 'busy' | 'unavailable') }`
  - `createShoppingListLink(items: SendItem[], opts: { title: string; linkbackUrl: string }): Promise<string>` returns the `products_link_url`, or throws `InstacartError`.

- [ ] **Step 1: Write the failing tests**

```ts
// config (stub env per test)
// INSTACART_FAKE=1, no VERCEL → true; VERCEL=1 with INSTACART_FAKE=1 and no key → false
// key + INSTACART_ENV=development, VERCEL_ENV unset → true, host https://connect.dev.instacart.tools
// key + INSTACART_ENV=production → true, host https://connect.instacart.com
// key + VERCEL_ENV=production + INSTACART_ENV=development → false;  key without INSTACART_ENV → false;  no key → false
// line items
expect(toLineItems([{ canonical: 'chicken thighs', text: '2 lb', qty: { amount: 907.2, kind: 'mass', base: 'g' } }])).toEqual([
  { name: 'chicken thighs', display_text: '2 lb chicken thighs',
    line_item_measurements: [{ quantity: 2, unit: 'pound' }, { quantity: 908, unit: 'gram' }] }]);
// 100 g → ounce 3.53 then gram 100;  78 ml → cup 0.33 then milliliter 78;  20 ml → tablespoon 1.36;  3800 ml → gallon 1.01
// 7 each eggs → [{7,'each'}];  countUnit 'bunch' 1.5 → [{2,'bunch'}];  countUnit 'clove' 3 → [{3,'each'}]
// vague (isVague) "to taste" → [{1,'each'}] and display_text is just the food
// 150 items → 100 lines; every quantity > 0; every unit in the documented list
// link (fetch mocked)
// POST https://connect.dev.instacart.tools/idp/v1/products/products_link with headers Authorization 'Bearer <key>',
//   Accept and Content-Type 'application/json'; body { title, link_type: 'shopping_list', expires_in: 7, line_items,
//   landing_page_configuration: { partner_linkback_url } } → returns products_link_url
// 401/403 → reason not_authorized; 400 → refused; 429 → busy; 500 → unavailable; abort after 10 s → unavailable
// 200 without a string products_link_url, or one not starting with https:// → unavailable
// INSTACART_FAKE=1 → 'https://customers.dev.instacart.tools/store/shopping_lists/fake?items=3' and fetch not called
// console.error spy: no call argument contains the key, 'Bearer', or the returned link
```

- [ ] **Step 2: Run `npx vitest run tests/unit/instacart-*.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement the three files.**
  - Unit rules come from the spec's Decision 7. Quantities round **up** to 2 decimals, grams and milliliters to whole numbers.
  - Use `fetch` with `cache: 'no-store'` and `AbortSignal.timeout(10_000)`.
  - The only log is `console.error('instacart link failed', status)`.
- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(safeway): make an Instacart shopping-list link on the server`.

---

### Task 5: Safeway as a store, shown only when Instacart is set up — review tier: **full**

**Files:**
- Modify: `lib/domain/list.ts` (`Store` adds `'safeway'`; the internal `STORES` list and `byStore` include it)
- Modify: `lib/list/prices.ts` (`STORES`, `STORE_NAMES.safeway = 'Safeway'`, `isStore`, `storeFor`)
- Create: `components/StoreSetup.tsx` (client context)
- Modify: `app/(app)/layout.tsx` (wrap children)
- Modify: `components/StoreTabs.tsx`, `components/household/StoresSection.tsx`, `components/ListSheet.tsx` (use `shownStores`)
- Modify: `lib/useWeekList.ts` (no estimate request for `safeway`, and pass `safeway` into `storeFor`)
- Modify: `components/ListScreen.tsx` (Safeway rows have no price field and no total; total note)
- Modify: `lib/ai/schemas.ts` (enum unchanged: estimates refuse `safeway`)
- Modify: `app/(app)/household/HouseholdScreen.tsx` (a "Safeway" row reading "Through Instacart. Prices and checkout are in Instacart." when on)
- Test: `tests/unit/stores-shown.test.ts`, `tests/unit/list-safeway.test.ts`

**Interfaces:**
- Consumes: `isInstacartConfigured()` (Task 4), in the layout only.
- Produces:
  - `shownStores(safeway: boolean): Store[]` → `['fred_meyer','amazon','costco']` plus `'safeway'` when on.
  - `storeFor(canonical, role, itemStores, categoryStore, opts?: { safeway?: boolean }): Store`. A saved `safeway` counts only when `opts.safeway`; otherwise the next rule applies.
  - `<StoreSetupProvider safeway={boolean}>` and `useStoreSetup(): { safeway: boolean }`.
  - `ListItem.estimateCents` is always `null` for `safeway`.

- [ ] **Step 1: Write the failing tests.**
  - `storeFor` with the item store `safeway` and `{safeway:false}` → the category store, else `fred_meyer`. With `{safeway:true}` → `safeway`.
  - A category stored as `safeway` with the switch off → `fred_meyer`.
  - `shownStores(false)` has no `safeway`.
  - Building a list (the pure builder in `lib/domain/list.ts`) with a Safeway item → `estimateCents === null`, and `byStore.safeway.count === 1`, `cents === 0`.
  - The missing-estimates collector skips `safeway` (export it if it is inline).
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The provider value is a plain boolean from the server layout.
  - With the switch off, every list, picker and sheet uses `shownStores(false)`.
  - The Safeway tab detail is "Instacart · {count}".
  - Under the week total, show "Safeway items aren’t in this total." only when `byStore.safeway.count > 0`.
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(safeway): Safeway as a store when Instacart is set up`.

---

### Task 6: The Safeway tab — send to Instacart — review tier: **batched** (with Task 2)

**Files:**
- Create: `app/api/instacart/list/route.ts`
- Create: `components/InstacartSend.tsx`
- Modify: `components/ListScreen.tsx` (render on the Safeway tab; read `?store=` and `?ic=`)
- Test: `tests/unit/instacart-route.test.ts`, `tests/unit/instacart-send.test.tsx`

**Interfaces:**
- Consumes: `requireHousehold()` (`lib/api/household-context.ts`), `isInstacartConfigured`, `createShoppingListLink`, `InstacartError`, `SendItem`, `formatQuantity` (`lib/domain/units.ts`), `useStoreSetup`.
- Produces:
  - `POST /api/instacart/list`, form field `items` (a JSON `SendItem[]`).
  - Answers:
    - 303 to the Instacart link on success.
    - 303 to `/list?store=safeway&ic=<reason>` on `InstacartError`, with `reason` one of `not_authorized|refused|busy|unavailable`. It also uses `ic=empty` for 0 valid items and `ic=slow` when throttled.
    - 404 when not configured.
    - 403 when `Origin` is not the request's origin.
    - 401 or redirect as `requireHousehold` does.
  - `<InstacartSend items={ListItem[]} />`.
  - `ic` messages:
    - not_authorized/unavailable: "Instacart didn’t answer. Nothing was sent. Try again in a minute."
    - refused: "Instacart couldn’t read this list. Nothing was sent."
    - busy/slow: "Instacart is busy. Try again in a minute."
    - empty: "Nothing to send to Instacart."

- [ ] **Step 1: Write the failing tests.**
  - The route, with the fake on: `items` with 3 valid rows → 303, and `Location` is `https://customers.dev.instacart.tools/store/shopping_lists/fake?items=3`.
  - `partner_linkback_url` passed to `createShoppingListLink` is `http://localhost/list?store=safeway` (spy).
  - Title is `"Basket shopping list"`.
  - Malformed JSON, more than 100 rows (trimmed to 100), and names longer than 100 characters are dropped. If 0 rows remain → 303 to `ic=empty`.
  - A second post within 5 s for the same household → 303 to `ic=slow`.
  - With the switch off → 404.
  - A foreign `Origin` → 403.
  - `createShoppingListLink` throwing `busy` → 303 to `/list?store=safeway&ic=busy`.
  - Component (testing-library): it renders a `form` with `method="post"`, `action="/api/instacart/list"` and `target="_blank"`, and a hidden `items` input whose JSON has only rows not ticked, not have-it and not always-have. The button reads "Shop at Safeway on Instacart", with the "You’ll pick Safeway…" line under it. After submit, it shows "Instacart opened with 3 items. …". With 0 rows the button is disabled.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The throttle is an in-memory `Map<householdId, lastMs>` (best effort per instance).
  - `text` for each row is `formatQuantity` over its parts joined with " + ", the same as the row shows.
  - The button is the standard primary `Button` styling, at least 44 px tall, with no extra accent.
  - The banner uses `Banner` and the error uses `ErrorBanner`.
  - `?store=safeway` picks the Safeway tab only when it is shown.
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS. The design guard also passes.
- [ ] **Step 5: Commit** `feat(safeway): one tap sends the Safeway list to Instacart`.

---

### Task 7: End to end, fakes only — review tier: **full**

**Files:**
- Create: `e2e/more-stores.spec.ts`
- Modify: `scripts/e2e-local.sh` and `.github/workflows/ci.yml` (add `INSTACART_FAKE=1`)
- Modify: existing specs that count tabs, stores or "Move to" options (start with `e2e/list.spec.ts` lines 32 and 152, and `e2e/household.spec.ts`)
- Modify: `package.json` (version `0.7.0`)

**Interfaces:**
- Consumes: everything above. Fixture store `01400376` is "QFC - Tacoma Proctor", from `tests/fixtures/kroger/locations-98402.json`.

- [ ] **Step 1: Write the spec**

```ts
// beforeEach: context.route('https://customers.dev.instacart.tools/**', r => r.fulfill({ status: 200, body: 'Instacart stand-in' }))
//             and context.route('https://*.instacart.com/**', r => r.abort())  // nothing real is ever reached
test('QFC: picked by ZIP, named everywhere, no cart send', …)
//  Household → Choose store → 98402 → tap "QFC - Tacoma Proctor" → row title "Your QFC"; no "QFC account" Connect row
//  List → first tab is "QFC"; a priced row says "QFC price"; no "Review and send" button; the
//  "Basket can’t send to a QFC cart yet. …" line shows; page.goto('/list/review') lands on /list
//  page.getByText('Fred Meyer') has count 0 on /list
test('Safeway: move a food there, one tap opens Instacart with it', …)
//  Where things come from → Produce → Safeway; List → "Safeway" tab detail "Instacart · N"; no "$" on its rows;
//  "Safeway items aren’t in this total." shows; tap "Shop at Safeway on Instacart" →
//  popup URL is https://customers.dev.instacart.tools/store/shopping_lists/fake?items=N; the list says "Instacart opened with N items."
test('Safeway link-back opens the Safeway tab; an Instacart failure says so', …)
//  goto /list?store=safeway → Safeway tab selected; goto /list?store=safeway&ic=busy → "Instacart is busy. Try again in a minute."
// Both looks: run the Safeway tab assertion once with Cast Iron on (the existing look helper).
```

- [ ] **Step 2: Run `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/more-stores.spec.ts`.** Expected: PASS. Fix it if a step fails.
- [ ] **Step 3: Run the full suite** (`scripts/e2e-local.sh`). Update specs broken by the fourth tab and by the store copy, and change only what this phase changed.
- [ ] **Step 4: Run lint, typecheck, `npm test` and the full e2e.** Expected: all green, including `design-guard.test.ts` and `allergy-wording.test.ts`.
- [ ] **Step 5: Commit** `test(stores): QFC and Safeway end to end on fakes; 0.7.0`.

---

## Release (controller only)

There is no migration, so no production database tap is needed. The Safeway tab stays hidden in production until the owner adds the key.

1. **Bring main in.** If `origin/main` moved past `e6b497c`, run `git merge origin/main` into `family-stores`. Never rebase. Then run the four checks and the full e2e, push, and wait for CI to go green.
2. **Fast-forward main.** Run `git checkout main && git pull --ff-only && git merge --ff-only family-stores && git push origin main`.
3. **Verify the deploy.**
   - The production deployment reaches READY.
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - Signed in on production, `/list` shows **no** Safeway tab (no key yet).
   - `POST /api/instacart/list` answers 404.
   - Never read, list or print Vercel env values. Check only for the variable's presence with `filter_project_envs` by name, if at all.
4. **Tell the owner it is live, and ask for the phone check** in the same message:
   1. Household → Your store → **Change** → ZIP → pick your QFC. The row says "Your QFC".
   2. List: the first tab says **QFC**, and rows show QFC prices. If a row says "No QFC match yet" for common foods, tell us. That would mean Kroger doesn't price this QFC, and we switch back.
   3. There is no send button. The list says Basket can't send to a QFC cart yet, which is expected.
   4. Sales show for QFC after the next Wednesday collection.
   5. To go back, pick your Fred Meyer again. One store at a time.
5. **Safeway, when the owner has his key.** Follow the sign-up steps in the spec, in his own words. **He** adds `INSTACART_API_KEY` (Sensitive, Production) and `INSTACART_ENV=production` in Vercel and redeploys. The controller then checks only that the Safeway tab appears and that one tap opens Instacart's page. Never send an order.
6. **Optional, owner-only:** to try a QFC cart send, he adds one cheap item to his QFC cart by hand first, then tells us. We set `KROGER_CART_CHAINS=FRED,QFC` on a preview and he sends one item from the review screen. If it shows in his **qfc.com** cart, keep the setting in production. If it shows in his Fred Meyer cart, remove it.

## Not doing

- Fred Meyer and QFC side by side (needs 0024 and a second matching pass).
- A QFC cart send by default.
- Preselecting Safeway on Instacart (Instacart doesn't support it).
- Safeway prices or estimates.
- Instacart recipe pages, affiliate IDs, health or brand filters, UPCs.
- A stored chain column.
- Other Albertsons stores.
