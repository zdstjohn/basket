# More Stores (QFC and Safeway) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The family can choose QFC instead of Fred Meyer and get its prices and sales, with every label naming the chosen store. When Instacart is set up, they can also send the week's Safeway items to an Instacart shopping-list page with one tap. Those items count toward the budget at Basket's estimate, clearly marked as a guess.

**Architecture:**
- **QFC.** No migration. The chain is read from the saved `kroger_location_name` by a pure `krogerStore()`. Whether a cart send is offered depends on the server's `KROGER_CART_CHAINS` list, which reaches the browser once through a provider in the app layout. QFC prices go through the existing match path, and QFC weekly sales go through 0023 unchanged.
- **Safeway.** A fourth `Store` value, `'safeway'`. It shows only while the server-only `isInstacartConfigured()` is true, and only that boolean reaches the browser. Safeway rows are priced like Fred Meyer rows with no store chosen (an AI estimate, labelled "estimate"). Any budget that includes one is shown as an estimate.
- **Sending.** One tap is a form post to `/api/instacart/list`. That route makes a fresh Instacart `products_link` with the server-held key and answers 303 to it. The button is Instacart's approved dark CTA.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4 (`--bk-*` tokens, components/ui), Supabase (RLS), zod, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-02-more-stores-design.md (review: `.superpowers/sdd/plan-review-stores.md`, M1–M8 applied)

## Global Constraints

- **Spending.** Never order or spend money.
  - Instacart: Basket only makes a link. The family picks Safeway, reviews and pays in Instacart.
  - Kroger: the cart send stays behind the review screen and the family's tap, and only for chains in `KROGER_CART_CHAINS` (default `FRED`).
- **One Kroger store per household:** Fred Meyer **or** QFC. No migration in this phase (0001–0023 are frozen). No service-role key.
- **APIs and secrets.**
  - Official APIs only. No retailer passwords and no scraping.
  - No secrets in client bundles. Kroger tokens are never readable in the browser and never logged.
  - Env var names, exactly: `INSTACART_API_KEY` (secret), `INSTACART_ENV` (`development` | `production`), `INSTACART_FAKE` (`1`, local/CI only), `KROGER_CART_CHAINS` (comma list, not secret).
  - `INSTACART_*` are read only in `lib/instacart/config.ts` (`import 'server-only'`).
  - Logs carry status codes only. Never log the key, the Authorization header, the request body or the link.
- **Instacart gets only food names, amounts and units.** Never meal names, people, diets, allergies, household ids or notes, and no `instructions` field.
- **With no Instacart key** the app is today's app plus the QFC naming. No Safeway word appears anywhere, and nothing errors.
- **Files.** Never open, cat, grep or source any `.env*` file. Search only lib, app, components, tests, e2e, supabase and docs.
- **Instacart request.** Hosts: dev `https://connect.dev.instacart.tools`, prod `https://connect.instacart.com`. Path `/idp/v1/products/products_link`, `link_type: "shopping_list"`, `expires_in: 7`. A fresh link is made per tap and never stored. A returned link is followed only if its host is `instacart.com` or a subdomain of it, or, in development only, `instacart.tools` or a subdomain of it.
- **Instacart CTA** (https://docs.instacart.com/developer_platform_api/guide/concepts/design/cta_design and the pre-launch checklist):
  - Text: "Shop on Instacart".
  - Dark theme: background `#003D29`, text `#FAF1E5`.
  - 46 px tall, 29.5 px radius, padding 16 px vertical and 18 px horizontal.
  - 22 px full-colour Instacart logo, unmodified.
  - Never call Instacart a "partner", never say "Instacart delivers" or "free delivery", and make no speed claims.
- **Fixed copy** (curly apostrophes):
  - Above the button: "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order. Instacart’s prices and fees are its own."
  - After the tap: "Opened Instacart. Pick Safeway there, then check your cart before you pay."
  - Budget note: "Includes {n} Safeway {item|items} at Basket’s estimate. Instacart’s prices and fees are its own."
  - Safeway tab detail: the money and count line, the same as other tabs.
  - Store without a cart send: "Basket can’t send to a {name} cart yet. Shop this list in the {name} app or at the store."
- **Design guard.**
  - No hex in `.ts`/`.tsx` (the Instacart colours live as tokens in `app/globals.css`). No rem, no env(). Bracket tokens with no spaces. Accent only where allowed. 44 px targets. Butter and Cast Iron. Reduced motion.
  - `design-guard.test.ts` and `allergy-wording.test.ts` stay green with no new exemptions.
- **Version 0.7.0.**

## Review Focus

1. **Instacart turned off after the family moved foods to Safeway** (the key is removed, or `INSTACART_ENV` is wrong). The rows appear under their category's store, or else the Kroger store. Their price falls back to that store's rules, nothing is lost, and no "Safeway" text shows anywhere: tabs, "Where things come from", "Move to", the budget note. *(Task 5 and Task 6 tests.)*
2. **A QFC household reaches the cart another way.** An old tab or bundle posts to `/api/kroger/cart`, or someone opens `/list/review`. The route answers 409 `{ error: 'no_store', reason: 'store_cannot_send' }` before any Kroger call, both old and new clients show "nothing was sent", and the page goes to the list. *(Task 3 tests.)*
3. **Instacart says no** (401 from a key still "Pending approval", 429, 5xx, a 10 s timeout, or a 200 with a link to a non-Instacart host). The new tab lands on `/list` showing one plain sentence, once. The key and the link never reach a log line, and Basket never redirects off-site to a host outside the allowlist. *(Task 4 and Task 7 tests.)*
4. **Odd amounts on Safeway rows.** "To taste", 0.33 cup, an exact 2 lb (907.18474 g), "1 + 7.1 oz", 7 eggs, "2 packs", or a 150-row list. Each line has a unit from Instacart's list, a quantity above 0 that is not inflated by float noise, and at most 100 lines go. *(Task 4 tests.)*
5. **A store saved before this release** ("QFC - Tacoma Proctor" picked when the app called it Fred Meyer, or a name that doesn't parse). QFC reads "QFC" everywhere with no cart send. A Fred Meyer household keeps its cart send, and the release gate checks the real saved names first. *(Task 1 tests, Release step 0.)*

## Review tiers

`full` means the task gets its own review. `batched` means it is reviewed together with the task named beside it, in that task's review.

| Task | Tier |
|---|---|
| 1 Store naming, cart chains, provider | full |
| 2 Copy pass | batched (with Task 3) |
| 3 Cart send only where known | full |
| 4 Instacart link maker | full |
| 5 Safeway in the list domain and budget | full |
| 6 Safeway in the screens | batched (with Task 5) |
| 7 Send route and Instacart button | full |
| 8 End to end on fakes | full |

---

### Task 1: Store naming, cart chains and the store-setup provider — review tier: **full**

**Files:**
- Create: `lib/kroger/banner.ts` (no `server-only`)
- Create: `lib/kroger/cart-chains.ts` (`server-only`)
- Create: `components/StoreSetup.tsx` (client context)
- Modify: `app/(app)/layout.tsx` (wrap children in the provider)
- Modify: `lib/kroger/locations.ts` (names and sort)
- Test: `tests/unit/kroger-banner.test.ts`, `tests/unit/kroger-cart-chains.test.ts`, `tests/unit/kroger-locations.test.ts` (create if missing), `tests/unit/store-setup.test.tsx`

**Interfaces:**
- Produces:
  - `type KrogerChain = 'FRED' | 'QFC' | 'OTHER'`
  - `interface KrogerStore { chain: KrogerChain; name: string; place: string | null; canSendCart: boolean; cartUrl: string | null }`
  - `krogerStore(locationName: string | null | undefined, cartChains: readonly KrogerChain[]): KrogerStore` (no default: every caller passes the server's list)
  - `chainDisplayName(chain: string): string | null` maps `FRED` → `Fred Meyer`, `QFC` → `QFC`, `KROGER` → `Kroger`, `RALPHS` → `Ralphs`, `KINGSOOPERS` → `King Soopers`, `SMITHS` → `Smith’s`, `FRYS` → `Fry’s`, and anything else to null.
  - `cartChains(): ('FRED' | 'QFC')[]` reads `KROGER_CART_CHAINS`: split on commas, trim, upper-case, and keep only `FRED` and `QFC`. Unset or empty gives `['FRED']`.
  - `<StoreSetupProvider cartChains={…} safeway={boolean}>` and `useStoreSetup(): { cartChains: readonly KrogerChain[]; safeway: boolean }`. The layout passes `cartChains()` and, until Task 5, `safeway={false}`. Outside a provider (unit tests) the defaults are `['FRED']` and `false`.
  - `findLocations(zip)`: every `name` starts with its known display name. Sorted `FRED`, then `QFC`, then the rest in Kroger's order.

- [ ] **Step 1: Write the failing tests**

```ts
const FM = ['FRED'] as const;
expect(krogerStore('Fred Meyer - Tacoma-Sprague', FM)).toEqual({ chain: 'FRED', name: 'Fred Meyer', place: 'Tacoma-Sprague', canSendCart: true, cartUrl: 'https://www.fredmeyer.com/cart' });
expect(krogerStore('QFC - Tacoma Proctor', FM)).toEqual({ chain: 'QFC', name: 'QFC', place: 'Tacoma Proctor', canSendCart: false, cartUrl: null });
expect(krogerStore('QFC - Tacoma Proctor', ['FRED', 'QFC'])).toMatchObject({ canSendCart: true, cartUrl: 'https://www.qfc.com/cart' });
expect(krogerStore('fred meyer-Stevens', FM)).toMatchObject({ chain: 'FRED', place: 'Stevens' });   // known prefix first
expect(krogerStore('Fred Meyer', FM)).toMatchObject({ chain: 'FRED', place: null });
expect(krogerStore('Pick-n-Save - Milwaukee', FM)).toMatchObject({ chain: 'OTHER', name: 'Pick-n-Save', place: 'Milwaukee', canSendCart: false });
expect(krogerStore('Odd Store Name', FM)).toMatchObject({ chain: 'OTHER', name: 'Odd Store Name', canSendCart: false });
expect(krogerStore(null, FM)).toMatchObject({ chain: 'FRED', name: 'Fred Meyer', place: null });
// cartChains: unset → ['FRED']; ' fred, qfc ' → ['FRED','QFC']; 'ralphs' → ['FRED']; 'QFC' → ['QFC']
// findLocations('98402') (KROGER_FAKE): [['FRED','Fred Meyer - Tacoma-Stevens'],['FRED','Fred Meyer - Tacoma-Sprague'],['QFC','QFC - Tacoma Proctor']]
// a QFC answer named "Tacoma Proctor" comes back as "QFC - Tacoma Proctor"
// provider: a child reading useStoreSetup() inside <StoreSetupProvider cartChains={['FRED','QFC']} safeway> sees both values
```

- [ ] **Step 2: Run `npx vitest run tests/unit/kroger-banner.test.ts tests/unit/kroger-cart-chains.test.ts tests/unit/kroger-locations.test.ts tests/unit/store-setup.test.tsx`.** Expected: FAIL (module not found).
- [ ] **Step 3: Implement.**
  - `krogerStore` first matches the known display names (`Fred Meyer`, `QFC`) as a case-insensitive prefix, followed by end of string or by optional spaces, `-` and optional spaces. Otherwise it splits on the first `" - "` (space-dash-space). The head is the name and the tail is the place. With no `" - "`, the whole string is the name and the chain is OTHER.
  - The cart URLs are `https://www.fredmeyer.com/cart` and `https://www.qfc.com/cart`.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(stores): name the Kroger store from its chain; cart chains reach the browser once`.

---

### Task 2: Name the store everywhere (copy pass) — review tier: **batched** (with Task 3)

**Reviewer call-out:** this task edits `lib/domain/plan-words.ts`, a strict allergy-wording file. Only the store name changes there.

**Files (every user-facing "Fred Meyer" about the family's store):**
- `lib/list/prices.ts`: keep `STORE_NAMES` as the fallback. Add `storeLabel(store, kroger)`.
- `components/StoreTabs.tsx`: tab labels come from `storeLabel`. New prop `kroger: KrogerStore`.
- `components/ListScreen.tsx`:
  - line 240: "{name} prices may be out of date."
  - line 247: "Choose your store in Household…" (keep the link)
  - line 306: via `storeLabel`
  - line 337: "Review and send to {name}"
- `components/ListRow.tsx`: line 96 "{name} price", line 133 "No {name} match yet", line 135 "Looking up {name}…". The `STORE_NAMES` uses become `storeLabel`. New prop `storeName: string`.
- `components/ListSheet.tsx`: line 92 and line 130 "Move to {storeLabel(s)}".
- `components/SwapSheet.tsx`: line 99 "Nothing matched at your {name}. Try other words."
- `components/StorePicker.tsx`: line 76 "Store prices aren’t set up yet." Rows show `s.name` (now prefixed).
- `app/(app)/household/HouseholdScreen.tsx`:
  - The Kroger row's title is "Your {name}" once a store is chosen, else "Fred Meyer or QFC". Its detail is `place`, else "Pick your store for real shelf prices".
  - `chooseFredMeyer` becomes `chooseKrogerStore`.
  - The account row's title is "{name} account", with the detail "You’ll sign in on {name}’s own page. Basket never sees your password."
- `lib/list/fm-notices.ts`: `fmNotices(name)` keeps all **four** entries: connected "{name} is connected.", denied "{name} wasn’t connected.", failed (unchanged text), disconnectFailed (unchanged text). Change the file to curly apostrophes and update the tests that expect straight ones.
- `lib/sales/words.ts`:
  - The `STORE` const becomes a `storeName` parameter wherever it is used.
  - `noStoreTitle`: "Pick your store first."
  - The line-107 strip uses `krogerStore(locationName, cartChains).place`.
- `lib/domain/plan-words.ts`: lines 183 and 185 take `storeName`, reading "{name} prices today, whole packages." and "Getting {name} prices…".
- `lib/ai/estimate.ts` and the estimates route: the model prompt's name for `fred_meyer` is `ctx.storeName ?? 'Fred Meyer'`. The route passes `krogerStore(household.kroger_location_name, cartChains()).name`.
- Tests: the existing unit tests whose strings change (`sales-words.test.ts`, `plan-words.test.ts`, `words.test.ts` and any others `npx vitest run` names), plus `tests/unit/store-label.test.ts`.

The review screen's copy is Task 3. Comments, internal keys (`fred_meyer`, `FRED_MEYER_CART_URL`) and file names stay.

**Interfaces:**
- Consumes: `krogerStore`, `KrogerStore` and `useStoreSetup().cartChains` (Task 1). Client screens call `krogerStore(household.kroger_location_name, cartChains)` on the live household they already hold.
- Produces:
  - `storeLabel(store: Store, kroger: KrogerStore): string` (`kroger.name` for `fred_meyer`, `STORE_NAMES[store]` otherwise)
  - `fmNotices(name: string): Record<'connected' | 'denied' | 'failed' | 'disconnectFailed', string>`

- [ ] **Step 1: Write the failing tests.**
  - `storeLabel('fred_meyer', krogerStore('QFC - X', ['FRED'])) === 'QFC'` and `storeLabel('amazon', …) === 'Amazon'`.
  - The sales header for `'QFC - Tacoma Proctor'` reads "QFC · Tacoma Proctor · …" (use the real function in `lib/sales/words.ts`).
  - Plan words with `storeName: 'QFC'` give "QFC prices today, whole packages.".
  - `fmNotices('QFC').connected === 'QFC is connected.'`.
- [ ] **Step 2: Run `npx vitest run`.** Expected: the new tests FAIL.
- [ ] **Step 3: Make the copy changes listed above.**
- [ ] **Step 4: Run `npx vitest run`, `npm run lint` and `npm run typecheck`.** Expected: PASS, including `allergy-wording.test.ts`.
  - Then `grep -rn "Fred Meyer" app components lib`. Expected: only comments, `STORE_NAMES` and `krogerStore` fallbacks, `chainDisplayName`, "Fred Meyer or QFC", and Task 3's files.
- [ ] **Step 5: Commit** `feat(stores): every label names the chosen store`.

---

### Task 3: Cart send only where it is known to land — review tier: **full**

**Files:**
- Modify: `app/api/kroger/cart/route.ts`, `app/api/kroger/connect/route.ts`, `app/(app)/list/review/page.tsx`
- Modify: `components/ListScreen.tsx`, `app/(app)/household/HouseholdScreen.tsx`, `components/ReviewScreen.tsx`
- Modify: `lib/list/review.ts`, `lib/list/cart-client.ts`
- Test: `tests/unit/kroger-cart-route.test.ts` (extend), `tests/unit/cart-client.test.ts` (extend or create), `tests/unit/list-send-button.test.tsx`, plus the existing review copy tests.

**Interfaces:**
- Consumes: `krogerStore`, `cartChains()` (server), `useStoreSetup().cartChains` (client).
- Produces:
  - Cart route refusal: 409 `{ error: 'no_store', reason: 'store_cannot_send' }`. The value `no_store` is already in `NOTHING_SENT`, so old bundles show a plain failure.
  - `lib/list/cart-client.ts` adds `'store_cannot_send'` to `NOTHING_SENT`.
  - Connect route: when the store can't send and the person isn't connected, it answers 303 to `/household`.
  - The review page redirects to `/list` when `!canSendCart`.

- [ ] **Step 1: Write the failing tests.**
  - Cart route, household `'QFC - Tacoma Proctor'` with the env unset: status 409, body `toEqual({ error: 'no_store', reason: 'store_cannot_send' })`. `fetch` is not called and no send record is written.
  - Cart route, the same household with `KROGER_CART_CHAINS='FRED,QFC'`: it goes on to today's path.
  - Fred Meyer households: the existing tests stay green.
  - `sendCart`, given a mocked 409 with either `error: 'no_store'` or `error: 'store_cannot_send'`, returns `{ ok: false, reason: 'failed' }`, never `'no_answer'`.
  - Connect route: a QFC household that isn't connected gets 303 to `/household` with no Kroger authorize URL.
  - List (testing-library): a QFC household with provider `cartChains={['FRED']}` gets no "Review and send" button and shows the "Basket can’t send to a QFC cart yet…" line. With `cartChains={['FRED','QFC']}` it shows "Review and send to QFC".
  - Review copy with name "Fred Meyer": every existing string is unchanged.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The route checks right after the existing `no_store` check, before any token read.
  - On the list, the fixed line sits where the button was, styled `text-small text-ink-soft` with no accent.
  - The Household account row shows only when `canSendCart || connected`.
  - Review copy: every "Fred Meyer" in `ReviewScreen.tsx` (lines 269, 280, 289, 302, 304, 364, 369, 392, 427, 470, 472, 477, 491, 494–498, 514, 541) and in `lib/list/review.ts` (lines 9, 131, 132) becomes `{name}`. "Open my {name} cart" uses `cartUrl`.
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(stores): no cart send for a store we can't confirm`.

---

### Task 4: Instacart link maker (server) — review tier: **full**

**Files:**
- Create: `lib/instacart/config.ts` (`server-only`), `lib/instacart/line-items.ts` (pure), `lib/instacart/link.ts` (`server-only`)
- Test: `tests/unit/instacart-config.test.ts`, `tests/unit/instacart-line-items.test.ts`, `tests/unit/instacart-link.test.ts` (`fetch` mocked; no network)

**Interfaces:**
- Produces:
  - `isInstacartConfigured(): boolean`, `instacartHost(): string`, `instacartEnv(): 'development' | 'production' | 'fake'`.
  - `interface SendItem { canonical: string; text: string; qty: Quantity }` (`text` is the row's own amount words).
  - `interface InstacartLineItem { name: string; display_text: string; line_item_measurements: { quantity: number; unit: string }[] }`.
  - `toLineItems(items: SendItem[]): InstacartLineItem[]`.
  - `class InstacartError extends Error { constructor(readonly reason: 'not_authorized' | 'refused' | 'busy' | 'unavailable') }`.
  - `isInstacartLink(url: string, env: 'development' | 'production' | 'fake'): boolean`.
  - `createShoppingListLink(items: SendItem[], opts: { title: string; linkbackUrl: string }): Promise<string>`.

- [ ] **Step 1: Write the failing tests**

```ts
// config (stub env per test)
// INSTACART_FAKE=1, VERCEL unset → true, env 'fake';  VERCEL=1 + INSTACART_FAKE=1, no key → false
// INSTACART_API_KEY + INSTACART_ENV=development → true, host https://connect.dev.instacart.tools
// INSTACART_API_KEY + INSTACART_ENV=production → true, host https://connect.instacart.com
// key + VERCEL_ENV=production + INSTACART_ENV=development → false;  key without INSTACART_ENV → false;  no key → false
// line items — exact US amounts must not gain a cent from float noise (round to 3 decimals, then up to 2)
expect(toLineItems([{ canonical: 'chicken thighs', text: '2 lb', qty: { amount: 907.18474, kind: 'mass', base: 'g' } }])).toEqual([
  { name: 'chicken thighs', display_text: '2 lb chicken thighs',
    line_item_measurements: [{ quantity: 2, unit: 'pound' }, { quantity: 908, unit: 'gram' }] }]);
// 907.2 g → pound 2 (2.00003 → 2.000 → 2);  100 g → ounce 3.53, gram 100;  78 ml → cup 0.33, milliliter 78
// 20 ml → tablespoon 1.36, milliliter 20;  3800 ml → gallon 1.01, milliliter 3800;  1000 ml → quart 1.06
// count: 7 eggs → [{7,'each'}]; countUnit 'bunch' 1.5 → [{2,'bunch'}]; 'pack' 2 → [{2,'package'}]; 'ear' 4 → [{4,'ears'}];
//        'can' → 'can'; 'head' → 'head'; 'package' → 'package'; 'jar','clove','slice' or free text → 'each'
// vague "to taste" → [{1,'each'}] and display_text is just the food
// 150 items → 100 lines; every quantity > 0; every unit in the documented list
// link (fetch mocked) — exact request, nothing extra:
expect(JSON.parse(init.body)).toEqual({ title: 'Basket shopping list', link_type: 'shopping_list', expires_in: 7,
  line_items: toLineItems(items), landing_page_configuration: { partner_linkback_url: 'http://localhost/list?store=safeway' } });
// URL https://connect.dev.instacart.tools/idp/v1/products/products_link, method POST,
// headers Authorization 'Bearer <key>', Accept and Content-Type 'application/json'
// 401/403 → not_authorized; 400 → refused; 429 → busy; 500 → unavailable; abort after 10 s → unavailable
// 200 whose products_link_url is missing, not https, or on another host (https://evil.example/x,
//   https://instacart.com.evil.example/x) → unavailable;  https://www.instacart.com/store/... → accepted (production)
// https://customers.dev.instacart.tools/... → accepted in development and fake, refused in production
// INSTACART_FAKE=1 → 'https://customers.dev.instacart.tools/store/shopping_lists/fake?items=3', fetch not called
// console.error spy: no argument contains the key, 'Bearer', or the returned link
```

- [ ] **Step 2: Run `npx vitest run tests/unit/instacart-*.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Mass: pound when 227 g or more, else ounce; then gram, whole number rounded up.
  - Volume: gallon from 3785 ml, quart from 946 ml, cup from 60 ml, else tablespoon; then milliliter, whole number rounded up.
  - Count words: `can`, `bunch`, `head` and `package` as they are; `pack` → `package`; `ear`/`ears` → `ears`; anything else → `each`. Count amounts round up to whole numbers.
  - US quantities: `Math.ceil(Math.round(x * 1000) / 10) / 100`.
  - `isInstacartLink` parses the URL and requires `https:`. It then checks the hostname is `instacart.com` or ends with `.instacart.com`. Only in `development` or `fake` may it be `instacart.tools` or end with `.instacart.tools`.
  - `fetch` uses `cache: 'no-store'` and `AbortSignal.timeout(10_000)`. The only log is `console.error('instacart link failed', status)`.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(safeway): make an Instacart shopping-list link on the server`.

---

### Task 5: Safeway in the list domain and the budget — review tier: **full**

The owner's answer: Safeway items count at Basket's usual estimate, marked as a guess. The seam is `guessing(store)` in `buildList` (`lib/useWeekList.ts:143`), plus the estimate effect at `lib/useWeekList.ts:477-510`.

**Files:**
- Modify: `lib/domain/list.ts`: `Store` adds `'safeway'`, and the internal `STORES` and `byStore` include it.
- Modify: `lib/list/prices.ts`: `STORES`, `STORE_NAMES.safeway = 'Safeway'`, `storeFor`, and new `shownStores` and `safewayCounted`.
- Modify: `lib/useWeekList.ts`:
  - `ListInputs.safeway?: boolean` (an older cache has none, which means off). The hook always sets it from `useStoreSetup().safeway` before building, so every `buildList` caller inherits it.
  - `guessing(s)` is `(s === 'fred_meyer' && !productMode) || (s === 'safeway' && !!raw.safeway)`.
  - `storeFor(…, { safeway: !!raw.safeway })`.
  - The estimate effect asks for `safeway` estimates as it does for an unchosen Fred Meyer.
- Modify: `lib/ai/schemas.ts:158` (enum adds `'safeway'`), `lib/ai/estimate.ts:46` (`STORE_NAMES.safeway: 'Safeway'`, the `Record<Store, string>`), and `app/api/estimates/route.ts` (refuse `safeway` with 400 when `!isInstacartConfigured()`).
- Modify: `lib/plan/cost.ts` (no logic change; a test pins that a priced Safeway food is not `unpriced`), `components/plan/usePlanDraft.ts:505` (passes `raw` through, so it inherits the flag; `exact` is false when `safewayCounted > 0`), and `components/FavoritesBrowser.tsx:164` (`storeFor(…, { safeway })` from `useStoreSetup()`).
- Modify: `app/(app)/layout.tsx`: `safeway={isInstacartConfigured()}`.
- Test: `tests/unit/stores-shown.test.ts`, `tests/unit/list-safeway.test.ts`, `tests/unit/plan-cost-safeway.test.ts`, `tests/unit/estimates-route.test.ts` (extend).

**Interfaces:**
- Consumes: `isInstacartConfigured` (Task 4) and `useStoreSetup` (Task 1).
- Produces:
  - `shownStores(safeway: boolean): Store[]` gives `['fred_meyer','amazon','costco']`, plus `'safeway'` when on.
  - `storeFor(canonical, role, itemStores, categoryStore, opts?: { safeway?: boolean }): Store`. A saved `safeway`, on the item or its category, counts only with `opts.safeway`. Otherwise the next rule applies, and the last fallback is `fred_meyer`.
  - `safewayCounted(items: ListItem[]): number`: Safeway rows in the total (not have-it, not outside budget, with a price).
  - `safewayNote(n: number): string | null`: null for 0, else "Includes {n} Safeway {item|items} at Basket’s estimate. Instacart’s prices and fees are its own."

- [ ] **Step 1: Write the failing tests.**
  - `storeFor`: item `safeway` with `{safeway:false}` → the category store, else `fred_meyer`. With `{safeway:true}` → `safeway`. A category `safeway` with the switch off → `fred_meyer`.
  - `shownStores(false)` does not contain `safeway`.
  - `buildList` with `safeway: true` and a price row `{store:'safeway', source:'ai'}` → that row's `estimateCents` is a number, and `listTotals(...).byStore.safeway.count === 1`. The same with `safeway: false` → the item is under `fred_meyer` and priced by Fred Meyer's rules.
  - `buildList` with `safeway: true` and no Safeway price yet → `estimateCents === null`, and the estimate collector asks for `{ store: 'safeway' }`. Export it if it is inline.
  - `safewayCounted` counts 2 for 2 priced Safeway rows plus 1 have-it row. `safewayNote(1)` is exactly "Includes 1 Safeway item at Basket’s estimate. Instacart’s prices and fees are its own."
  - `weekCost` with a Safeway produce food that has an AI price → that food is not in `unpriced`.
  - Estimates route: `store: 'safeway'` is accepted when configured and refused (400) when not.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement as listed.**
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS. The existing list and plan tests stay green.
- [ ] **Step 5: Commit** `feat(safeway): Safeway as a store, counted at Basket's estimate`.

---

### Task 6: Safeway in the screens — review tier: **batched** (with Task 5)

**Files:**
- Modify: `components/StoreTabs.tsx`, `components/household/StoresSection.tsx`, `components/ListSheet.tsx`, `components/ListRow.tsx` (use `shownStores(useStoreSetup().safeway)`)
- Modify: `components/BudgetSentence.tsx` (new optional prop `extraNote?: string | null`, rendered directly under the lead line, before the existing note)
- Modify: `components/ListScreen.tsx:340`, `components/WeekScreen.tsx:507`, `components/plan/PlanScreen.tsx:172`, `components/ReviewScreen.tsx:433`. Each passes `exact={<today's condition> && safewayCounted === 0}` and `extraNote={safewayNote(safewayCounted)}`.
- Modify: `app/(app)/household/HouseholdScreen.tsx` (a "Safeway" row reading "Through Instacart. Prices and checkout are in Instacart." when on)
- Test: `tests/unit/stores-section-safeway.test.tsx`, `tests/unit/budget-sentence.test.tsx` (extend), `tests/unit/list-row-safeway.test.tsx`

**Interfaces:**
- Consumes: `shownStores`, `safewayCounted`, `safewayNote` (Task 5); `useStoreSetup` (Task 1).
- Produces: `BudgetSentence` gets `extraNote`. A Safeway row's price label is "estimate" (or "your price" when the family typed one), never "Safeway price".

- [ ] **Step 1: Write the failing tests.**
  - `StoresSection` with `safeway=false` and a category saved as `safeway` shows the Kroger store's name. Choosing a store for another category leaves the stored `safeway` in place (assert the patch sent).
  - `StoresSection` and `ListSheet` with `safeway=true` list "Safeway". With it false, neither shows the word.
  - A Safeway `ListRow` with `source: 'ai'` shows "estimate" in `text-estimate`.
  - `BudgetSentence` with `exact={false}` and the note: the lead is "In the basket so far: ", and the next line is the Safeway note.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Implement.** "Set price" and "Leave out of budget" stay on Safeway rows, as on every row (a typed price is the family's own, labelled "your price").
- [ ] **Step 4: Run `npx vitest run`, lint and typecheck.** Expected: PASS, including the design guard.
- [ ] **Step 5: Commit** `feat(safeway): Safeway in tabs, stores and every budget line`.

---

### Task 7: Send route and the Instacart button — review tier: **full**

**Files:**
- Create: `app/api/instacart/list/route.ts`, `components/InstacartSend.tsx`
- Create: `public/instacart/logo.svg` (full-colour logo) and `public/instacart/SOURCE.txt`. The source file gives the URL `https://docs.instacart.com/assets/files/Instacart_logos-57199d80485c89007384e11523992fe8.zip`, the logos page `https://docs.instacart.com/developer_platform_api/guide/concepts/design/logos` (updated May 14, 2026), the file name inside the zip, and the download date.
- Modify: `app/globals.css`:
  - In `:root`, identical in both looks: `--bk-instacart-kale: #003D29; --bk-instacart-cashew: #FAF1E5; --bk-instacart-h: 46px; --bk-instacart-px: 18px;`
  - In `@theme inline`: `--color-instacart-kale`, `--color-instacart-cashew`, and `--radius-instacart: 29.5px`.
- Modify: `app/(app)/list/page.tsx` (reads `store` and `ic` from `searchParams` and passes them as props), `components/ListScreen.tsx` (renders `InstacartSend` on the Safeway tab; shows the `ic` message once, then `router.replace('/list?store=safeway')`)
- Test: `tests/unit/instacart-route.test.ts`, `tests/unit/instacart-send.test.tsx`

**Interfaces:**
- Consumes: `requireHousehold()`, `isInstacartConfigured`, `instacartEnv`, `createShoppingListLink`, `isInstacartLink`, `InstacartError`, `SendItem`, `formatQuantity` (`lib/domain/units.ts`), `useStoreSetup`.
- Produces: `POST /api/instacart/list`, taking the form field `items` (JSON). Its answers, checked in this order:
  1. 404 when not configured.
  2. 403 when `Origin` is not the request's own origin, or when `Origin` is missing and `sec-fetch-site` isn't `same-origin`.
  3. 303 to `/login?next=/list` when signed out. This replaces `requireHousehold()`'s JSON 401: the route checks the session first and redirects.
  4. 303 to `/list?store=safeway&ic=empty` when no valid rows remain.
  5. 303 to `…&ic=slow` when the same household posted within 5 s.
  6. 303 to the Instacart link on success, but only when `isInstacartLink` agrees, else `…&ic=unavailable`.
  7. 303 to `…&ic=<reason>` on `InstacartError`.
- The payload schema (zod, `.strip()` on every object):

```ts
const QtySchema = z.object({ amount: z.number().finite().positive(), kind: z.enum(['mass','volume','count']),
  base: z.enum(['g','ml','each']), countUnit: z.string().max(30).optional() }).strip();
const SendItemSchema = z.object({ canonical: z.string().trim().min(1).max(100), text: z.string().max(40),
  qty: QtySchema }).strip();
// items: z.array(z.unknown()).max(500); each element parsed alone with SendItemSchema, failures dropped, first 100 kept.
// Lines are built from canonical, text, qty only — sources, usingUp, ids, notes can never ride along.
```

- `ic` messages:
  - not_authorized and unavailable: "Instacart didn’t answer. Nothing was sent. Try again in a minute."
  - refused: "Instacart couldn’t read this list. Nothing was sent."
  - busy and slow: "Instacart is busy. Try again in a minute."
  - empty: "Nothing to send to Instacart."
- `<InstacartSend items={ListItem[]} />`: a `<form method="post" action="/api/instacart/list" target="_blank" rel="noopener noreferrer">`. It sends a hidden `items` built only from rows not ticked, not have-it and not always-have, as `{ canonical, text, qty }`.

- [ ] **Step 1: Write the failing tests.**
  - Route (fake on):
    - 3 valid rows → 303, `Location` = `https://customers.dev.instacart.tools/store/shopping_lists/fake?items=3`.
    - A spy on `createShoppingListLink` gets `{ title: 'Basket shopping list', linkbackUrl: 'http://localhost/list?store=safeway' }`, and items `toEqual` exactly `{ canonical, text, qty }` even when the posted rows carry `sources`, `usingUp`, `key` and `allergies`.
    - 600 rows → 100 sent.
    - A 101-character name is dropped. Zero rows left → `ic=empty`.
    - Malformed JSON → `ic=empty`.
    - A second post within 5 s → `ic=slow`.
    - Not configured → 404.
    - A foreign `Origin` → 403. No `Origin` with `sec-fetch-site: cross-site` → 403.
    - Signed out → 303 `/login?next=/list`.
    - `InstacartError('busy')` → `/list?store=safeway&ic=busy`.
    - A link to `https://evil.example/` → `ic=unavailable`.
  - Component:
    - The form has those exact `method`, `action`, `target` and `rel`, and its button's accessible name is "Shop on Instacart".
    - The logo `img` has `src="/instacart/logo.svg"`, `width` and `height` 22, and `alt=""`.
    - The class list holds `bg-instacart-kale text-instacart-cashew rounded-instacart h-[var(--bk-instacart-h)] px-[var(--bk-instacart-px)]`.
    - The pre-tap line is shown. After submit it shows exactly "Opened Instacart. Pick Safeway there, then check your cart before you pay."
    - With 0 rows the button is disabled.
    - The hidden `items` holds only eligible rows.
  - ListScreen: `ic="busy"` shows the message once and calls `router.replace('/list?store=safeway')`.
- [ ] **Step 2: Run the new tests.** Expected: FAIL.
- [ ] **Step 3: Get the logo.**
  - Download the zip into a new empty directory under `/tmp`, unzip it there, and pick the full-colour logo SVG.
  - Confirm it has no `<script>`, `on*=` or external `href`, then copy it to `public/instacart/logo.svg` unmodified.
  - Write `SOURCE.txt`.
- [ ] **Step 4: Implement.**
  - The throttle is an in-memory `Map<householdId, lastMs>`.
  - `text` is `formatQuantity` over the row's parts joined with " + ".
  - The button is `inline-flex items-center gap-2 py-4`, with the logo before the text, 46 px tall (above the 44 px minimum), and no motion. It is the same in Butter and Cast Iron (Instacart's dark theme sits on a kale background, so it reads on both).
  - `?store=safeway` picks the Safeway tab only when it is shown.
- [ ] **Step 5: Run `npx vitest run`, lint and typecheck.** Expected: PASS, including `design-guard.test.ts` with no new exemptions.
- [ ] **Step 6: Commit** `feat(safeway): one tap opens Instacart with the Safeway list`.

---

### Task 8: End to end, fakes only — review tier: **full**

**Files:**
- Create: `e2e/more-stores.spec.ts`
- Modify: `scripts/e2e-local.sh` and `.github/workflows/ci.yml` (add `INSTACART_FAKE=1`)
- Modify: `e2e/a11y.spec.ts` (Safeway tab and button), and the existing specs broken by the fourth tab or the store copy (start with `e2e/list.spec.ts` lines 32 and 152, and `e2e/household.spec.ts`)
- Modify: `package.json` (version `0.7.0`)

**Interfaces:**
- Consumes: everything above. Fixture store `01400376` is "QFC - Tacoma Proctor" (`tests/fixtures/kroger/locations-98402.json`).

- [ ] **Step 1: Write the spec**

```ts
// beforeEach: context.route('https://customers.dev.instacart.tools/**', r => r.fulfill({ status: 200, body: 'Instacart stand-in' }))
//             context.route(/instacart\.com/, r => r.abort())   // nothing real is ever reached; no cart is ever sent
test('QFC: picked by ZIP, named everywhere, no cart send', …)
//  Household → Choose store → 98402 → "QFC - Tacoma Proctor" → "Your QFC"; no "QFC account" row
//  /list: first tab "QFC"; a priced row says "QFC price"; no "Review and send"; the "Basket can’t send to a QFC cart yet. …"
//  line; page.getByText('Fred Meyer') count 0; goto /list/review → lands on /list
test('Safeway: a food moved there is estimated, marked as a guess, and one tap opens Instacart', …)
//  Where things come from → Produce → Safeway; /list "Safeway" tab; a row shows "estimate";
//  the budget lead is "In the basket so far:" and "Includes N Safeway items at Basket’s estimate. …" shows on /list and /week;
//  tap "Shop on Instacart" → popup URL https://customers.dev.instacart.tools/store/shopping_lists/fake?items=N;
//  the list says "Opened Instacart. Pick Safeway there, then check your cart before you pay."
test('link-back and errors', …)
//  goto /list?store=safeway → Safeway tab selected; goto /list?store=safeway&ic=busy → "Instacart is busy. Try again in a minute."
//  and the address becomes /list?store=safeway; reload → no message
test('four tabs fit at 360 px in both looks', …)
//  viewport 360×800, Butter then Cast Iron: each tab's label and money line are visible, not clipped
//  (boundingBox inside the tablist; scrollWidth <= clientWidth); screenshot both for the proof set
```

- [ ] **Step 2: Run `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/more-stores.spec.ts`.** Expected: PASS.
- [ ] **Step 3: Run the full suite.** Update only the specs this phase broke (tab counts, "Move to" options, store copy).
- [ ] **Step 4: Run lint, typecheck, `npm test` and the full e2e.** Expected: all green, including `design-guard.test.ts`, `allergy-wording.test.ts` and `a11y.spec.ts`.
- [ ] **Step 5: Commit** `test(stores): QFC and Safeway end to end on fakes; 0.7.0`.

---

## Release (controller only)

There is no migration, so no production database tap is needed. Safeway stays hidden in production until the owner adds a production key.

0. **Gate: saved store names parse.**
   - Before merging, run one read-only query on production (Supabase `execute_sql`): `select id, kroger_location_name from public.households where kroger_location_id is not null;`.
   - For each name, `krogerStore(name, ['FRED'])` must give `FRED` or `QFC`. A household that has used "Review and send" must give `FRED`.
   - If any name gives `OTHER`, stop and tell the owner. The fix is to re-pick that store in Household after release (the picker now saves a prefixed name). Write nothing yourself.
1. **Bring main in.** If `origin/main` moved past `e6b497c`, `git merge origin/main` into `family-stores`. Never rebase. Run the four checks and the full e2e, push, and wait for CI to go green.
2. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-stores && git push origin main`.
3. **Verify the deploy.**
   - The production deployment reaches READY, and `get_runtime_errors` shows nothing new for 15 minutes.
   - Signed in, `/list` shows **no** Safeway tab, and `POST /api/instacart/list` answers 404.
   - Never read, list or print env values.
4. **Tell the owner it is live**, before he switches anything:
   - Picking QFC replaces Fred Meyer (one store at a time).
   - With QFC there is no "Review and send" until the cart test below passes.
   - QFC sales start after the next Wednesday check. Until then the sales screen says there are no prices for the store yet.
   - His phone check:
     1. Household → Your store → **Change** → ZIP → his QFC. The row says "Your QFC".
     2. On the list the first tab says **QFC**, with QFC prices. If many rows say "No QFC match yet", Kroger isn't pricing that store. Tell us and switch back.
     3. The list says Basket can't send to a QFC cart yet.
5. **QFC cart test (after release, in production, with his own Kroger account; the controller sets nothing).**
   - Previews can't connect to Kroger: `KROGER_REDIRECT_URI` points at the production address, so the Kroger sign-in can't return to a preview. This test therefore uses production.
   - Steps for the owner:
     1. On qfc.com, signed in with the same Kroger account, add one cheap item to the cart by hand. Then open fredmeyer.com/cart. If that item shows there too, the two banners share one cart.
     2. In Basket, with his **Fred Meyer** store chosen and his account connected, pick **one item that is already on this week's list and that he plans to buy**, and send just that item from "Review and send".
     3. Open **qfc.com/cart**.
   - Outcomes:
     - **The Basket item is on qfc.com:** he adds `KROGER_CART_CHAINS=FRED,QFC` in Vercel (Production), redeploys, picks his QFC, and confirms the first QFC send shows on qfc.com.
     - **It is only on fredmeyer.com:** carts are per banner and the API can't reach QFC's. Leave the setting unset, and QFC stays prices-and-sales only.
   - Either way he **leaves the test item in the cart** and does not remove it by hand. Basket counts every item it sent as in the cart for the rest of that week and cannot read the cart back, so an item deleted by hand would show under "Already in your cart" on the real shop and be skipped. Because it is something he plans to buy anyway, nothing is lost. Nothing is ever ordered.
6. **Safeway, development (Preview only).**
   - When Instacart gives the owner a development key, **he** adds `INSTACART_API_KEY` (Sensitive) and `INSTACART_ENV=development` in Vercel, scoped to **Preview** only.
   - The controller opens a preview of `main` and checks that the Safeway tab appears and that "Shop on Instacart" opens a `customers.dev.instacart.tools` page with the list. Never check out.
   - This preview is what the owner demos to Instacart.
7. **Safeway, production.**
   - The owner creates the **Production** key in Instacart's dashboard. This starts Instacart's review, and the key stays "Pending approval" and does not work until it is approved. Production access takes about 30–40 days from applying, including the demo.
   - Only once the key is **Active**, he adds `INSTACART_API_KEY` (Sensitive) and `INSTACART_ENV=production`, scoped to **Production**, and redeploys.
   - The controller checks only that the Safeway tab appears and that one tap opens an instacart.com page.
   - Tell the owner plainly: QFC ships now, and Safeway appears in about six weeks.

## Not doing

- Fred Meyer and QFC side by side (owner chose one store at a time).
- A QFC cart send by default.
- Preselecting Safeway on Instacart (Instacart doesn't support it).
- Safeway prices from Safeway or Instacart (only Basket's estimate).
- Instacart recipe pages, affiliate IDs, health or brand filters, UPCs, nearby-retailer lookups, and caching links between taps.
- A stored chain column.
- Other Albertsons stores.
