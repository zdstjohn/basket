# Family Features Phase (d) Implementation Plan — Cook from the sales

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once a week Basket checks a fixed basket of about 120 common foods at each household's Fred Meyer, keeps the prices in a table shared per store, shows only real sales (at least 10% under what the product really cost in earlier weeks), lists the family's saved dinners that use them with an honest "Saves about $X", and feeds the sale foods into search cards and Plan my week.

**Architecture:**
- **Collection (Tasks 1–3, phase (c) Q1 = A).**
  - The Supabase scheduler (`pg_cron`) runs `basket_tick()`. It makes a **fresh single-use token** for that one call, stores only its sha256 with a 10-minute expiry, and posts the token to `POST /api/cron/basket` through `pg_net`.
  - The route claims the token through `cron_ok(token, 'basket')`, a narrow definer function that returns only a boolean. It then runs one batch through three definer functions that accept only a claimed, unexpired token: `basket_due`, `basket_spend` and `basket_write`.
  - Kroger lookups use the app's own client credentials, which are already live.
  - **No long-lived cron secret exists anywhere**, so nothing is copied between Supabase and Vercel.
- **Data.** Three tables: `store_basket_prices`, `basket_misses` and `cron_tokens`. All three have row-level security on and **no grants**. A household reads its own store's prices only through `store_sales(h)`, which checks membership.
- **Honesty.** The sale rule, the savings math and "is this week's ad current" are pure (`lib/domain/sales.ts`, `lib/sales/dinners.ts`, `lib/sales/view.ts`).
  - SQL hands over the latest ad week's rows, plus each product's earlier weekly prices.
  - Dollars count only exact needs of at least half a package (exact pounds by the pound), never pantry basics.
  - Last week's ad never reads as this week's.
- **Matching.** Dinners, search cards and the Plan my week point find sale foods with phase (e)'s generous matcher (`usesFoods`). Dollars need a strict match (`sameFood`). Cards, the week line and the plan point use only "headline" sales: not a pantry basic, and at least 50¢ off.
- **No AI, no service-role key, no new paid route.** "Search recipes with …" only fills the search box. Kroger lookups are counted into the live all-households counter before they run.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase Postgres/RLS, `pg_cron` 1.6, `pg_net` 0.20, Supabase Vault (for the non-secret `app_url` only), `pgcrypto` (already in `extensions`), `zod`, Vitest, Playwright, pgTAP. No new npm dependencies.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-d-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-d-questions.md`. These are verbatim copies of the designers' files. Every recommended answer applies: Q1 = A, Q2 = A, Q3 = A.
- The artboards, by absolute path: `/home/claude/basket-redesign/family/d/d-mockups.png` and `/home/claude/basket-redesign/family/d/canvas/project/01-Week-Sales-Line.dc.html` … `06-Sales-States.dc.html`. Their **layout and copy bind**; their **colours do not** (see "Artboard colour → token"). Names, amounts and prices are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md`:
  - (d): a real sale is at least 10% under the median of what the product actually cost in earlier weeks. That is the sale price if the week had one, otherwise the regular price, and never the regular tag.
  - (c) Q1 = A: the weekly collection moves here, as the first tasks.
  - Cron names are shared with phase (g): `cron_ok`, vault `app_url` and `/api/cron/*`. Under the controller's P1 ruling, `cron_secret` and `CRON_SECRET` are **not** created. Phase (g) reuses `cron_ok(token, job)`, `cron_call(job, path)` and `cron_tokens`. See Changes 4.
  - Owner Q1 (allergies): an allergen recipe may be added after the clear warning wherever recipes are added. Only Plan my week's drafts leave it out.
- `docs/superpowers/specs/2026-11-26-family-phases.md`, Q7 = A: a Supabase scheduler plus a narrow security-definer function.
- The plan review `.superpowers/sdd/plan-review-d.md` (P1–P25) and the controller's rulings on it:
  - P1: per-tick single-use token;
  - P2: dollars only for an exact need above 0 and at least half a package, not a basic, exact pounds;
  - P7: rank the preferred kind, then full history, then share off;
  - P8: headline sales only, for the plan point, card and week line;
  - every other finding accepted as proposed.

The design and the decisions bind. Where this plan and the design disagree, the design wins, except where the design conflicts with the live code or the controller ruled. Those cases are listed under "Changes from the designers' plan" at the end. If an executor finds a disagreement that is not ruled there, stop and tell the controller.

**Base and branch:**
- Work in `/home/claude/basket-fd` on branch `family-d`, cut from live `main` at `4a089b9`. Phases (a), (b), (c) and (e) are live. `package.json` is at `0.4.0`.
- `node_modules` is a symlink: never reinstall. Merges from `main` are controller-only, and never a rebase. `.superpowers/` is git-ignored: never commit it.

**Migration:**
- The file is `supabase/migrations/0023_store_sales.sql`. The design's "0013" and the phase overview's "0010" both mean 0023.
- It is additive and re-runnable, safe under `psql -1` on the live database, and safe for the code on `main`, which never names anything in it.
- It is applied by hand **before** the deploy (see Release).

**Scheduler: Supabase `pg_cron` + `pg_net` calling a Vercel route with a per-call token.** This is the choice, for these reasons:
1. **Owner Q7 = A** puts the scheduler in Supabase, with a narrow definer function guarding the call.
2. **The cadence.** Hourly ticks on Wednesday and Thursday (up to 30 batches for 10 stores), daily otherwise, and a weekly clean-up that is pure SQL. `pg_cron` does all three.
3. **Shared with phase (g).** Its reminders need the same scheduler and the same guarded call.
4. **Checked live (read-only, 2026-12-01).** On production, `pg_cron` 1.6.4 and `pg_net` 0.20.4 are available but not installed, and `supabase_vault` and `pgcrypto` are installed.
5. **Why not all-SQL.** Kroger's client secret lives only in Vercel and must stay there. So the database decides *when* and *what*, and the app does the lookup.
6. **Why a per-call token, not a shared secret.**
   - A shared secret would have to be copied from Supabase to Vercel through someone's hands or a tool transcript (review P1).
   - It would also sit in `net.http_request_queue`, which every connecting role can read (P5).
   - A token that exists only for one call, is claimed once and expires in 10 minutes removes both problems, and there is nothing to rotate.
   - The cost: the route cannot refuse a well-formed token on its own, so a forged call costs one database round trip that returns `false`.

**Keys:**
- **No Supabase service-role key.** The cron route uses `createAnonClient()` (publishable key, no cookies, no session). Its only powers are `cron_ok` and the three basket functions, which are granted to `anon`, revoked from `authenticated`, and useless without a claimed token. Household reads stay on the user's session and RLS.
- **Kroger.** `lib/kroger/token.ts` already gets an app token by client credentials (`KROGER_CLIENT_ID`, `KROGER_CLIENT_SECRET`, scope `product.compact`). It is `server-only`, in memory, and never logged. Both variables are set in Vercel for production and preview (checked by name only). **No new Kroger variable.**
- **No new environment variable at all.** `CRON_SECRET` is dropped everywhere: Vercel, CI and `scripts/e2e-local.sh`.
  - **The test-only stand-in** is a database function, `public.test_cron_token(job)`, defined only in `supabase/seed.sql`. It runs on the local stack and in CI only, never on production.
  - It mints a token the same way `cron_call` does, so e2e can call the real route. The Release checks that production does not have it.
- **Vault `app_url`** = `https://basket-ashy.vercel.app`. It is not secret, and it is set on production only, in the same transaction as 0023 (Release step 1).

**Spend guard:**
- Reading sales costs one database function call.
- Every basket lookup is charged by `basket_spend` into the live all-households counter (`kroger_global_calls.calls`) **before** the call. It is refused once the UTC day would pass **6,000**.
- Families keep their 400 each and the 8,000 ceiling (`kroger_spend`, `kroger_limited`), and the basket's calls count toward that 8,000.
- There is no household on this path, so `ai_gate` / `takeGate` cannot apply.
- "Search recipes with {food}" only fills the box. The search runs through the existing gated `POST /api/recipes/search` when the person taps Search. No AI, Brave or Spoonacular call is added.

**Kroger budget and backoff:**

| | Value |
|---|---|
| Basket | `BASKET`, 110–130 foods, the same for every store |
| Stores checked | at most **10**: trusted households' stores first, then by the oldest household |
| Per route call | at most **`BATCH` = 40** lookups, **6** at a time, each with the live 5 s timeout |
| The ad week | Wednesday to Tuesday, Pacific. A pair becomes due **from 4 AM Pacific Wednesday** (`basket_week()` uses Pacific now minus 4 hours) |
| Per store per week | about 120 lookups, plus re-asks of misses (a miss holds for 2 days) |
| Per week, all stores | ≤ 1,200, plus retries |
| Ticks (UTC) | hourly at :07 on Wed and Thu (36 useful, from 12:07 UTC Wed, against ≤ 30 batches needed; the earlier Wednesday ticks answer `none_due`); daily 14:37 on the other days |
| App's own stand-down | `basket_spend` refuses when today's (UTC) all-households total + n > 6,000 |
| Families' ceiling | 8,000 a day (`kroger_limited`), unchanged; Kroger's quota is 10,000 |

What happens on each answer:
- **401, 403, 408, 409, 425 or 429:** stop this call at once (`backoff`). Lookups in flight finish, nothing new starts, and the rest stay due for the next tick. The live `krogerGet` already forgets the token on 401.
- **5xx, timeout or network error:** the pair counts in `failed` and stays due. On the third failure in one call, stop (`backoff`).
- **400 or 404:** the pair is marked missed. It is due again after 2 days.
- **A 200 with no relevant, in-stock product that is not an `avoid` match:** marked missed the same way.
- **Lookups are charged before they run and never refunded,** so the counter can only over-count. Nothing loops: one call does one batch.

**When the check stops.** If ticks stop reaching the route, the screen degrades honestly on its own. Once the newest prices belong to an earlier ad week, they are **not current** (Task 6):
- the week line, the card lines and the plan point disappear;
- the screen shows "Prices were last checked …" with no "Saves about".

That is the designed behaviour. Release has a Friday health query, and Stop/Start steps.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Check `node_modules/next/dist/docs/` (route handlers, `maxDuration`) before writing the route or the page.
- **Never open `.env*` files.** Never run `supabase db reset`, `supabase stop` or `migration repair`. If a permission check refuses any step, stop and report to the controller; never work around it.
- No Supabase service-role key anywhere. Household reads and writes use the signed-in user's session under RLS. The cron route uses `createAnonClient()` only.
- **Tokens:**
  - `cron_tokens` stores only `extensions.digest(token, 'sha256')`. A token is 64 lowercase hex characters (32 random bytes), valid for 10 minutes, and claimable once.
  - `cron_ok` looks the token up by its digest, which tells a caller nothing about any stored token, and its only effect is marking the row claimed.
  - The route refuses any header that is not `Bearer [0-9a-f]{64}` without touching the database.
  - Tokens are never logged or returned. The rpc goes as POST: never `{ get: true }`.
  - Database errors are logged by `code` only, never `message` or `details` (P17).
- `store_basket_prices`, `basket_misses` and `cron_tokens` get no grant to `anon` or `authenticated`, ever. pgTAP proves it. Never add `net` to the API's exposed schemas.
- Migrations only add. `create or replace` only for this migration's own functions (phase (g) will reuse `cron_ok` and `cron_call` unchanged).
- **Honest sales:**
  - A food is "on sale" only through `saleOf` (Task 4). No other code compares a promo with a regular price for display in this phase.
  - "On sale", "Saves about" and "is/are on sale" appear only for sales that `saleOf` passed and that are **current** (Task 6).
- **Money:**
  - Whole cents, always "about", never a percentage. The one percentage on screen is the artboard's own rule line, "at least 10%".
  - Dollar savings show only on saved dinners (Q3 = A).
  - Dollars count only for an exact need above 0. For a package, it must be at least half a package (then whole packages, at most 8). For by-the-pound foods it is exact pounds. Never for a pantry basic.
- Never order, spend or put anything in a cart. Nothing about people goes to Kroger: a search term is a basket food, the location is a store id.
- `lib/domain/*` is pure: no imports from `lib/db`, `lib/sales`, `lib/use-up`, `lib/plan`, `lib/recipes`, React or Next. Server-only modules start with `import 'server-only'`.
- **Allergies (owner Q1):**
  - "+" on a dinner from the sales goes through phase (e)'s `planDinner`. It opens the shared `AllergyWarning` ("Pick a different dinner", then "Add anyway"), and writes only for the warning the person saw.
  - Allergen dinners stay marked (`FlagLines`) on tiles and in the sheet.
  - Search cards show "On sale:" on allergen cards too.
  - A sale food that matches a household allergy is listed last in the week line and on the screen (P22).
  - Plan my week's drafts never hold an allergen dinner (the live `runs()`, untouched).
  - Wording rule: no "safe", "nut-free", "allergen-free", "no allergens" or "free of" in this phase's code, copy or comments. `lib/sales/*` and `components/sales/*` join the strict list in `tests/unit/allergy-wording.test.ts`.
- **Writes.**
  - The only user write is "+". Every failure reaches the user through `planDinner`'s sentences ("That didn’t save. Try again.", "{Day} was just taken. Try again.", the offline sentence).
  - The cron path's failures show in `net._http_response` (status and counts) and the runtime logs (counts and error codes). Above all, the screen degrades honestly ("When the check stops").
- **Design system (live):**
  - Use only these:
    - `components/ui`: `Button`, `ButtonLink`, `IconButton`, `ScreenHeader`, `ErrorBanner`, `Loading`, `SkeletonLines` (`size="small"`), `Toast`, `Icon`;
    - `Sheet`, `MealTile`, `FlagLines`, `MadeLine`, `AllergyWarning`;
    - `--bk-*` tokens through their utilities;
    - `lib/ui.ts` `ghostButton`, `quietLink`, `screenEndOutside`.
  - `tests/unit/design-guard.test.ts` stays green: no raw hex, no `rem`, no `env()`, bracket tokens without spaces, `min-h-11` on controls.
  - Both looks (Butter and Cast Iron) from tokens only, no `dark:` overrides.
  - **Accent only where allowed:** the one filled main action per screen, the active tab, "Tonight". The sales screen has no filled main action, so its links, "+", "See", "Show all" and "Search recipes with …" are ink. The allergy sheet keeps its own filled "Pick a different dinner".
  - **Sale colour:** `text-sale` on `bg-surface` / `bg-ground`. The sheet's "This week" box is `bg-sale-tint` with `text-sale`. `tests/unit/tokens.test.ts` already pins these pairs in both looks.
  - Colour never carries the meaning alone.
  - Reduced motion: only `bk-press`, `bk-fade-in`, `bk-skeleton`. Lucide icons only: `Plus`, `Search`, `ChevronRight`, `ChevronLeft`.
- **Artboard colour → token:**

| Artboard | Where | Token |
|---|---|---|
| `#17201B` | text | `text-ink` |
| `#5B6560`, `#4A544F`, `#6B756F` | subtitle, product line, "usually …", notes, swap line, week line | `text-ink-soft` |
| `#FFF` | rows, cards | `bg-surface` |
| `#F7F8F5` | page | `bg-ground` |
| `#1F7A4D` | "See", "Show all 7", "+", "Open Household", "Search recipes with …" | `quietLink` / `IconButton` (`bg-sunk`) / `ghostButton` (never accent) |
| sale reds (`#B4410F`, `#8A2C06`) | "Saves about $4 · …", sale price, "On sale:" | `text-sale` |
| peach tint | "This week" box | `bg-sale-tint` |
| `#EEF0ED` | "Usually" box | `bg-sunk` |
| `#E3E7E2`, `#E8EBE7` | hairlines | `border-line` / `divide-line` |
| `#C9D1C9` | loading rows | `SkeletonLines size="small"` |
| `#A6261B` | "We couldn’t load the sales. Try again." | `ErrorBanner` |
| `#E8A13A` | favorite star | not built (`MealTile` as live) |

- Touch targets are at least 44 px both ways, contrast is at least 4.5:1 in both looks, and nothing scrolls sideways at 360 px. Real `button` / `a` elements.
- **Copy is fixed where quoted**, with curly apostrophes and quotes as written. All this phase's sentences live in `SALES_COPY` and the line functions in `lib/sales/words.ts`. The exceptions are the Plan my week words (Task 10) and the "+" sentences (Use it up's `USE_UP_COPY`, `outcomeLine`).
- Existing tests keep passing. An existing assertion may change only where a task says so; list each in the commit body.
- **Every task ends with:**
  - `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks");
  - **one** commit ending with the two trailers below.
  - pgTAP runs as `npx supabase test db` against the shared local stack.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand. If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body.
  - **Shard-safe:** every test makes its own household with `createHousehold`. No test depends on another, on order, or on another test's rows.
  - The basket check in e2e runs only for the fake sale store, Tacoma-Sprague (`70100112`), which no other spec uses. Nothing may change what another spec's store (Tacoma-Stevens, `70100390`) sees.
  - `scripts/e2e-local.sh` clears the fake stores' rows before each local run (P12). CI starts fresh.
  - Never send a cart. Never link a Kroger account.
- Steps marked **controller** are not the implementer's.
- **Review tier** is on every task: `full` (own review) or `batched` (reviewed with the task named).

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **The token boundary.** None of these may get anything:
   - anon calling `basket_due`, `basket_spend` or `basket_write` with an unclaimed, expired, wrong-job, already-used, malformed or null token;
   - a signed-in member calling `cron_ok` or the basket functions at all;
   - anyone reading `store_basket_prices`, `basket_misses`, `cron_tokens` or `net.http_request_queue` through the API;
   - the route given no header, `Bearer` plus 63 hex characters, uppercase hex, or a token claimed once already.

   `test_cron_token` must not exist on production. → Tasks 1, 3, Release.
2. **A sale that isn't one, or isn't now.**
   - The same promo every week; promo equal to or above regular; exactly 10% (counts) and one cent short of it (doesn't); three earlier weeks versus four; two rows in one week; a 70-day-old week (left out); a regular that dropped below the median (the saving is the tag's).
   - Wednesday 00:30 with last week's rows (not current); a check that never ran.
   - A three-day sale stays listed until the next check. The spec accepts missing a mid-week sale, and this plan accepts the mirror case: the owner is told.
   - The family pack or the organic pack winning a food's spot (P7).

   → Tasks 1, 4, 6.
3. **The wrong product, another store, another household.**
   - "Milk Chocolate Chips" for milk, "Butter Crackers" for butter (the `avoid` words); black beans found by "black beans", not "canned black beans" (P6).
   - `store_sales(h)` for a household you are not in; a household with no store; two households at one store; a store's check writing into another store.

   → Tasks 2, 3, 11.
4. **Runaway or lost lookups.**
   - Never more than 40 a call. A 429 or 403 stops the call.
   - A 5xx is retried next tick, never in a loop. A miss returns after 2 days.
   - Nothing above 6,000 for the day; never more than 10 stores; nothing before 4 AM Wednesday Pacific.

   → Tasks 1, 3.
5. **"Saves about" that overstates.**
   - 2 tbsp olive oil, ¼ cup milk, 2 cloves garlic: named, no dollars.
   - 12 oz pasta against a 16 oz box is one box; 2.4 lb thighs at $1 off saves $2.40, not $3.
   - Always-have and using-up foods are neither counted nor named; "chicken broth" and "coconut milk" never save.
   - A misread size needing more than 8 packages shows no amount.
   - A household without Prefer organic gets no dollars from an organic-only sale, and the reverse.

   → Task 5.

---

## File Structure

```
supabase/migrations/0023_store_sales.sql      NEW  extensions; store_basket_prices, basket_misses, cron_tokens; ad_week_start, basket_week,
                                                    cron_ok, cron_run_ok, cron_call, basket_due, basket_spend, basket_write, store_sales,
                                                    basket_tick; three cron jobs
supabase/seed.sql                             NEW  test_cron_token (local and CI only, never hosted)
supabase/tests/rls_test.sql                   (mod) the 0023 block; plan(N) raised
lib/db/types.ts                               (mod) three tables, ten functions
lib/sales/basket.ts                           NEW  BASKET (food, term, role, match?, avoid?), basketEntry, roleOf
lib/kroger/http.ts                            (mod) KrogerHttpError (status), same message
lib/kroger/matches.ts                         (mod) export mapLimit (no behaviour change)
lib/kroger/fake.ts, lib/kroger/products.ts    (mod) per-store sale fixtures at the fake Tacoma-Sprague store
tests/fixtures/kroger/products-sale-*.json    NEW  three fixtures
lib/db/anon.ts                                NEW  createAnonClient (server-only, no session)
lib/sales/refresh.ts                          NEW  refreshBasket: due → spend → search → write (server-only)
app/api/cron/basket/route.ts                  NEW  POST, token-claimed
e2e/helpers/sales.ts, e2e/basket-check.spec.ts   NEW  (Task 3)
scripts/e2e-local.sh, .github/workflows/ci.yml   (mod) clear fake-store rows locally; run seed.sql in CI
lib/domain/sales.ts                           NEW  StoreRow, Sale, median, saleOf, adWeekStart, bestForFood, orderSales (pure)
lib/sales/words.ts                            NEW  SALES_COPY and every line function
lib/domain/packages.ts                        (mod) export POUND, packagesExact (packagesNeeded unchanged)
lib/use-up/match.ts                           (mod) sameFood split out of coversItem (no behaviour change)
lib/db/queries/sales.ts                       NEW  parseStoreRows, listStoreSales
lib/sales/dinners.ts                          NEW  isHeadline, skipFood, mealSaving, saleDinners, saleFoodsIn, planSaleFoods, organicFirstFor
lib/sales/view.ts, lib/sales/cache.ts         NEW  salesView (pure, with `current`), the offline copy
lib/signout.ts                                (mod) basket:sales: keys cleared on sign-out
components/sales/useStoreSales.ts, SalesLine.tsx   NEW
components/WeekScreen.tsx, components/BottomNav.tsx   (mod)
components/DinnerTiles.tsx                    NEW  lifted out of UseUpDinners (Task 7, own commit)
components/use-up/UseUpDinners.tsx            (mod) a thin wrapper
components/sales/useSalesScreen.ts, SalesScreen.tsx, SaleRow.tsx, SaleSheet.tsx, app/(app)/week/sales/page.tsx   NEW
components/flags/FlagLines.tsx, components/add-meal/SearchTab.tsx, AddMealScreen.tsx   (mod) "On sale:" on cards
lib/domain/plan.ts, lib/domain/plan-words.ts, lib/plan/inputs.ts, lib/plan/draft-store.ts, components/plan/usePlanDraft.ts   (mod)
tests/unit/sales-guard.test.ts                NEW  who may call what (grep)
tests/unit/allergy-wording.test.ts            (mod)
e2e/sales.spec.ts, e2e/screens/later.ts, playwright.config.ts   NEW / (mod)
docs/…, package.json                          (mod) Task 12
```

**Live names this plan relies on (checked against `4a089b9`):**
- **Kroger** (`lib/kroger/*`, `server-only` except `size.ts`):
  - `isKrogerConfigured()`, `isKrogerFake()`, `forgetKrogerToken()`, `KrogerNotConfigured` (`token.ts`);
  - `krogerGet(path, params)`, which throws `Error('kroger ${path} ${status}')` (`http.ts`);
  - `searchProducts(term, locationId)` and `toCandidates(products, term)`, where `relevant` means every word of the second argument is in the name, singular or plural, and `inStock` is set (`products.ts`);
  - `fakeProductsResponse(term)` with `BY_KEYWORD` (`fake.ts`);
  - `mapLimit` (private, `matches.ts`).
  - Fake stores (`locations-98402.json`): `70100390` Tacoma-Stevens (used by `chooseStore`), `70100112` Tacoma-Sprague (no spec), `01400376` QFC.
  - The live milk fixture has "Kroger Vitamin D Whole Milk" at 2.99 with promo 2.49.
- **Packages and organic:**
  - `Candidate`, `poolOf`, `offerFor`, `packagesNeeded` (ends in the private `clampCount`, at least 1), private `POUND`, `NOTHING` and `CONTAINERS` (`lib/domain/packages.ts`);
  - `ORGANIC_ROLES`, `isOrganic` (`lib/domain/organic.ts`);
  - `isBasic` (`lib/recipes/search/overlap.ts`).
- **SQL:**
  - `kroger_global_calls (day pk, calls, untrusted_calls)`, keyed by UTC day;
  - `kroger_spend`, `kroger_limited` (`> 8000`);
  - `households.trusted`, `kroger_location_id`, `kroger_location_name`, `created_at`;
  - `public.is_member(h)`.
- **Matchers:**
  - `coversItem`, `usesFoods(lines, foods)` (runs `foodLine`), `mealLines(meal)`, `foodKey`, `searchHref({ day, slot, foods })` (`lib/use-up/match.ts`);
  - `linesOf(option)` (`overlap.ts`);
  - `normFood` (`lib/domain/list.ts`). The list skips an always-have row by `new Set(alwaysHave.map(normFood)).has(normFood(canonical))`.
- **"+":**
  - `planDinner(sb, { householdId, week, weekMeals, days, slot, timeZone, row, offline, acknowledged?, now? })` → `PlanShow`;
  - `nextOpen`;
  - `USE_UP_COPY`, `isAddedLine`, `noOpenLine`.
- **Use it up's grid:** `UseUpDinners`, built on `MealTile`, `MadeLine` (exported by `FavoritesBrowser`), `FlagLines`, `flagsOf`, `cardFlagText`, `AllergyWarning`, `Toast` and `IconButton`. Its test ids are `use-up-dinner`, `use-up-uses` and `use-up-plan`.
- **Notes and flags:**
  - `dayNote(meal, people, servingsOverride, sourceUrl?, double?)` (`lib/week/note.ts`) gives "Mom: kidney beans instead" or "Everyone vegetarian", plus change notes;
  - `findFlags(ingredients, people)` and `mealFlags` (`lib/domain/flags.ts`).
- **Data:**
  - `useWeekData(household)` → `{ sb, data: { week, weekMeals, meals, people } | null, error, changes, reload }`;
  - `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `mealPhotoSrcs`, `toMeal`, `listAlwaysHave`, `listUseUp`;
  - `orderFavorites`, `isRetired`;
  - `scaleMeal(meal, people, servings?)` → `ScaledLine { canonical, qty, role, sources }`;
  - `daysOfWeek`, `todayIn`, `dayName`;
  - `useOffline()`, `saveDraft` / `loadDraft` (7-day expiry);
  - `GROUPS` / `groupFor(role)` (live titles Meat and seafood, Beans and tofu, Produce, Dairy and eggs, Bakery, Frozen, Pantry, Other);
  - `getMyHouseholdOnce()`.
- **Screens and plan:**
  - This week: `WeekScreen` renders `<UseUpLine …/>` right after `<BusyLine …/>` in `<section aria-label="Dinners">` (`components/WeekScreen.tsx:498-499`). `BottomNav` hides on `/week/add`, `/week/plan`, `/week/use-up` (`:18`).
  - Search cards: `cardLines(have)`, `MOST_LINES = 3`, drop order `shares, made, quick, usesUp` (`FlagLines.tsx`); `MetaLine` in `SearchTab.tsx`; `AddMealScreen` reads `listUseUp`.
  - Plan my week:
    - `PointKey`, `POINTS`, `PlanBase` (`usesUp?`, `pastNights?`), `Ctx`, `pointsFor` (`lib/domain/plan.ts`);
    - `reasonLine` (order: noSwap, new, quick, use_up, regular, verdict, shares, rested, favorite; first two kept) and `whyLists`;
    - `planBase(o)` (`lib/plan/inputs.ts:94`), `POINT_KEYS` (`lib/plan/draft-store.ts:31`);
    - `usePlanDraft` base at `:158-176`, `ready = !!base && !!data && !empty`.
  - Sign-out: `OWN_KEYS` (`lib/signout.ts:7`).
- **Tests:**
  - `tests/helpers/sb-stub.ts` `stub(answer)` has no `rpc`, so give tests a `{ rpc: vi.fn() }` object;
  - fixtures: `lib/fixtures/plan.ts` (`jambalaya`: chicken thighs 1 lb, bell pepper 1 each, celery, rice, andouille; vegetarian swap kidney beans; `pilaf`, `ratatouille`, `falafel`) and `familyOfFive`;
  - route-test style from `tests/unit/kroger-match-route.test.ts`; component-test style from `tests/unit/use-up-screen.test.tsx`; `tests/unit/flag-lines.test.ts`; `tests/unit/signout.test.ts`.
- **e2e helpers:**
  - `createHousehold`, `FAMILY`, `clientFor`, `seedFavorites`, `pinToday`, `setLook`, `routeFoodImages`, `SCREENS_LATER`;
  - the fake search's "Chicken tacos" lines are "1 lb boneless chicken thighs", "12 corn tortillas", "1 yellow onion".
- **pgTAP:** `rls_test.sql` is at `plan(339)`, with `pg_temp.act_as` (null → anon), `t_kv`, HA, HB, C (a member of HA). It already asserts RLS on every public table.
- **CI:** `.github/workflows/ci.yml`: `verify` runs pgTAP; e2e runs in three shards, each on a fresh `supabase start`. Playwright's `webServer` inherits the step's env.

**Order.**
1. Tasks **1, 2, 3** in that order. Then **Stage 1** fast-forwards `main` to Task 3's commit (see Release), so price history starts before any screen exists. Task 4 is not committed before that fast-forward.
2. Then 4, 5, 6, 7, 8, 9, 10, 11, 12, one after another: each runs the four checks over one `.next`.

---

### Task 1: Migration 0023, access tests, types — review tier: **full**

**Files:**
- Create: `supabase/migrations/0023_store_sales.sql`, `supabase/seed.sql`
- Modify: `supabase/tests/rls_test.sql` (a new block before `select * from finish();`; `plan(339)` raised by its 50 assertions → `plan(389)`; the file's own count is the authority), `lib/db/types.ts`

**Interfaces (SQL), in this order:**
1. **Header comment**, modelled on 0022's. It says:
   - It only adds. It depends on 0006 and 0008 and nothing after 0022. It is re-runnable.
   - It installs `pg_cron` (schema `pg_catalog`) and `pg_net` (schema `extensions`).
   - The three tables get no grants at all.
   - Four functions are granted to `anon` **on purpose**: the route has no session, and a claimed single-use token is the lock. The advisors will list them.
   - **No long-lived secret exists.** Each tick makes a token that is good for 10 minutes and one claim. Its only copy outside the hash sits in `net.http_request_queue` for seconds.
   - **Never add `net` to the API's exposed schemas.**
   - The jobs do nothing until vault holds `app_url`, which is set on production only.
   - Apply BEFORE deploying: `psql -1 -v ON_ERROR_STOP=1 -f 0023_store_sales.sql`. No `begin`/`commit` in the file.
   - The 5 s lock timeout makes it give up cleanly. Nothing existing is altered.
   - Record it with `insert into supabase_migrations.schema_migrations (version, name) values ('0023', 'store_sales') on conflict do nothing;`.
   - Check it with `select jobname, schedule from cron.job where jobname like 'basket-%';`.
2. `set local lock_timeout = '5s';`
3. `create extension if not exists pg_cron with schema pg_catalog;` and `create extension if not exists pg_net with schema extensions;`.
4. **Tables**, each with `enable row level security`, `revoke all … from anon, authenticated`, **no policy and no grant**:
   - **`public.store_basket_prices`:**
     - `location_id text not null`;
     - `food text not null check (char_length(food) between 1 and 60)`;
     - `upc text not null check (upc ~ '^[0-9]{13}$')`;
     - `name text not null check (char_length(name) between 1 and 200)`;
     - `size_text text not null default '' check (char_length(size_text) <= 60)`;
     - `size jsonb`;
     - `sold_by text not null check (sold_by in ('UNIT','WEIGHT'))`;
     - `regular_cents int not null check (regular_cents between 1 and 100000)`;
     - `promo_cents int check (promo_cents is null or (promo_cents > 0 and promo_cents < regular_cents))`;
     - `seen_on date not null`;
     - `created_at timestamptz not null default now()`;
     - `primary key (location_id, food, upc, seen_on)`.

     Indexes (`if not exists`): `(location_id, seen_on)` and `(location_id, upc, seen_on)`.
   - **`public.basket_misses`** `(location_id text not null, food text not null, missed_on date not null, primary key (location_id, food, missed_on))`.
   - **`public.cron_tokens`** `(token_hash bytea primary key, job text not null check (job ~ '^[a-z_]{1,30}$'), expires_at timestamptz not null, claimed_at timestamptz)`, with an index on `(expires_at)`.
5. **`public.ad_week_start(d date) returns date`**, `language sql immutable set search_path = ''`. It returns the Wednesday on or before `d`: `d - ((extract(isodow from d)::int + 4) % 7)`.
6. **`public.basket_week() returns date`**, `language sql stable set search_path = ''`. It returns `public.ad_week_start(((now() at time zone 'America/Los_Angeles') - interval '4 hours')::date)`, so nothing is due before 4 AM Pacific Wednesday.
7. **`public.cron_ok(token text, job text) returns boolean`**, `language plpgsql volatile security definer set search_path = ''`. Phase (g) reuses it unchanged.
   - False when `token !~ '^[0-9a-f]{64}$'` or `job` is null.
   - Otherwise it runs `update public.cron_tokens set claimed_at = now() where token_hash = extensions.digest(token, 'sha256') and job = cron_ok.job and claimed_at is null and expires_at > now()` and returns whether a row changed. That is its only effect.
8. **`public.cron_run_ok(token text, job text) returns boolean`**, `stable security definer set search_path = ''`. True when `token` has the 64-hex shape and a row matches its digest and `job` with `claimed_at is not null and expires_at > now()`.
9. **`public.cron_call(job text, path text) returns void`**, definer:
   - It returns quietly when vault has no `app_url`.
   - Otherwise:
     - `t := encode(extensions.gen_random_bytes(32), 'hex')`;
     - it deletes tokens with `expires_at < now() - interval '1 hour'`;
     - it inserts `(digest(t), job, now() + interval '10 minutes')`;
     - it runs `perform net.http_post(url := <app_url> || path, body := '{}'::jsonb, headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || t), timeout_milliseconds := 55000);`.
10. **`public.basket_due(token text, foods text[], max_rows int, only_loc text default null) returns table (location_id text, food text)`**, definer.
    - It returns nothing unless all of these hold:
      - `cron_run_ok(token, 'basket')`;
      - `foods` has 1–200 entries, each 1–60 characters;
      - `max_rows` is 1–60.
    - Which stores:
      - with `only_loc`: that store, if some household uses it;
      - otherwise: the distinct non-null `households.kroger_location_id`, ranked by `bool_or(trusted) desc, min(created_at)`, **at most 10**.
    - The pairs it returns have both of these:
      - no `store_basket_prices` row for that store and food with `seen_on >= basket_week()` (a plain range, so the index is used, P18);
      - no `basket_misses` row with `missed_on > (now() at time zone 'America/Los_Angeles')::date - 2`.

      They are ordered by store rank, then by the food's position in `foods`, with `limit max_rows`.
11. **`public.basket_spend(token text, n int) returns boolean`**, definer.
    - False unless `cron_run_ok` holds and `n` is 1–60.
    - It runs `insert into kroger_global_calls (day, calls) values (<UTC today>, 0) on conflict do nothing`, then `select calls … for update`.
    - If `calls + n > 6000`, it returns false and adds nothing. Otherwise `calls = calls + n` (never `untrusted_calls`) and it returns true.
12. **`public.basket_write(token text, loc text, rows jsonb, missed text[]) returns int`**, definer.
    - It returns 0 unless all of these hold:
      - `cron_run_ok` holds;
      - `loc` is some household's store;
      - `rows` is a JSON array of at most 200;
      - `missed` has at most 60 entries.
    - It inserts from `jsonb_to_recordset(rows) as x(food text, upc text, name text, "sizeText" text, size jsonb, "soldBy" text, "regularCents" int, "promoCents" int)`, with these values:
      - `seen_on = (now() at time zone 'America/Los_Angeles')::date`;
      - `name` cut to 200 characters and `sizeText` cut to 60;
      - `promo_cents` stored only when `0 < promo < regular`, otherwise null.
    - A `where` clause repeats the table's checks, so one bad row is skipped and the rest go in. `on conflict do nothing`.
    - Then each `missed` food (1–60 characters) goes into `basket_misses` with today's Pacific date, `on conflict do nothing`.
    - It returns the number of price rows inserted.
13. **`public.store_sales(h uuid) returns table (food text, upc text, name text, size_text text, size jsonb, sold_by text, regular_cents int, promo_cents int, seen_on date, history int[])`**, `stable security definer`.
    - It raises `not_member` unless `public.is_member(h)`.
    - `loc` is the household's store. Null → no rows.
    - `wk` is `max(ad_week_start(seen_on))` over that store's rows with `seen_on >= <Pacific today> - 21`. None → no rows.
    - It returns each (food, upc)'s latest row with `seen_on >= wk`.
    - `history` is one value per earlier ad week `w` with `wk - 60 <= w < wk`, for the same store and UPC: `min(coalesce(promo_cents, regular_cents))`, oldest first, `'{}'` when none.
14. **`public.basket_tick() returns void`**, definer. It returns when no household has a store; otherwise it runs `perform public.cron_call('basket', '/api/cron/basket')`.
15. **Grants:**
    - `cron_ok(text,text)`, `basket_due(text,text[],int,text)`, `basket_spend(text,int)`, `basket_write(text,text,jsonb,text[])`: `revoke execute … from public, authenticated; grant execute … to anon;`.
    - `store_sales(uuid)`: `revoke … from public, anon; grant … to authenticated;`.
    - `ad_week_start`, `basket_week`, `cron_run_ok`, `cron_call`, `basket_tick`: revoked from `public, anon, authenticated`.
16. **Jobs** (`cron.schedule(name, …)` replaces by name; pg_cron runs in UTC):
    - `basket-hourly` `'7 * * * 3,4'` → `select public.basket_tick()`;
    - `basket-daily` `'37 14 * * 0,1,2,5,6'` → `select public.basket_tick()`;
    - `basket-cleanup` `'11 9 * * 1'` → `delete from public.store_basket_prices where seen_on < current_date - 120; delete from public.basket_misses where missed_on < current_date - 21; delete from public.cron_tokens where expires_at < now() - interval '1 day'; delete from cron.job_run_details where end_time < now() - interval '14 days'`.

**`supabase/seed.sql`:**
- Its first lines say: "LOCAL AND CI ONLY. Never run against a hosted project. Supabase preview branches run seed files: do not enable branching while this file defines test_cron_token."
- It defines `public.test_cron_token(job text default 'basket') returns text`, `security definer set search_path = ''`:
  - `t := encode(extensions.gen_random_bytes(32), 'hex')`;
  - insert `(extensions.digest(t, 'sha256'), job, now() + interval '10 minutes')` into `public.cron_tokens`;
  - return `t`.
- `grant execute … to anon`.
- `create or replace`, so it is re-runnable. **No vault entry.**

**Interfaces (TS):** `lib/db/types.ts`, generated style.
- Tables `store_basket_prices`, `basket_misses`, `cron_tokens`.
- Functions:
  - `cron_ok: { Args: { token: string; job: string }; Returns: boolean }`
  - `basket_due: { Args: { token: string; foods: string[]; max_rows: number; only_loc?: string | null }; Returns: { location_id: string; food: string }[] }`
  - `basket_spend: { Args: { token: string; n: number }; Returns: boolean }`
  - `basket_write: { Args: { token: string; loc: string; rows: Json; missed: string[] }; Returns: number }`
  - `store_sales: { Args: { h: string }; Returns: { food: string; upc: string; name: string; size_text: string; size: Json | null; sold_by: string; regular_cents: number; promo_cents: number | null; seen_on: string; history: number[] }[] }`
  - `test_cron_token: { Args: { job?: string }; Returns: string }`. This one is local only; the type is harmless.
  - The internal functions as generated.

- [ ] **Step 0: Check the base.** `git log -1 --format=%h` is `4a089b9` or a descendant on `family-d`; `ls supabase/migrations | tail -1` prints `0022_use_it_up.sql`; `grep -n "select plan(" supabase/tests/rls_test.sql` prints `plan(339)`.
- [ ] **Step 1: Failing pgTAP tests.**
  - **Fixtures, as the superuser:**
    - HA's and HB's store set to `'70100001'`; a household HX (no members, untrusted) on `'70100002'`.
    - Tokens inserted directly as digests: `T1 = repeat('a',64)` (basket, +10 min), `T2 = repeat('b',64)` (basket, expired 1 min ago), `T3 = repeat('c',64)` (job `reminders`, +10 min), `T4 = repeat('e',64)` (basket, +10 min, never claimed).
    - `PT` = Pacific today; `AW` = `ad_week_start(PT)`.
  - Descriptions start with `0023`. Each line is one assertion:
    1. As A, select `store_basket_prices` → `42501`.
    2. As A, insert `store_basket_prices` → `42501`.
    3. As A, select `basket_misses` → `42501`.
    4. As A, select `cron_tokens` → `42501`.
    5. As anon, select `store_basket_prices` → `42501`.
    6. As anon, `cron_ok(T1,'basket')` → true.
    7. The same again → false (single use).
    8. `cron_ok(T2,'basket')` → false (expired).
    9. `cron_ok(T3,'basket')` → false (another job).
    10. `cron_ok(repeat('d',64),'basket')`, `cron_ok(null,'basket')` and `cron_ok(upper(repeat('a',64)),'basket')` → all false (one `ok`).
    11. As A, `cron_ok(…)` → `42501`.
    12. As anon, `basket_write(T4, '70100001', <good row>, '{}')` → 0 (not claimed).
    13. As anon, `basket_write(T1, '70100001', [good 'chicken thighs' row, a 12-digit UPC row], '{}')` → 1.
    14. As the superuser, exactly 1 row for `'70100001'`.
    15. `basket_write(T1, …, ['eggs' row with promoCents = regularCents])` → 1, and the stored `promo_cents` is null (one `ok`).
    16. `basket_write(T1, '99999998', …)` → 0.
    17. `basket_write(T2, …)` → 0.
    18. As A, `basket_write` → `42501`.
    19. As A, `basket_due` → `42501`.
    20. As anon, `basket_due(T1, array['chicken thighs','bell peppers','eggs'], 10, '70100002')` → 3 rows.
    21. The same for `'70100001'` → 1 (`bell peppers`).
    22. After `basket_write(T1, '70100001', '[]', array['bell peppers'])` → 0 rows.
    23. With that miss moved to `PT - 3` by the superuser → 1 row again.
    24. A wrong token → 0 rows.
    25. `max_rows = 61` → 0 rows.
    26. 201 foods → 0 rows.
    27. With `only_loc` null: ≤ 10 distinct stores, all of them households' stores.
    28. With HX `trusted = true`, `only_loc` null includes `'70100002'`.
    29. With today's `kroger_global_calls.calls` set to 100: `basket_spend(T1, 40)` → true.
    30. … `calls` = 140, and `untrusted_calls` unchanged.
    31. With `calls` = 5990 → false.
    32. … still 5990.
    33. A wrong token → false.
    34. `n = 61` → false.
    35. As A, `store_sales(HA)` → 2 rows.
    36. As B, `store_sales(HB)` → the same 2 UPCs.
    37. A row the superuser writes for `'70100002'` is not in A's `store_sales(HA)`.
    38. As A, `store_sales(HB)` → `throws_ok(…, 'not_member')`.
    39. As anon, `store_sales(HA)` → `42501`.
    40. With HB's store null, as B → 0 rows.
    41. **History.** UPC `'0000000000777'` at `'70100001'` (food `'ground turkey'`), with rows at:
        - AW−28: regular 299;
        - AW−21: 289;
        - AW−14: two days, 299 and 299 with promo 199;
        - AW−7: 279;
        - 70 days before AW: 150;
        - today: 299, promo 199.

        As A, its `history` = `array[299,289,199,279]`.
    42. A `'tofu'` row only in week AW−7 is not returned (rows are only from week AW).
    43. `ad_week_start('2026-11-26') = '2026-11-25'`, `('2026-11-25') = '2026-11-25'` and `('2026-11-24') = '2026-11-18'` (one `ok`).
    44. `ad_week_start`, `basket_week`, `cron_run_ok`, `cron_call` and `basket_tick` are not executable by anon, authenticated or public.
    45. All ten new functions have `search_path=""` in `proconfig`; all except `ad_week_start` and `basket_week` are `prosecdef`.
    46. With vault lacking `app_url`: `lives_ok('select public.cron_call(''basket'', ''/api/cron/basket'')')` and no new `cron_tokens` row.
    47. With `app_url` = `'http://127.0.0.1:9'` created in this transaction: `cron_call('basket', '/api/cron/basket')` adds one unclaimed token expiring within 10 minutes, and `net.http_request_queue`'s newest row has url `'http://127.0.0.1:9/api/cron/basket'` and `headers->>'authorization' ~ '^Bearer [0-9a-f]{64}$'` (one `ok`). It is rolled back with everything else.
    48. `vault.secrets` has no row named `cron_secret`.
    49. `cron.job` has exactly the three `basket-%` jobs with the schedules above.
    50. `pg_extension` has `pg_cron` and `pg_net`.
- [ ] **Step 2: Migration and seed.**
  - Write both files.
  - **Controller:**
    - apply 0023 to the **shared local DB** by hand, twice (the second run is a no-op), with `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0023_store_sales.sql`;
    - run `supabase/seed.sql` the same way;
    - insert the version row.
  - Then the implementer runs `npx supabase test db`. Expected: PASS, 389 tests. If an extension fails to install locally, stop and tell the controller.
- [ ] **Step 3: Types and checks.** Edit `lib/db/types.ts` by hand, then run the four checks.
- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0023_store_sales.sql supabase/seed.sql supabase/tests/rls_test.sql lib/db/types.ts
git commit -m "feat(db): weekly store prices behind a single-use token per tick, readable only as your own store's sales (0023)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 2: The basket, Kroger errors with a status, the fake sale store — review tier: **batched** (with Task 3)

**Files:**
- Create: `lib/sales/basket.ts`, `tests/unit/basket.test.ts`, `tests/unit/kroger-http.test.ts`, `tests/fixtures/kroger/products-sale-chicken-thighs.json`, `products-sale-bell-peppers.json`, `products-sale-penne.json`
- Modify: `lib/kroger/http.ts`, `lib/kroger/matches.ts` (only `export` on `mapLimit`), `lib/kroger/fake.ts`, `lib/kroger/products.ts` (pass `locationId` to the fake)
- Test: `tests/unit/kroger-products.test.ts` (new cases only)

**Interfaces:**
```ts
// lib/sales/basket.ts (pure)
export interface BasketFood {
  food: string;      // lower case, as a list names it; what is stored and shown
  term: string;      // what Fred Meyer is searched for
  role: Role;
  match?: string;    // the words a product's name must have; default `food` (P6)
  avoid?: string[];  // a product whose name has any of these words is never kept
}
export const BASKET: readonly BasketFood[];
export function basketEntry(food: string): BasketFood | undefined;
/** The basket's role for a food; a food no longer in the basket reads as 'pantry'. */
export function roleOf(food: string): Role;

// lib/kroger/http.ts
export class KrogerHttpError extends Error { readonly status: number }   // message stays `kroger ${path} ${status}`
// lib/kroger/matches.ts
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]>;
// lib/kroger/fake.ts
export const FAKE_SALE_STORE = '70100112';
export const fakeProductsResponse = (term: string, locationId?: string): unknown;
```
- **Basket contents:** 110–130 entries, written by hand from this outline (no generated or fetched list).
  - **meat / fish:** chicken thighs, chicken breasts, whole chicken, chicken drumsticks, ground beef, beef chuck roast (term "chuck roast", match "chuck roast"), stew beef, steak (term "sirloin steak", match "sirloin"), ground turkey, pork chops, pork shoulder, pork tenderloin, bacon, italian sausage, chicken sausage, ham, salmon, cod, tilapia, shrimp.
  - **veg_protein:** tofu; black beans (term "canned black beans"); kidney beans; chickpeas; white beans (term and match "cannellini beans"); pinto beans; lentils.
  - **produce:** onions (term "yellow onions"), red onions, garlic, potatoes (term "russet potatoes"), sweet potatoes, carrots, celery, bell peppers, broccoli, broccolini, cauliflower, zucchini, cucumbers, tomatoes (term "roma tomatoes"), cherry tomatoes, spinach, kale, romaine lettuce (match "romaine"), cabbage, mushrooms, green beans, asparagus, corn (term "sweet corn"), avocados, lemons, limes, cilantro, parsley, ginger, jalapenos, butternut squash, eggplant, green onions, apples, bananas, oranges, grapes, strawberries, blueberries, brussels sprouts.
  - **dairy:** milk, butter, eggs, cheddar cheese, shredded cheese (term "shredded mexican cheese", match "shredded cheese"), mozzarella, parmesan, feta, cream cheese, sour cream, plain yogurt (match "yogurt"), greek yogurt, heavy cream, half and half, cottage cheese.
  - **bakery:** bread (term "sandwich bread"), flour tortillas, corn tortillas, hamburger buns.
  - **frozen:** frozen peas (match "peas"), frozen broccoli (match "broccoli"), frozen corn (match "corn"), frozen berries (match "berries"), chicken nuggets, frozen pizza (match "pizza").
  - **pantry:** pasta (term "penne pasta"), spaghetti, rice (term "long grain white rice"), brown rice, quinoa, canned tomatoes (term "diced tomatoes", match "tomatoes"), tomato sauce, tomato paste, chicken broth, vegetable broth, coconut milk, peanut butter, olive oil, flour, sugar, oats (term "rolled oats", match "oats"), cereal, salsa, pasta sauce (term "marinara sauce", match "sauce"), soy sauce, canned tuna (match "tuna"), canned corn (match "corn"), mac and cheese (match "macaroni cheese"), crackers, tortilla chips, applesauce.
  - **`avoid`, at least:**

    | Food | `avoid` words |
    |---|---|
    | milk | chocolate, coconut, almond, oat, soy, condensed, evaporated, powdered |
    | butter | peanut, almond, apple, cookie, cookies, cracker, crackers, popcorn, spray, cups |
    | eggs | noodles, roll, rolls, nog, substitute |
    | rice | krispies, cake, cakes, pudding, noodles, vinegar, mix |
    | apples | juice, sauce, chips, cider, pie |
    | oranges | juice, chicken, marmalade, soda |
    | lemons | juice, lemonade, pepper, curd |
    | limes | juice, chips |
    | garlic | bread, powder, salt, sauce, knots, toast |
    | ginger | ale, snaps, beer, dressing, cookies |
    | corn (all three) | chips, flakes, starch, dog, dogs, muffin, syrup, tortillas |
    | ham | sandwich, salad |
    | bacon | bits, salad, dressing, crumbles, flavored |
    | salmon | burger, burgers, jerky, dip |
    | cheddar cheese | crackers, sauce, soup, puffs, popcorn |
    | peanut butter | cups, crackers, cookies, filled, pretzels |
    | coconut milk | beverage |
- **`KrogerHttpError`:** `krogerGet` throws it for every non-200 answer, with `status`. The message is unchanged.
- **The fake sale store.** When `locationId === FAKE_SALE_STORE`, `fakeProductsResponse` first checks `SALE_BY_KEYWORD`:
  - `'chicken thigh'` → UPC `0020000000101`, "Heritage Farm Boneless Skinless Chicken Thighs", `size "1 lb"`, `soldBy "WEIGHT"`, `price { regular: 3.99, promo: 2.99 }`;
  - `'bell pepper'` → UPC `0000000004065`, "Green Bell Pepper", `size "each"`, `regular 1.29, promo 0.79`;
  - `'penne'` → UPC `0001111085001`, "Kroger Penne Pasta", `size "16 oz"`, `regular 1.99, promo 1.89` (5% off: **not** a real sale).

  Otherwise it behaves exactly as today, for every location. The files copy the shape of `products-chicken-thighs.json` with no images, and `inventory.stockLevel` is `HIGH`.

  The live milk fixture (whole milk 2.99 → 2.49) also counts at the sale store, so the fake has **three** real sales: chicken thighs, bell peppers and milk (P20).

- [ ] **Step 1: Failing tests.**
  - **`basket.test.ts`:**
    - 110 ≤ length ≤ 130;
    - `food` unique, lower case, 1–60 characters, non-empty `foodKey`;
    - `term` 2–80 characters;
    - roles live, and each of meat+fish, produce, dairy and pantry has ≥ 10 entries;
    - `'chicken thighs'`, `'bell peppers'`, `'eggs'`, `'black beans'`, `'milk'` and `'pasta'` are present;
    - `basketEntry('pasta')!.term === 'penne pasta'`; `roleOf('zzz') === 'pantry'`; `roleOf('tofu') === 'veg_protein'`;
    - every food named in the `avoid` table has those words.
  - **`kroger-products.test.ts`:**
    - `toCandidates(fakeProductsResponse('chicken thighs', FAKE_SALE_STORE).data, 'chicken thighs')` → one relevant candidate, 399/299;
    - the same at `'70100390'` and with no location equals today's fixture;
    - `fakeProductsResponse('bell pepper', '70100390')` is the empty fixture;
    - `toCandidates(fakeProductsResponse('black beans').data, 'black beans')` marks "Simple Truth Organic Black Beans" relevant (the match is the food, not the term "canned black beans").
  - **`kroger-http.test.ts`:** a stubbed `fetch` answering 429 → `krogerGet` rejects with a `KrogerHttpError`, `status` 429, message `'kroger /products 429'`.
- [ ] **Step 2:** `npx vitest run tests/unit/basket.test.ts tests/unit/kroger-products.test.ts tests/unit/kroger-http.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/sales/basket.ts lib/kroger tests/unit/basket.test.ts tests/unit/kroger-products.test.ts tests/unit/kroger-http.test.ts tests/fixtures/kroger
git commit -m "feat: the weekly basket of common foods, Kroger errors with their status, a fake store with sales" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 3: The weekly check, end to end — review tier: **full**

**Files:**
- Create: `lib/db/anon.ts`, `lib/sales/refresh.ts`, `app/api/cron/basket/route.ts`, `e2e/helpers/sales.ts`, `e2e/basket-check.spec.ts`, `tests/unit/basket-refresh.test.ts`, `tests/unit/cron-basket-route.test.ts`, `tests/unit/sales-guard.test.ts`
- Modify:
  - **`scripts/e2e-local.sh`:** after the local-URL guard and before Playwright, add
    `DB_URL="$(echo "$status" | grep '^DB_URL=' | cut -d'"' -f2)"`
    and
    `psql "$DB_URL" -v ON_ERROR_STOP=1 -c "delete from public.store_basket_prices where location_id in ('70100112','70199999'); delete from public.basket_misses where location_id in ('70100112','70199999');"`.
    The fake stores' history never piles up on the shared stack (P12). No `CRON_SECRET`.
  - **`.github/workflows/ci.yml`**, e2e job: a step after "Start local Supabase", "Load the test-only seed", running `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -v ON_ERROR_STOP=1 -f supabase/seed.sql`. It is idempotent. No new env.

**Interfaces:**
- Consumes: Task 1's functions; Task 2's `BASKET`, `basketEntry`, `KrogerHttpError`, `mapLimit`; `searchProducts`, `toCandidates`, `isKrogerConfigured`, `words`.
- Produces:
  ```ts
  // lib/db/anon.ts  (server-only)
  /** The publishable key with no cookies and no session (role anon). Only for the cron functions. */
  export function createAnonClient(): SupabaseClient<Database>;   // persistSession: false, autoRefreshToken: false

  // lib/sales/refresh.ts  (server-only)
  export const BATCH = 40;
  export const PARALLEL = 6;
  export const MAX_PER_FOOD = 5;
  export const STOP_AFTER_FAILURES = 3;
  export const STOP_STATUSES: ReadonlySet<number>;   // 401, 403, 408, 409, 425, 429
  export const MISS_STATUSES: ReadonlySet<number>;   // 400, 404
  export type RefreshStop = 'done' | 'backoff' | 'limit' | 'none_due' | 'not_configured';
  export interface RefreshResult { looked: number; wrote: number; missed: number; failed: number; stopped: RefreshStop }
  export async function refreshBasket(
    sb: SupabaseClient<Database>, token: string,
    o?: { only?: string; search?: typeof searchProducts },
  ): Promise<RefreshResult>;
  /** A candidate kept for a food: relevant to entry.match ?? entry.food, in stock, and no `avoid` word in its name. */
  export function keeps(entry: BasketFood, c: Candidate): boolean;

  // app/api/cron/basket/route.ts
  export const maxDuration = 60;
  export async function POST(req: Request): Promise<Response>;
  //   401 { error: 'unauthorized' }  header not /^Bearer [0-9a-f]{64}$/ (no DB call), or cron_ok false
  //   400 { error: 'bad_request' }   body not {} / empty / { only: /^[A-Za-z0-9]{1,20}$/ }
  //   200 RefreshResult              500 { error: 'failed' }

  // e2e/helpers/sales.ts
  export const SALE_STORE = { id: "70100112", name: "Fred Meyer - Tacoma-Sprague" };
  /** rpc test_cron_token through a plain publishable-key client (seed-only function). */
  export async function mintToken(): Promise<string>;
  /** Sets the household's store through the member's own session (column grant from 0004). */
  export async function useStore(email: string, store: { id: string; name: string }): Promise<void>;
  /** POST /api/cron/basket for the sale store with a fresh token each call, until stopped === 'none_due' (at most 6 calls). */
  export async function runBasketCheck(request: APIRequestContext): Promise<{ stopped: string }>;
  export const PAID: string[];   // /api/recipes/search, /api/estimates, /api/kroger/match, /api/meals/draft, /api/plan/new-recipes
  ```
- **`refreshBasket`:**
  1. `isKrogerConfigured()` false → `not_configured`, no rpc.
  2. `rpc('basket_due', { token, foods: BASKET.map(f => f.food), max_rows: BATCH, only_loc: o.only ?? null })`. An error throws `Error('due ' + code)`. Slice to `BATCH`. None → `none_due`.
  3. `rpc('basket_spend', { token, n })`. False → `limit`, no lookup.
  4. `mapLimit(due, PARALLEL, …)`. Each pair, unless stopped:
     - `entry = basketEntry(food)!`;
     - candidates = `toCandidates(await search(entry.term, loc), entry.match ?? entry.food).filter((c) => keeps(entry, c)).slice(0, MAX_PER_FOOD)`;
     - none → `missed`; otherwise rows carry the **basket food**, never the term.
     - On a throw:
       - `KrogerHttpError` in `STOP_STATUSES` → `failed++` and stop (`backoff`);
       - in `MISS_STATUSES` → `missed`;
       - anything else → `failed++`, and at `STOP_AFTER_FAILURES` stop.

     A failed pair is neither written nor missed.
  5. Per store with rows or misses: one `rpc('basket_write', { token, loc, rows, missed })`. An error throws `Error('write ' + code)`.
  6. `console.info('basket check', { looked, wrote, missed, failed, stopped })`: counts only.
- **Route:**
  1. Header check, with no DB call on failure.
  2. Body parse.
  3. `const sb = createAnonClient()`, then `rpc('cron_ok', { token, job: 'basket' })`:
     - an error → 500;
     - false → 401.
  4. `refreshBasket(sb, token, { only })`.
  5. A throw → 500 with `console.error('basket check failed', e instanceof Error ? e.message : 'unknown')`. Messages are only `due …` / `write …` codes or `kroger /products NNN`.

  No env read, no cookies, no household. It never echoes the header.
- **`sales-guard.test.ts`** (grep, like `design-guard.test.ts`, over `app/`, `components/`, `lib/` excluding `lib/db/types.ts`):
  - only `app/api/cron/basket/route.ts` contains `'cron_ok'`;
  - only `lib/sales/refresh.ts` contains `basket_due`, `basket_spend` or `basket_write`;
  - only the route imports `@/lib/db/anon`;
  - `test_cron_token` appears only under `e2e/`, `supabase/seed.sql`, `lib/db/types.ts` and this test;
  - no file under `app/`, `components/` or `lib/` contains `CRON_SECRET` or `service_role`.

- [ ] **Step 1: Failing unit tests.**
  - **`basket-refresh.test.ts`** (`sb = { rpc: vi.fn() }`, injected `search`):
    - nothing due → `none_due`, no spend, no search;
    - spend refused → `limit`, no search, no write;
    - 3 due over 2 stores → 3 searches, 2 writes, each row's `food` is the basket food (`'pasta'`, never `'penne pasta'`);
    - 100 due → exactly 40 searches and `n: 40`;
    - no kept candidate → `missed`;
    - six kept candidates → five rows;
    - an out-of-stock candidate is dropped;
    - "Milk Chocolate Chips" never kept for milk;
    - "Kroger Black Beans" kept for black beans;
    - a 429, and separately a 403, on the first pair (one at a time) → `backoff`, no further search, nothing in `missed`;
    - a 404 → `missed`;
    - three 503s → `backoff`; two 503s and a success → `done`, `failed: 2`;
    - not configured → no rpc;
    - `only` sent as `only_loc`;
    - an rpc error's `message` never reaches `console`.
  - **`cron-basket-route.test.ts`** (`refreshBasket` and `createAnonClient` mocked; the client's `rpc('cron_ok')` mocked):
    - no header, `Bearer` + 63 hex, uppercase hex, or the token without `Bearer ` → 401 with **no** rpc;
    - `cron_ok` false → 401;
    - `cron_ok` error → 500;
    - true → 200 with the result, `refreshBasket` called once with the token;
    - `{ only: '70100112' }` passed through; `{ only: '../x' }` → 400;
    - a refresh throw → 500;
    - no response body or `console.*` call contains the token.
  - **`sales-guard.test.ts`** as above.
- [ ] **Step 2:** `npx vitest run tests/unit/basket-refresh.test.ts tests/unit/cron-basket-route.test.ts tests/unit/sales-guard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: The real chain** (`e2e/basket-check.spec.ts`; `serviceWorkers: "block"`; its own households; the controller has loaded `seed.sql` locally per Task 1):
  1. **The door is locked.**
     - `request.post('/api/cron/basket')` with no header → 401; `Bearer ` + 64 × `0` → 401.
     - A token from `mintToken()` used twice → 200 then 401.
     - `clientFor(email)`:
       - `.from('store_basket_prices').select('upc')` → an error;
       - `.rpc('basket_write', { token: '0'.repeat(64), loc: SALE_STORE.id, rows: [], missed: [] })` → an error (no execute for authenticated);
       - `.schema('net').from('http_request_queue').select('id')` → an error (P5).
  2. **One real run.** `createHousehold`, `useStore(email, SALE_STORE)`, then `runBasketCheck(request)` → `none_due`. Then `clientFor(email).rpc('store_sales', { h })` includes:
     - a `chicken thighs` row: `upc '0020000000101'`, `regular_cents 399`, `promo_cents 299`, `sold_by 'WEIGHT'`, `history []`;
     - a `bell peppers` row: `regular_cents 129`, `promo_cents 79`.

     This proves the camelCase rows reach `jsonb_to_recordset` intact.

  Run `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/basket-check.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit**

```bash
git add lib/db/anon.ts lib/sales/refresh.ts app/api/cron/basket/route.ts e2e/helpers/sales.ts e2e/basket-check.spec.ts scripts/e2e-local.sh .github/workflows/ci.yml tests/unit/basket-refresh.test.ts tests/unit/cron-basket-route.test.ts tests/unit/sales-guard.test.ts
git commit -m "feat: check the basket's prices each week, one single-use token per call, stopping on Kroger's first refusal" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

**Stage 1 gate:** CI green on this commit, including `e2e/basket-check.spec.ts`. Then Release Stage 1.

---

### Task 4: The sale rule and the words (pure) — review tier: **full**

**Files:**
- Create: `lib/domain/sales.ts`, `lib/sales/words.ts`, `tests/unit/sales.test.ts`, `tests/unit/sales-words.test.ts`
- Modify: `tests/unit/allergy-wording.test.ts` (add both files to `strict`)

**Interfaces:**
```ts
// lib/domain/sales.ts (pure)
export interface StoreRow {
  food: string; upc: string; name: string; sizeText: string; size: Quantity | null; soldBy: 'UNIT' | 'WEIGHT';
  regularCents: number; promoCents: number | null; seenOn: string; history: number[] /* oldest first */;
}
export interface Sale {
  food: string; row: StoreRow; saleCents: number; usualCents: number; offCents: number;
  thin: boolean /* fewer than MIN_WEEKS earlier weeks */; weeks: number;
  /** The product is not the kind this household buys (organic for a Prefer-organic household's organic-kind food, plain otherwise): named, never in dollars or the plan point. */
  kindMiss: boolean;
}
export const MIN_WEEKS = 4;
export function median(values: number[]): number;                        // half up; 0 for none
/** The Wednesday on or before this date (mirrors SQL ad_week_start). */
export function adWeekStart(ymd: string): string;
export function saleOf(row: StoreRow): Sale | null;                       // kindMiss false here
/** One sale per food, first-seen order (P7). */
export function bestForFood(rows: StoreRow[], organicFirst: (food: string) => boolean): Sale[];
/** groupIndex order, then larger offCents, then food; foods for which `last` is true go last, in the same order. */
export function orderSales(sales: Sale[], groupIndex: (food: string) => number, last?: (food: string) => boolean): Sale[];
```
```ts
// lib/sales/words.ts (pure)
export const SALES_COPY: {
  title: 'On sale this week'; see: 'See'; dinners: 'Dinners from the sales'; foods: 'What’s on sale';
  noDinners: 'None of your saved dinners use these. Tap a food to search with it.';
  rule: 'Only real sales: at least 10% under what it usually costs at your store. Tags that are there every week don’t count.';
  thin: 'New at your store: for the first few weeks a sale is compared with today’s regular price.';
  noStoreTitle: 'Pick your Fred Meyer first.'; noStoreBody: 'Sales are for one store. Choose yours in Household.'; openHousehold: 'Open Household';
  noneYetTitle: 'No prices for your store yet.'; noneYetBody: 'We check every Wednesday morning. Come back after the next one.';
  nothingTitle: 'Nothing is really on sale this week.'; nothingBody: 'Tags that are there every week don’t count.';
  loadFailed: 'We couldn’t load the sales. Try again.'; tryAgain: 'Try again';
  thisWeek: 'This week'; usually: 'Usually'; yourDinners: 'Your dinners that use it'; byPound: 'sold by the pound';
};
export function priceText(cents: number): string;                         // 199 → "$1.99", 300 → "$3.00"
export function priceWords(sale: Sale): { now: string; usual: string; per: 'a lb' | 'each' | null };
export function knowWords(sale: Sale): string;
export function aboutWords(cents: number): string | null;                 // null under 50¢
export function savesWords(s: { cents: number; foods: string[] }): { strong: string; rest: string; joiner: ' · ' | ' ' } | null;
/** The sheet's line for one food in one dinner. */
export function familyWords(p: { cents: number; amount: number; weight: boolean }): { strong: string | null; rest: string };
export function salesLine(sales: Sale[]): string | null;
export function foodsCount(n: number): string;
export function showAll(n: number): string;
export function storeLine(locationName: string | null, checkedOn: string, today: string): string;
export function staleLine(checkedOn: string): string;
export function offlineLine(checkedOn: string, today: string): string;
export function searchLabel(food: string): string;
export function searchNoteFor(day: Day): string;
export function onSaleLine(foods: string[]): { strong: string; rest: string } | null;
export function capital(food: string): string;
```
- **`saleOf`** (integers only):
  - null unless `0 < promoCents < regularCents`;
  - `history.length ≥ MIN_WEEKS` → `usual = median(history)`, `thin: false`; else `usual = regularCents`, `thin: true`;
  - a sale iff `promoCents * 10 <= usual * 9`;
  - **`offCents = min(usual, regularCents) − promoCents`** (P25); `saleCents = promoCents`; `weeks = history.length`.
- **`bestForFood`** (P7). For each food, its sales are split by kind:
  - the preferred kind is organic when `organicFirst(food)`, otherwise plain (`!isOrganic`);
  - if the preferred kind has any sale, the best of those stands, with `kindMiss: false`;
  - otherwise the best of all stands, with `kindMiss: true`;
  - "best" means: full history (`!thin`) first, then the larger share off (`a.offCents * b.usualCents > b.offCents * a.usualCents`), then the lower `saleCents`, then the name.
- **Words:**
  - `knowWords`:
    - not thin → "Usual price is the middle of what it cost over the last {weeks} weeks at your store.";
    - thin with `weeks ≥ 1` → "We’ve watched this for {weeks} week|weeks, so for now it’s compared with today’s regular price.";
    - `weeks === 0` → "This is the first week we’ve watched this, so for now it’s compared with today’s regular price."
  - `aboutWords`:
    - `cents ≥ 100` → `Saves about $${Math.round(cents / 100)}`;
    - otherwise `r = Math.round(cents / 5) * 5`; `r ≥ 100` → "Saves about $1";
    - `cents ≥ 50` → `Saves about ${r}¢`;
    - else null.
  - `savesWords`:
    - an amount → `{ strong: aboutWords, rest: foods.join(', '), joiner: ' · ' }`;
    - under 50¢ with foods → `{ strong: 'On sale:', rest: foods.join(', '), joiner: ' ' }`;
    - no foods → null.
  - `priceWords`: `now = priceText(saleCents)`, `usual = priceText(usualCents)`, and `per` is `'a lb'` when sold by the pound, `'each'` for a size `{ amount: 1, kind: 'count' }`, else null.
  - `salesLine`: none → null; one → "On sale at Fred Meyer: eggs"; two → "On sale at Fred Meyer: a, b"; three or more → "On sale at Fred Meyer: a, b and {n − 2} more".
  - `foodsCount`: "1 food" / "{n} foods". `showAll(n)`: "Show all {n}". `searchLabel(food)`: "Search recipes with {food}". `searchNoteFor(day)`: "Opens {Day}’s search with it typed in." `capital`: first letter upper case.
  - `storeLine`:
    - It strips a leading `Fred Meyer -` / `Fred Meyer` from the name and gives "Fred Meyer · {place} · prices checked {when}". With no name: "Fred Meyer · prices checked {when}".
    - `when` is the weekday name when `checkedOn` is 0–6 days before `today`, else "Nov 18" (UTC month-day formatting, as `plan-words` does).
  - `staleLine`: "Prices were last checked {Nov 18}. They may have changed."
  - `offlineLine`: "You’re offline. These are the prices from {when}." `when` is as in `storeLine`.
  - `onSaleLine`: `{ strong: 'On sale:', rest }`, where `rest` is the first three foods joined by ", ", plus "…" when there are more; null for none.
  - `familyWords`: `rest` is `weight ? '${amount} lb for your family' : '${amount} to buy for your family'`. Pounds print with one decimal, dropping ".0", so `2.4` → "2.4 lb" and `3` → "3 lb". `strong` is `aboutWords(cents)`.

- [ ] **Step 1: Failing tests.**

```ts
const row = (o: Partial<StoreRow>): StoreRow => ({ food: 'chicken thighs', upc: '0020000000101', name: 'Chicken thighs', sizeText: '1 lb',
  size: null, soldBy: 'WEIGHT', regularCents: 299, promoCents: 199, seenOn: '2026-12-02', history: [299, 299, 279, 299], ...o });
it.each([
  ['a real sale against four weeks', row({}), { usualCents: 299, saleCents: 199, offCents: 100, thin: false, weeks: 4 }],
  ['the same promo every week is not a sale', row({ history: [199, 199, 199, 199] }), null],
  ['on sale most weeks: the usual price is the sale price', row({ history: [199, 199, 299, 199] }), null],
  ['exactly 10% under counts', row({ regularCents: 1000, promoCents: 900, history: [1000, 1000, 1000, 1000] }), { usualCents: 1000, offCents: 100 }],
  ['one cent short of 10% does not', row({ regularCents: 1000, promoCents: 901, history: [1000, 1000, 1000, 1000] }), null],
  ['no promo', row({ promoCents: null }), null],
  ['promo equal to regular', row({ promoCents: 299 }), null],
  ['promo above regular', row({ promoCents: 349 }), null],
  ['three earlier weeks: compared with today’s regular', row({ history: [199, 199, 199] }), { usualCents: 299, thin: true, weeks: 3 }],
  ['no history at all', row({ history: [] }), { usualCents: 299, thin: true, weeks: 0 }],
  ['thin and under 10% off regular', row({ promoCents: 279, history: [] }), null],
  ['regular went up, sale is the old price', row({ regularCents: 399, promoCents: 299, history: [299, 299, 299, 299] }), null],
  ['regular fell below the median: the saving is the tag’s', row({ regularCents: 349, promoCents: 299, history: [399, 399, 399, 399] }), { usualCents: 399, offCents: 50 }],
])('%s', (_n, r, want) => { const got = saleOf(r); want === null ? expect(got).toBeNull() : expect(got).toMatchObject(want); });
it('finds the middle', () => { expect(median([3, 1, 2])).toBe(2); expect(median([1, 2, 3, 4])).toBe(3); expect(median([5])).toBe(5); expect(median([])).toBe(0); });
it('knows the ad week', () => {
  expect(adWeekStart('2026-11-26')).toBe('2026-11-25'); expect(adWeekStart('2026-11-25')).toBe('2026-11-25'); expect(adWeekStart('2026-11-24')).toBe('2026-11-18');
});
it.each([[450, 'Saves about $5'], [449, 'Saves about $4'], [100, 'Saves about $1'], [98, 'Saves about $1'], [97, 'Saves about 95¢'],
  [77, 'Saves about 75¢'], [50, 'Saves about 50¢']])('%i → %s', (c, s) => expect(aboutWords(c)).toBe(s));
```

  Also write out these cases:
  - **`bestForFood`:**
    - two plain `'eggs'` products, both with full history, 20% and 33% off → the 33% one, even with fewer cents off;
    - a thin product off 100 against a full-history one off 60 → the full-history one;
    - **P7:** plain thighs at 299 with no promo, and organic thighs ("Simple Truth Organic Chicken Thighs") 799 → 599 with full history. `organicFirst = () => false` gives the organic one with `kindMiss: true`; `organicFirst = () => true` gives it with `kindMiss: false`;
    - organic-first with only a plain sale → `kindMiss: true`;
    - a food with no real sale is absent;
    - first-seen order is kept.
  - **`orderSales`:** group order, then cents, then name; with `last = (f) => f === 'eggs'`, eggs go last.
  - **`priceWords`:** by the pound, each, and `16 oz`; `priceText(300)`.
  - **`knowWords`:** all three forms, and "1 week".
  - **`familyWords`:** `{ cents: 240, amount: 2.4, weight: true }` → `{ strong: 'Saves about $2', rest: '2.4 lb for your family' }`; `{ cents: 20, amount: 2, weight: false }` → `{ strong: null, rest: '2 to buy for your family' }`.
  - **`savesWords`:** `{ cents: 30, foods: ['eggs'] }` → `{ strong: 'On sale:', rest: 'eggs', joiner: ' ' }`; `{ cents: 390, foods: ['chicken thighs','bell peppers'] }` → `{ strong: 'Saves about $4', rest: 'chicken thighs, bell peppers', joiner: ' · ' }`; no foods → null.
  - **`salesLine`** for 0, 1, 2, 3 and 11 sales.
  - **`storeLine`:**
    - `('Fred Meyer - Tacoma-Sprague', '2026-12-02', '2026-12-04')` → "Fred Meyer · Tacoma-Sprague · prices checked Wednesday";
    - 7 days old → "… prices checked Nov 25";
    - a null name → "Fred Meyer · prices checked Wednesday".
  - `staleLine('2026-11-18')` → "Prices were last checked Nov 18. They may have changed."; `offlineLine('2026-12-02', '2026-12-04')` → "You’re offline. These are the prices from Wednesday."; `searchNoteFor('wed')` → "Opens Wednesday’s search with it typed in."; `foodsCount(1)` → "1 food" and `(11)` → "11 foods"; `showAll(7)` → "Show all 7"; `onSaleLine([])` → null, and four foods → rest `'a, b, c…'`.
  - No `SALES_COPY` value matches `/\bsafe\b|nut-free|allergen-free|free of|no allergens/i`.
- [ ] **Step 2:** `npx vitest run tests/unit/sales.test.ts tests/unit/sales-words.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/sales.ts lib/sales/words.ts tests/unit/sales.test.ts tests/unit/sales-words.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: tell a real sale from a permanent tag, the right product for a food, and say it plainly" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 5: Reading your store's sales, and what a dinner really saves — review tier: **full**

**Files:**
- Create: `lib/db/queries/sales.ts`, `lib/sales/dinners.ts`, `tests/unit/sales-queries.test.ts`, `tests/unit/sales-dinners.test.ts`
- Modify:
  - `lib/domain/packages.ts`: export `POUND` and `packagesExact`; `packagesNeeded` becomes `clampCount(packagesExact(…))` with no behaviour change.
  - `lib/use-up/match.ts`: `sameFood` split out of `coversItem`, no behaviour change.
  - `tests/unit/allergy-wording.test.ts`: add `lib/sales/dinners.ts`.
- Test: `tests/unit/packages.test.ts` (new cases only); `tests/unit/use-up-match.test.ts` unchanged.

**Interfaces:**
```ts
// lib/domain/packages.ts
export const POUND: Quantity;
/** The exact packages (fractional) these parts need: packagesNeeded's sum before rounding; 0 when nothing counts. */
export function packagesExact(canonical: string, parts: Quantity[], size: Quantity | null): number;

// lib/use-up/match.ts
export function sameFood(food: string, item: { canonical: string; role: Role }): boolean;
// coversItem(food, item) === !NEVER_COVERED.has(item.role) && sameFood(food, item)

// lib/db/queries/sales.ts
export function parseStoreRows(raw: unknown): StoreRow[];
export async function listStoreSales(sb: Sb, householdId: string): Promise<StoreRow[]>;   // throws Error(code) on an rpc error

// lib/sales/dinners.ts (pure)
export const MAX_PACKAGES = 8;
/** A sale worth a line on a card, the week line or a plan point (P8): not a pantry basic, and at least 50¢ off. */
export function isHeadline(sale: Sale): boolean;
export interface Skip { alwaysHave: string[]; useUp: string[] }
export function skipFood(food: string, skip: Skip): boolean;
export interface SavingPart { food: string; cents: number; amount: number /* pounds or packages */; weight: boolean }
export interface Saving { cents: number; foods: string[]; parts: SavingPart[] }
export function mealSaving(o: { lines: ScaledLine[]; names: string[] /* mealLines(meal) */; sales: Sale[]; skip: Skip; current: boolean }): Saving;
export interface SaleDinner { row: MealRow; saving: Saving }
export function saleDinners(rows: MealRow[], people: Person[], sales: Sale[], skip: Skip, verdicts: Verdict[], current: boolean): SaleDinner[];
/** Search cards: headline sale foods these lines use (usesFoods; raw lines fine). */
export function saleFoodsIn(lines: string[], sales: Sale[]): string[];
/** Plan my week: headline, not kindMiss, not skipped. */
export function planSaleFoods(sales: Sale[], skip: Skip): string[];
export function organicFirstFor(preferOrganic: boolean): (food: string) => boolean;   // p && ORGANIC_ROLES.has(roleOf(food))
```
- **`skipFood(food, skip)`** is true when either of these holds:
  - `foodKey(food)` equals the `foodKey` of an always-have food;
  - a use-up food covers it (`foodKey` equal, or `coversItem(u, { canonical: food, role: roleOf(food) })`).
- **`mealSaving`** (P2, P21, P23):
  1. `foods` = `usesFoods(names, sales.map(s => s.food))` minus `skipFood`, in sales order.
  2. Group `lines` by `normFood(canonical)`. Each group keeps its role and its `qty` parts.
  3. For each group, take the first sale `s` with `sameFood(s.food, { canonical, role })`. **No dollars** when any of these holds:
     - there is no such sale;
     - `!current`;
     - `skipFood(s.food)`;
     - `alwaysHave.map(normFood)` has `normFood(canonical)` (the list's own rule, P23);
     - `s.kindMiss`;
     - `isBasic(canonical) || isBasic(s.food)`;
     - **by the pound:** `pounds = packagesExact(canonical, parts, POUND)` is 0;
     - **by the package:** `exact = packagesExact(canonical, parts, s.row.size)` is under 0.5, or `packagesNeeded(…)` is over `MAX_PACKAGES`.
  4. Otherwise:
     - by the pound, the part is `{ cents: Math.round(pounds * s.offCents), amount: Math.round(pounds * 10) / 10, weight: true }`;
     - by the package, `count = packagesNeeded(canonical, parts, s.row.size)` and the part is `{ cents: count * s.offCents, amount: count, weight: false }`.

     A strict food missing from `foods` is added.
  5. `cents` is the sum.
- **`saleDinners`:**
  - Drop rows with no ingredients, and retired rows. Allergen dinners stay.
  - For each: `meal = toMeal(row)`, `lines = scaleMeal(meal, people)`, `names = mealLines(meal)`. Keep it when `foods` is non-empty.
  - Order by `cents` desc, then `foods.length` desc, then `orderFavorites` order.

- [ ] **Step 1: Failing tests.**
  - **`packages.test.ts`:** `packagesExact('milk', [{ amount: 59, kind: 'volume', base: 'ml' }], <64 fl oz>)` ≈ 0.031; `packagesExact('garlic', [{ amount: 2, kind: 'count', base: 'each', countUnit: 'cloves' }], <1 each>)` = 0; `packagesNeeded` of the same is still 1.
  - **`sales-queries.test.ts`:**
    - bad UPC, `regular_cents 0` and `sold_by 'BOX'` rows dropped;
    - a bad size → null; `history: null` → `[]`;
    - an rpc error throws its `code`;
    - the call is `rpc('store_sales', { h })`.
  - **`sales-dinners.test.ts`.** The sales are:
    - `thighs`: WEIGHT, 299 → 199, four weeks of 299, off 100;
    - `peppers`: size `{1 count each}`, 149 → 99, thin, off 50;
    - `milk`: 64 fl oz, 349 → 249, off 100;
    - `oil`: "olive oil", 16.9 fl oz, 899 → 699, off 200;
    - `pasta`: 16 oz, 199 → 149, off 50;
    - `beans`: "black beans", 15 oz, 129 → 99, off 30;
    - `garlic`: each, 69 → 49.

    The cases:

```ts
const lb = (n: number): Quantity => ({ amount: n * 453.59237, kind: 'mass', base: 'g' });
const each = (n: number): Quantity => ({ amount: n, kind: 'count', base: 'each' });
const lines: ScaledLine[] = [
  { canonical: 'chicken thighs', qty: lb(2.4), role: 'meat', sources: ['J'] },
  { canonical: 'bell pepper', qty: each(3), role: 'produce', sources: ['J'] },
  { canonical: 'chicken broth', qty: { amount: 946, kind: 'volume', base: 'ml' }, role: 'pantry', sources: ['J'] },
];
const none: Skip = { alwaysHave: [], useUp: [] };
it('exact pounds, whole items, and broth is not thighs', () => {
  expect(mealSaving({ lines, names: ['chicken thighs', 'bell pepper', 'chicken broth'], sales: [thighs, peppers], skip: none, current: true }))
    .toEqual({ cents: 390, foods: ['chicken thighs', 'bell peppers'], parts: [
      { food: 'chicken thighs', cents: 240, amount: 2.4, weight: true }, { food: 'bell peppers', cents: 150, amount: 3, weight: false }] });
});
```

    Also write out these cases:
    - **A spoonful never saves.** 2 tbsp olive oil → `{ cents: 0, foods: ['olive oil'], parts: [] }` (a basic). ¼ cup milk → named, 0 cents. 2 cloves garlic → named, 0 cents.
    - **Real amounts.** 12 oz pasta → one part, `amount 1, cents 50`. `{ amount: 2, kind: 'count', base: 'each', countUnit: 'can' }` black beans → `amount 2, cents 60`.
    - **A misread size.** A product sized 1.5 oz against 1 lb needed → named, 0 cents (over 8 packages).
    - **Not current** → every food named, 0 cents.
    - **Using up / always have.** Using up "bell peppers" → `{ cents: 240, foods: ['chicken thighs'] }`. `alwaysHave: ['Chicken Thighs']` → thighs neither named nor counted (both rules).
    - **Strict only for dollars.** "coconut milk" never saves on `milk`. A generous-only `'red bell pepper'` → named, 0 cents. `thighs` with `kindMiss` → named, 0 cents.
    - **`saleDinners`** over `MealRow` literals of `jambalaya`, `pilaf` and `ratatouille` with `familyOfFive`: jambalaya before ratatouille; pilaf absent; a retired jambalaya dropped; the vegetarian swap never removes the thighs others eat.
    - **`saleFoodsIn`:** `(['1 lb boneless chicken thighs', '2 cups chicken broth'], [thighs])` → `['chicken thighs']`; `(['3 cloves garlic'], [garlicSale])` → `[]` (off 20¢, not headline); `(['2 tbsp olive oil'], [oil])` → `[]` (a basic).
    - **`planSaleFoods`** drops a `kindMiss` sale, a skipped food, a basic and an under-50¢ sale.
    - **`organicFirstFor`** for the three cases.
    - **`sameFood`:** `('chicken thighs', { canonical: 'boneless skinless chicken thighs', role: 'meat' })` true; `('pasta', { canonical: 'pasta', role: 'pantry' })` true; `('milk', { canonical: 'coconut milk', role: 'pantry' })` false.
- [ ] **Step 2:** `npx vitest run tests/unit/packages.test.ts tests/unit/sales-queries.test.ts tests/unit/sales-dinners.test.ts tests/unit/use-up-match.test.ts`. Expected: the new cases FAIL, and use-up passes.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/packages.ts lib/db/queries/sales.ts lib/sales/dinners.ts lib/use-up/match.ts tests/unit/packages.test.ts tests/unit/sales-queries.test.ts tests/unit/sales-dinners.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: what a saved dinner really saves: exact amounts, never a spoonful's worth" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 6: One sales read, the offline copy, the line on This week — review tier: **batched** (with Task 8)

**Files:**
- Create: `lib/sales/view.ts`, `lib/sales/cache.ts`, `components/sales/useStoreSales.ts`, `components/sales/SalesLine.tsx`, `tests/unit/sales-view.test.ts`, `tests/unit/sales-line.test.tsx`
- Modify:
  - `components/WeekScreen.tsx`: `<SalesLine household={household} people={data?.people ?? null} />` right after `<UseUpLine …/>`.
  - `components/BottomNav.tsx`: hidden on `/week/sales`.
  - `lib/signout.ts`: `/^basket:sales:/` joins `OWN_KEYS`.
  - `tests/unit/signout.test.ts`: one case.
  - `tests/unit/allergy-wording.test.ts`: add `lib/sales/view.ts`, `lib/sales/cache.ts` and `sourceFiles('components/sales')`.

**Interfaces:**
```ts
// lib/sales/cache.ts
export const salesKey = (householdId: string): string => `basket:sales:${householdId}`;
export interface CachedSales { locationId: string; rows: StoreRow[] }
export function saveSales(householdId: string, value: CachedSales): void;
export function loadSales(householdId: string): CachedSales | null;      // parseStoreRows on the way back

// lib/sales/view.ts (pure)
export type SalesState = 'no_store' | 'loading' | 'none_yet' | 'nothing' | 'ready' | 'error';
export interface SalesView {
  state: SalesState; sales: Sale[]; rows: StoreRow[]; checkedOn: string | null;
  /** The newest prices are from this ad week (or later): only then are there "sales" anywhere but this screen (P3). */
  current: boolean;
  thin: boolean; offline: boolean;
}
export function salesView(o: {
  locationId: string | null; rows: StoreRow[] | null; failed: boolean; offline: boolean; cached: CachedSales | null;
  today: string; organicFirst: (food: string) => boolean; allergic?: (food: string) => boolean;
}): SalesView;
export function groupIndexOf(food: string): number;
/** For people: a food that is one of their allergies (findFlags on the food name). */
export function allergicTo(people: Person[] | null): (food: string) => boolean;

// components/sales/useStoreSales.ts
export function useStoreSales(household: Household, people?: Person[] | null): SalesView & { reload(): void };
// components/sales/SalesLine.tsx
export function SalesLine({ household, people }: { household: Household; people: Person[] | null }): ReactElement | null;
```
- **`salesView`:**
  - `no_store` when there is no store, and no request is made.
  - `loading` while unanswered.
  - Failed:
    - offline with a cache for the same store → the cached view with `offline: true`;
    - otherwise `error`.
  - `[]` → `none_yet`.
  - Otherwise `sales = orderSales(bestForFood(rows, organicFirst), groupIndexOf, allergic)`. None → `nothing`; else `ready`.
  - `checkedOn` = the latest `seenOn`.
  - **`current = adWeekStart(checkedOn) >= adWeekStart(today)`.** `STALE_DAYS` is gone; "stale" means `!current`.
  - **`thin` = `ready` and any sale is thin** (P15).
- **`SalesLine`** renders only when all of these hold: `ready`, `current`, and at least one `isHeadline` sale. It then shows `salesLine(headline sales)`, `data-testid="sales-line"`, styled like `UseUpLine`, with a `Link` "See" (`aria-label="See what’s on sale"`) to `/week/sales`. Otherwise it renders nothing, and it never blocks or errors the week.

- [ ] **Step 1: Failing tests.**
  - **`sales-view.test.ts`:**
    - `no_store`; `loading`; `error`;
    - offline with a same-store cache (and with another store's cache → `error`);
    - `none_yet`; `nothing`;
    - `ready` in the live group order, with an allergen food last;
    - **current:**
      - Wednesday `2026-12-02` 00:30 with rows from `2026-11-25` → `current: false`;
      - Thursday with Wednesday's rows → true;
      - a pinned Sunday `2026-11-29` with rows from Wednesday `2026-12-02` → true ("or later");
      - rows 15 days old → false;
    - `thin` true when one of two sales is thin.
  - **`sales-line.test.tsx`:**
    - `ready`, `current` and 11 headline sales → "On sale at Fred Meyer: a, b and 9 more" and the link;
    - not current → empty; only garlic and olive oil on sale → empty;
    - `none_yet`, `nothing`, `error` and `no_store` → empty.
  - **`signout.test.ts`:** `basket:sales:h1` removed.
- [ ] **Step 2:** `npx vitest run tests/unit/sales-view.test.ts tests/unit/sales-line.test.tsx tests/unit/signout.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/sales/view.ts lib/sales/cache.ts components/sales/useStoreSales.ts components/sales/SalesLine.tsx components/WeekScreen.tsx components/BottomNav.tsx lib/signout.ts tests/unit/sales-view.test.ts tests/unit/sales-line.test.tsx tests/unit/signout.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: one line on This week when something is really on sale this week" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: Lift Use it up's tile grid into `DinnerTiles` — review tier: **batched** (with Task 8), its own commit (P14)

**Files:**
- Create: `components/DinnerTiles.tsx`
- Modify: `components/use-up/UseUpDinners.tsx` (a thin wrapper; same test ids, sentences and behaviour)
- Test: `tests/unit/use-up-screen.test.tsx` runs unchanged.

**Interfaces:**
```ts
export function DinnerTiles(props: {
  dinners: { row: MealRow; line: ReactNode }[]; itemTestId: string; toastTestId: string; anywayLabel: string;
  photos: Record<string, string | null>; people: Person[]; verdicts: Verdict[]; dinnerDates: Dinner[]; today: string;
  nextNight: Day | null; offline: boolean; plan: (row: MealRow, acknowledged?: string) => Promise<PlanShow>;
}): ReactElement;
```
The body is `UseUpDinners`' grid, toast and warning, moved without change. `UseUpDinners` passes `line` = its `use-up-uses` span, plus `itemTestId="use-up-dinner"`, `toastTestId="use-up-plan"` and `anywayLabel={USE_UP_COPY.anyway}`.

- [ ] **Step 1:** Move the code.
- [ ] **Step 2:** `npx vitest run tests/unit/use-up-screen.test.tsx tests/unit/use-up-hook.test.tsx`. Expected: PASS, with no assertion changed. Then the four checks and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/use-it-up.spec.ts`. Expected: PASS.
- [ ] **Step 3: Commit**

```bash
git add components/DinnerTiles.tsx components/use-up/UseUpDinners.tsx
git commit -m "refactor: share Use it up's dinner tiles as DinnerTiles (no behaviour change)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: On sale this week — the screen and a food's sheet — review tier: **full**

**Files:**
- Create: `components/sales/useSalesScreen.ts`, `components/sales/SalesScreen.tsx`, `components/sales/SaleRow.tsx`, `components/sales/SaleSheet.tsx`, `app/(app)/week/sales/page.tsx`, `tests/unit/sales-screen.test.tsx`

**Interfaces:**
- Consumes: `DinnerTiles` (Task 7); `useStoreSales`, `allergicTo` (Task 6); `saleDinners`, `Skip` (Task 5); words (Task 4); `planDinner`, `nextOpen`, `searchHref`, `USE_UP_COPY`, `noOpenLine`; `dayNote`; `FlagLines`, `flagsOf`; the reads `useUseUp` uses; `listAlwaysHave`, `listUseUp`.
- Produces:
  ```ts
  export interface SalesScreenData {
    view: SalesView & { reload(): void };
    dinners: SaleDinner[] | null; photos: Record<string, string | null>;
    people: Person[]; verdicts: Verdict[]; dinnerDates: Dinner[]; today: string; slot: string;
    nextNight: Day | null; everyNightPlanned: boolean; locationName: string | null;
    plan(row: MealRow, acknowledged?: string): Promise<PlanShow>;
  }
  export function useSalesScreen(household: Household): SalesScreenData;
  export function SalesScreen({ household }: { household: Household }): ReactElement;
  export function SaleRow({ sale, onOpen }: { sale: Sale; onOpen: () => void }): ReactElement;
  export function SaleSheet(props: { sale: Sale; dinners: SaleDinner[]; people: Person[]; current: boolean; nextNight: Day | null; slot: string; onClose: () => void }): ReactElement;
  ```
- **The page:** as `/week/use-up` (`getMyHouseholdOnce`, redirect to `/onboarding`), `metadata = { title: 'On sale this week' }`.
- **`useSalesScreen`:**
  - The week comes from `useWeekData`, and the pool as `useUseUp` reads it. `useStoreSales(household, people)`.
  - `skip` = `{ alwaysHave, useUp }`. A failed read of either gives `[]`.
  - `dinners = saleDinners(pool.rows, people, view.sales, skip, verdicts, view.current)`.
  - `nextNight = nextOpen(...)` for display; `plan` calls `planDinner`.
  - It never mounts `useWeekList`.
- **`SalesScreen` (artboards 02, 03, 06):** `ScreenHeader title="On sale this week" back={{ href: "/week", label: "Back" }}`, then:
  - **Under the title** (`text-small text-ink-soft`):
    - `storeLine(…)`;
    - then, when they apply: `SALES_COPY.thin` (only when current); `staleLine(checkedOn)` (when not current); `offlineLine`.
  - **States** (artboard 06):
    - `no_store`: card, title, body, and a ghost `ButtonLink` "Open Household" to `/household`;
    - `none_yet` and `nothing`: title and body;
    - `error`: `ErrorBanner` with Try again → `view.reload`;
    - `loading`: `Loading label="Loading sales"` and `SkeletonLines lines={3} size="small"` under each heading.
  - **Dinners from the sales:**
    - `DinnerTiles` with `itemTestId="sale-dinner"`, `toastTestId="sales-plan"`, `anywayLabel={USE_UP_COPY.anyway}`.
    - Each tile's `line`:
      - `<span data-testid="sale-saves">`: `strong` + `joiner` + `rest` from `savesWords(saving)`, all `text-sale`, `strong` semibold;
      - then `<span data-testid="sale-note" className="block text-label text-ink-soft">{dayNote(toMeal(row), people, null, row.source_url)}</span>` when non-empty (P13: "Mom: kidney beans instead", "Everyone vegetarian").
    - When not current, `saving` has no cents, so the line names the foods with "On sale:".
    - 3 tiles, then a `quietLink`-styled button "Show all {n}".
    - "+" is off with no open night (the `noOpenLine` sentence) or offline.
    - `noDinners` when there are sales but no dinner; `SkeletonLines` while the pool loads.
  - **What’s on sale:** the heading with `foodsCount(n)` at the right; the rows under the live `GROUPS` titles in `view.sales` order; then `SALES_COPY.rule`.
- **`SaleRow`:**
  - A full-width `button`: `min-h-14`, `data-testid="sale-row"`, with an `aria-label` that reads the food, the price and "usually …".
  - On the left: `capital(food)` (body, semibold, ink), and under it `{name}{sizeText ? ' · ' + sizeText : ''}` (`text-label text-ink-soft line-clamp-2 break-words`).
  - The right column is fixed: `w-28 shrink-0 text-right`. It holds `{now}{per ? ' ' + per : ''}` (`text-small font-semibold text-sale`), then `usually {usual}` (`text-label text-ink-soft`).
  - Then `ChevronRight`.
- **`SaleSheet`** (artboard 04): `Sheet label="On sale" title={capital(food)}`.
  - **The product line:** `{name} · {WEIGHT ? byPound : sizeText}`.
  - **Two boxes:** "This week" (`bg-sale-tint`, `text-sale`) and "Usually" (`bg-sunk`, ink).
  - **`knowWords(sale)`.**
  - **"Your dinners that use it":** rows, not tiles, each with:
    - the name (body, semibold);
    - that food's `familyWords(part)`: `strong` in `text-sale` when present, then " · " and `rest`; nothing when there is no part;
    - **`dayNote(…)`** in `text-label text-ink-soft`;
    - **`<FlagLines flags={flagsOf(meal, people)} people={people} />`** (P13: an allergen dinner stays marked).

    Hidden when there is none. There is no "+" here (ruled).
  - **With an open night:** a `ghostButton` link with the `Search` icon and `searchLabel(food)` to `searchHref({ day: nextNight, slot, foods: [food] })`, then `searchNoteFor(nextNight)`.

- [ ] **Step 1: Failing tests** (`sales-screen.test.tsx`, jsdom, `useSalesScreen` mocked):
  - each state's sentences;
  - Try again calls `reload`;
  - "Loading sales";
  - ready with 4 dinners → 3 tiles, "Show all 4", then 4;
  - the first `sale-saves` is "Saves about $4 · chicken thighs, bell peppers";
  - the jambalaya tile's `sale-note` is "Mom: kidney beans instead";
  - the store line, the thin line, the rule line, "What’s on sale", "2 foods";
  - a "Chicken thighs" row with "$1.99 a lb" and "usually $2.99" opens the sheet: "This week", "Usually", the four-week sentence, "Saves about $2 · 2.4 lb for your family", "Mom: kidney beans instead", and the search link `href` `/week/add?day=wed&slot=dinner&q=chicken%20thighs`;
  - an allergen dinner's sheet row shows its allergy line;
  - not current → the stale line, no "Saves about", no thin line;
  - no open night → no search link, the full-week sentence;
  - offline → the offline line, every "+" disabled;
  - no text matches `/safe|nut-free|free of|no allergens/i`.
- [ ] **Step 2:** `npx vitest run tests/unit/sales-screen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/sales "app/(app)/week/sales/page.tsx" tests/unit/sales-screen.test.tsx
git commit -m "feat: On sale this week — your dinners from the sales, what's on sale, and how we know" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 9: "On sale:" on search cards — review tier: **batched** (with Task 10)

**Files:**
- Modify: `components/flags/FlagLines.tsx`, `components/add-meal/SearchTab.tsx`, `components/add-meal/AddMealScreen.tsx`
- Test: `tests/unit/flag-lines.test.ts` (new cases)

**Interfaces:**
```ts
export type CardLine = "quick" | "usesUp" | "onSale" | "shares" | "made" | "allergy" | "dislike";
// order: quick, usesUp, onSale, shares, made, allergy, dislike; with four or more drop shares, then made, then onSale, then quick, then usesUp
```
- **`AddMealScreen`** calls `useStoreSales(household)` and passes `sales = view.state === 'ready' && view.current ? view.sales : []` to `SearchTab`.
- **Per card**, `onSale = saleFoodsIn(linesOf(option), sales)`, so headline sales only (P8).
- **`MetaLine`** gains `onSale`, rendered after `usesUp` and before `shares`: `data-testid="result-on-sale"`, `<strong className="font-semibold text-sale">On sale:</strong> <span className="text-sale">…</span>`. The `aria-label` gains `, On sale: …`.
- No dollar amount, and no change to the sort order. Allergen cards show it too.

- [ ] **Step 1: Failing tests:**
  - `{ quick, usesUp, onSale, shares }` → `['quick','usesUp','onSale']`;
  - `{ usesUp, onSale, made, allergy }` → `['usesUp','onSale','allergy']`;
  - `{ quick, onSale, allergy, dislike }` → `['onSale','allergy','dislike']`.
- [ ] **Step 2:** `npx vitest run tests/unit/flag-lines.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/flags/FlagLines.tsx components/add-meal tests/unit/flag-lines.test.ts
git commit -m "feat: search cards name what's on sale this week" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 10: Plan my week favours what's on sale — review tier: **full** (it edits the scorer)

**Files:**
- Modify: `lib/domain/plan.ts`, `lib/domain/plan-words.ts`, `lib/plan/inputs.ts`, `lib/plan/draft-store.ts`, `components/plan/usePlanDraft.ts`
- Test: `tests/unit/plan.test.ts`, `tests/unit/plan-words.test.ts`, `tests/unit/plan-inputs.test.ts`, `tests/unit/plan-draft-store.test.ts` (new cases)

**Interfaces:**
```ts
// lib/domain/plan.ts
export type PointKey = … | 'sale';
POINTS.sale = 4; POINTS.saleMax = 8;
export interface PlanBase { … /** The sale foods this dinner uses (lib/plan supplies it); absent: none. */ onSale?(meal: Meal): string[] }
// lib/domain/plan-words.ts
export function saleWords(foods: string[]): string;   // "Chicken thighs are on sale", "Milk is on sale", "Chicken thighs and bell peppers are on sale"
// lib/plan/inputs.ts — planBase gains
saleFoods?: string[];   // non-empty → onSale: (meal) => usesFoods(mealLines(meal), saleFoods)
```
- **The scorer:**
  - `Ctx` gains a memoised `onSale`.
  - In `pointsFor`, after the use-up point: `{ key: 'sale', points: Math.min(n * POINTS.sale, POINTS.saleMax), foods }` when `n > 0`.
  - It applies to every dinner that uses a sale food.
- **The words:**
  - `reasonLine` puts `saleWords` **after "A regular", before the verdict**.
  - `whyLists` `forIt` gains `${saleWords(foods)} this week`, after the use-up line.
  - `saleWords` uses "are" for two foods, or one whose last word is plural (`singular(w) !== w`), else "is". The first two foods, first letter upper case.
- **`POINT_KEYS`** gains `sale`. Older drafts still parse.
- **`usePlanDraft`:**
  - `const sales = useStoreSales(household)`.
  - `saleFoods = sales.state === 'ready' && sales.current ? planSaleFoods(sales.sales, { alwaysHave: raw?.alwaysHave ?? [], useUp: raw?.useUp ?? [] }) : []`.
  - **`ready` waits for the sales read at most 2 s** (P19). After that, or on error or no store, it drafts with `[]`, and a late answer never reshuffles.
  - Allergen dinners stay out by the live `runs()`.

- [ ] **Step 1: Failing tests.**
  - **`plan.test.ts`:**
    - with `onSale` → `['chicken thighs']` for jambalaya: `{ key: 'sale', points: 4, foods: ['chicken thighs'] }`;
    - three foods → 8;
    - two equal dinners, the one on sale drafted first;
    - an allergen dinner using a sale food never drafted;
    - without `onSale` every existing case unchanged.
  - **`plan-words.test.ts`:**
    - `saleWords` for `['chicken thighs']`, `['milk']`, `['rice']` and three foods;
    - `reasonLine` with `regular` + `sale` + `all_liked` → "A regular · Chicken thighs are on sale";
    - `whyLists` has "Chicken thighs are on sale this week".
  - **`plan-inputs.test.ts`:** `saleFoods: ['chicken thighs']` → `onSale(jambalaya)` is `['chicken thighs']`; `[]` → `onSale` undefined.
  - **`plan-draft-store.test.ts`:** a `sale` point round-trips; an older draft loads.
  - **The 2 s cap** is a pure helper in `lib/plan/` with a fake clock: `salesSettled(state, startedAt, now)` → true after 2000 ms or when the state is not `loading`.
- [ ] **Step 2:** `npx vitest run tests/unit/plan.test.ts tests/unit/plan-words.test.ts tests/unit/plan-inputs.test.ts tests/unit/plan-draft-store.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/plan.ts lib/domain/plan-words.ts lib/plan components/plan/usePlanDraft.ts tests/unit
git commit -m "feat: Plan my week favours dinners that use what's really on sale" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 11: End to end — review tier: **full**

**Files:**
- Create: `e2e/sales.spec.ts`
- Modify:
  - `e2e/screens/later.ts`: add `{ name: "sales", path: "/week/sales", setup: (page) => expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible() }`.
  - `playwright.config.ts`: `android-small` `testMatch` becomes `/(layout|plan-week|use-it-up|sales)\.spec\.ts/`.

**Header:**
- `test.use({ serviceWorkers: "block" })`; `beforeEach` runs `routeFoodImages(page)`.
- `android-small` runs only test 9.
- Every test makes its own household(s). Only `SALE_STORE` is ever checked.
- Locally, `scripts/e2e-local.sh` has cleared its rows, so every run is the first week. A concurrent check by another test is harmless (`on conflict do nothing`; each loops to `none_due`).
- The helpers come from Task 3's `e2e/helpers/sales.ts`.
- The fake sale store has three real sales: chicken thighs, bell peppers and milk.

**Tests:**
1. **No store.** `/week/sales` shows "Pick your Fred Meyer first." and "Open Household" (`href="/household"`). `/week` has no `sales-line`.
2. **No prices yet.** `useStore(email, { id: "70199999", name: "Fred Meyer - Test" })` → "No prices for your store yet.", and no `sales-line`.
3. **The check, the line, the screen.**
   - Seed `jambalaya` and `pilaf`, then `useStore(SALE_STORE)` and `runBasketCheck`.
   - `/week`: `sales-line` starts "On sale at Fred Meyer:" and contains "chicken thighs". **See** → `/week/sales`.
   - On `page.goto("/week/sales")`, with `PAID` recorded:
     - the store line matches `/^Fred Meyer · Tacoma-Sprague · prices checked \w+$/`, and the thin line shows;
     - the first `sale-dinner` is "Chicken sausage jambalaya", whose `sale-saves` matches `/^Saves about (\$\d+|\d+¢) · chicken thighs, bell peppers$/` and whose `sale-note` is "Mom: kidney beans instead";
     - pilaf is absent;
     - `sale-row` shows "Chicken thighs" with "$2.99 a lb" and "usually $3.99", "Bell peppers" with "$0.79 each", and "Milk" (P20);
     - no "Pasta" row;
     - after 2 s, `PAID` is empty.
4. **The sheet and the search box.** Pin Sunday and check. Tap "Chicken thighs":
   - "This week" "$2.99", "Usually" "$3.99";
   - "This is the first week we’ve watched this, so for now it’s compared with today’s regular price.";
   - the jambalaya row with `/Saves about .* · [\d.]+ lb for your family/` and "Mom: kidney beans instead";
   - "Opens Sunday’s search with it typed in.".

   **Search recipes with chicken thighs** lands on Add a meal with "chicken thighs" in the box, and no `/api/recipes/search` request goes out within 2 s.
5. **Add.** Pin Sunday and check. "Add Chicken sausage jambalaya to Sunday" → `sales-plan` "Added Chicken sausage jambalaya to Sunday."; `day-row-sun` shows it.
6. **Allergies (owner Q1).**
   - `FAMILY` with Daughter allergic to "bell pepper".
   - The jambalaya tile carries its allergy line. "+" → `allergy-box` and no Sunday row. "Pick a different dinner" → still no row.
   - "+" then **Add anyway** → added.
   - The sheet's jambalaya row carries the allergy line.
   - No text matches `/safe|nut-free|free of|no allergens/i`.
7. **Search card.** Sale store and check, then `/week/add?day=thu&slot=dinner` and search "tacos". The "Chicken tacos" card's `result-on-sale` is exactly "On sale: chicken thighs". Its lines have no milk, and the yellow onion and corn tortillas found no product.
8. **Plan my week.** Seed jambalaya, pilaf and `falafel`, use the sale store, check, then `/week/plan`. The `plan-night-*` holding jambalaya matches `/are on sale/`.
9. **Stores stay apart, and both looks at 360 px.**
   - A second household made in this test on Tacoma-Stevens (`70100390`) sees `none_yet` on `/week/sales`.
   - The first user's `rpc('store_sales', { h: <second household id> })` → an error containing `not_member`.
   - Then, for `light` and `dark` at 360×780 on the first household's screen:
     - `scrollWidth <= 360`;
     - each `sale-row` ≥ 44 px high with its price column inside the viewport;
     - "+", "See", "Show all" (if shown) and the sheet's search link ≥ 44 px both ways;
     - screenshots `e2e/screenshots/{project}/sales-{look}.png` and `sale-sheet-{look}.png`.

- [ ] **Step 1:** Write the spec, and the `later.ts` and `playwright.config.ts` lines.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/sales.spec.ts e2e/basket-check.spec.ts`. Expected: PASS on every project.
- [ ] **Step 3:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/use-it-up.spec.ts e2e/plan-week.spec.ts e2e/fits-this-week.spec.ts e2e/fred-meyer-prices.spec.ts e2e/fred-meyer-cart.spec.ts e2e/prefer-organic.spec.ts e2e/layout.spec.ts e2e/family-flags.spec.ts`. Expected: PASS.
- [ ] **Step 4: Commit.** The commit body says "nothing really on sale", not current and offline are unit-only (Tasks 6 and 8), because the fake has one sale store.

```bash
git add e2e/sales.spec.ts e2e/screens/later.ts playwright.config.ts
git commit -m "test: Cook from the sales end to end — the line, the screen, the sheet, the warning, cards, the plan, both looks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 12: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1: Doc edits.**
  - **`premium-pass.md`:** after the "Phase (e) rollout list", add a "**Phase (d) rollout list** (added by family phase (d) Task 12)", each item checked in Butter and in Cast Iron:
    - the week line;
    - the screen: store line, tiles with "Saves about" and the swap line, "Show all", grouped rows, rule line, every state on artboard 06, and the not-current state;
    - the sheet's two boxes and its dinner rows;
    - "On sale:" on cards;
    - the plan reason.
  - **`basket-design.md` §8,** after the "Real deal" bullet: "2026-12 (family phase d): the usual price is the median of what the product actually cost in each earlier week of the last 60 days (the sale price if it had one, else the regular price), never the regular tag; under four weeks a sale is compared with today's regular price and says so; prices from an earlier ad week are never shown as this week's. See docs/superpowers/specs/2026-11-26-family-phase-d-design.md."
  - **`post-launch-backlog.md`,** under "Deferred minors to do later": "Cook from the sales (phase d): the household's own `price_observations` are still unused; more than 10 stores; a 'coconut' qualifier so milk sales stop finding coconut-milk dinners by name; '+' inside a sale food's sheet; mix-and-match and digital-coupon prices read as plain sale prices."
  - **`package.json`:** `"version": "0.5.0"`.
- [ ] **Step 2:** Run the four checks, then commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Cook from the sales in the redesign rollout list and the design doc; version 0.5.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller): whole-branch review** on the advisor model, against the Review Focus list, reading 0023 line by line. The gates:
  - `sales-guard.test.ts` green;
  - `git diff 4a089b9 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|[0-9.]rem\b|env\('` finds nothing outside tests;
  - `git ls-files .superpowers` is empty;
  - the full suite: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`;
  - CI green on all three shards.

  Then tag `d-ready`.

---

## Release (controller only)

Releases follow the owner's standing approval. **The owner's only action is one tap to approve the migration** (step 1). Every other production step is a read, or a deploy by fast-forward. If any MCP write asks for a confirmation that is cancelled or refused, stop, say so, and wait. Never route around it.

**Stage 1 — collection only, right after Task 3.**
- `main` is fast-forwarded to Task 3's commit. Nothing on screen changes.
- History starts at once: the daily tick fills the current ad week on any day of the week, so there is no date to rush for.
- If Stage 1 is skipped, do these steps once at Stage 2.

0. **Gate.** CI green on Task 3's commit, including `e2e/basket-check.spec.ts`. If `origin/main` moved past `4a089b9`, merge it (never rebase), renumber 0023 if a `0023_*` arrived, run the checks, push, and wait for green.
1. **Apply 0023, BEFORE the deploy, in one transaction and with one tap.**
   - `list_migrations` shows 0022 and not 0023.
   - `apply_migration` (name `store_sales`) with the body of `0023_store_sales.sql` **plus two production-only lines appended** (never in the repo file):

     ```sql
     select vault.create_secret('https://basket-ashy.vercel.app', 'app_url') where not exists (select 1 from vault.secrets where name = 'app_url');
     insert into supabase_migrations.schema_migrations (version, name) values ('0023', 'store_sales') on conflict do nothing;
     ```

     **The owner taps the confirmation.** If the 5 s lock timeout fires, nothing was applied, so try again later.
   - Ticks that land before the deploy get a 404 from the route, which does not exist yet. That is harmless: their tokens expire unused.
   - **Read-only checks** (`execute_sql` selects, `get_advisors`, `curl`):
     - `pg_cron` and `pg_net` are installed, and the 3 `basket-%` jobs exist;
     - `relrowsecurity` is true on the three tables;
     - `select name from vault.secrets` has `app_url` and **no** `cron_secret`;
     - `select count(*) from pg_proc where proname = 'test_cron_token'` → **0**. If it is not 0, stop: the seed reached production.
     - `curl -s https://xzafofgzlgmdvafrkqkx.supabase.co/rest/v1/http_request_queue -H "apikey: <publishable key>" -H "Accept-Profile: net"` → an error saying the schema is not exposed (P5). Record `select has_table_privilege(r, 'net.http_request_queue', 'select') from (values ('anon'), ('authenticated')) v(r)` in the ledger.
     - Record `show log_min_duration_statement;` and `show log_parameter_max_length;` in the ledger. This is informational: a logged token is single-use and expires in 10 minutes.
     - `get_advisors` (security) lists only the intended anon-executable definer notes for `cron_ok`, `basket_due`, `basket_spend` and `basket_write`. Record why.
2. **Fast-forward main** to the stage's commit: `git checkout main && git pull --ff-only && git merge --ff-only <commit> && git push origin main`. There is no new env.
3. **Verify the deploy.**
   - The deployment is READY, and `get_runtime_errors` shows nothing new for 15 minutes.
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://basket-ashy.vercel.app/api/cron/basket` → `401`.
4. **The first scheduled run.** It comes at the next :07 UTC on Wednesday or Thursday, otherwise at 14:37 UTC. Afterwards, read only:
   - `select status, start_time from cron.job_run_details where command like '%basket_tick%' order by start_time desc limit 3` → `succeeded`;
   - `select status_code, content from net._http_response order by created desc limit 3` → 200 with `{"looked":40,…,"stopped":"done"}` (or `none_due`):
     - a 401 means the token was not claimed (check `cron_tokens` for unclaimed rows);
     - a 403 or an HTML login page means Deployment Protection covers production: stop and tell the owner;
   - `select location_id, count(distinct food) from public.store_basket_prices where seen_on >= public.ad_week_start((now() at time zone 'America/Los_Angeles')::date) group by 1` grows by about 40 foods a tick for the family's store;
   - `kroger_global_calls.calls` for today rose by 40 a tick;
   - `get_runtime_logs` shows `basket check` lines with counts only.
5. **The first Wednesday (P9).** Compare three of the family store's collected sale prices with Fred Meyer's own weekly ad for that store. If they are last week's prices, move the 4-hour shift in `basket_week()` later (a follow-up migration) before Stage 2.
6. **Friday health query** (put it in the ledger and in the Stage 2 hand-off): `select count(distinct food) from public.store_basket_prices where location_id = <family store> and seen_on >= public.ad_week_start((now() at time zone 'America/Los_Angeles')::date)` → **≥ 90**.

**Stop and start.**
- **Stop:** `delete from vault.secrets where name = 'app_url';`. `basket_tick` then returns quietly, and the screen goes not-current on its own the following Wednesday.
- **Start:** step 1's first appended line.
- There is no secret to rotate. Outstanding tokens expire within 10 minutes.

**Stage 2 — the screens, after Task 12's gates.**
1. **Gate: read what Stage 1 collected (P6).** Run `select food, name, size_text, regular_cents, promo_cents from public.store_basket_prices where location_id = <family store> and seen_on >= <this ad week> order by food, name`.
   - Every product must read as its food.
   - Fix a wrong one on `family-d` before shipping: a `term`, a `match` or an `avoid` word, or drop the entry. Use a small commit with the four checks.
   - The Friday query must also be ≥ 90.
2. Steps 0, 2 and 3 above. Signed in on production, `/week/sales` and `/week` load.
3. **Tell the owner**, in plain words:
   - **What to tap:** This week → "On sale at Fred Meyer: …" → **See** → tap a food → **+** on a dinner.
   - **What to expect:**
     - "For the first few weeks a sale is compared with today's regular price; from about week five it's compared with what the food really cost."
     - "A sale price may need your card or a minimum number of items."
   - **What departs from the approved design:**
     - The dinners show as Favorites tiles in two columns, with the swap line under the saving.
     - A food's sheet lists its dinners, but "+" is on the main screen.
     - The foods sit under the shopping list's own headings.
     - "Saves about" counts only what the dinner really needs: never a spoonful of a staple, never oil, butter, flour or sugar, and exact pounds for by-the-pound foods. That means fewer and smaller numbers than the mockups.
     - Foods you always have, or are using up, don't count.
     - The week line, search cards and Plan my week mention only bigger sales (not staples, and at least 50¢ off). The screen lists every sale.
     - A product that isn't the kind you buy (organic or not) is named but not counted.
     - On Wednesday before about 5 AM, and whenever the check has fallen behind, last week's prices show with "Prices were last checked …" and no savings.
     - A sale that ends mid-week stays listed until the next Wednesday.
     - Plan my week waits up to 2 seconds for the sales before it drafts.
   - **First thing to watch for:** a food that shows the wrong product, for example a snack standing in for a staple. Tell us, and the basket gets fixed.

---

## Changes from the designers' plan

1. **Base, branch and order.**
   - Built on `family-d` from live `main` at `4a089b9`, with (a), (b), (c) and (e) live.
   - Phase (c) Q1 = A put collection here as Tasks 1–3, shipped alone as Stage 1 once its own e2e is green (P11).
   - Twelve tasks: the review split the screen work (P14), so `DinnerTiles` has its own commit and cards and Plan my week are separate. That is one over the usual 8–11.
2. **Migration 0013 → 0023.**
   - Additive and re-runnable, with `lock_timeout`, the header notes and the `schema_migrations` record.
   - The extensions name their schemas, jobs replace by name, and `basket_due` gains `only_loc`.
   - Range filters so the indexes are used (P18).
   - Misses hold for 2 days (`missed_on`, P10).
   - Nothing is due before 4 AM Pacific Wednesday (`basket_week`, P9).
   - `store_sales` returns the latest ad week only.
   - pgTAP grows by 50.
3. **Scheduler.** Supabase `pg_cron` + `pg_net`, justified at the top. Times are in UTC. Vault `app_url` goes in with the migration on production only.
4. **No shared secret (controller ruling on P1, which also closes P5 and P17).**
   - Each tick mints a single-use token valid for 10 minutes. `cron_ok(token, job)` claims it, and the basket functions accept only a claimed token.
   - `cron_secret` and `CRON_SECRET` are not created. Phase (g) reuses `cron_ok`, `cron_call(job, path)`, `cron_tokens`, `app_url` and `/api/cron/*` instead. The decisions file's shared names should be read this way.
   - e2e mints tokens through a seed-only `test_cron_token()`. The Release proves it is absent from production.
5. **Kroger.**
   - No new key.
   - `KrogerHttpError` carries the status. 401/403/408/409/425/429 stop the call; only 400 and 404 are misses (P10).
   - Up to five products per food, kept only when relevant to the **food** (or `match`), in stock, and free of `avoid` words (P6, P21).
6. **e2e isolation.**
   - Per-store sale fixtures at Tacoma-Sprague, with the check run only for that store.
   - `e2e-local.sh` clears that store's rows before each local run (P12).
   - The real chain is proven by `basket-check.spec.ts` before Stage 1 (P11).
7. **Design system.** No inline hex and no "No dark styles". Sale text is the live `text-sale` / `bg-sale-tint`.
8. **Groups.** The list's live headings, from a `Role` on each basket entry.
9. **Matchers and dollars (P2, controller ruling).**
   - Finding uses (e)'s generous `usesFoods`. Dollars need `sameFood`.
   - Dollars need an exact need above 0, at least half a package (whole packages, at most 8) or exact pounds, and never a pantry basic, via the new `packagesExact`.
   - The designers' "whole packages (or pounds)" becomes exact pounds, and the owner is told.
10. **What saves nothing.** Always-have foods (by key and by the list's own rule, P23) and use-it-up foods are neither counted nor named.
11. **Which product stands for a food (P7, controller ruling).**
    - The household's kind first: organic for Prefer organic on organic-kind foods, plain otherwise. Otherwise `kindMiss`: named, no dollars.
    - Then full history before thin, then the largest share off.
    - `offCents` uses the lower of the usual price and today's regular (P25).
12. **Headline sales (P8, controller ruling).** The week line, card line and plan point leave out pantry basics and sales under 50¢ off. The screen lists all.
13. **Not current (P3, P4).** Prices from an earlier ad week never count as this week's: no line, no card, no point, no dollars, and the stale sentence. This replaces "older than 9 days". The thin line shows when any sale is thin (P15).
14. **Dinners as tiles, shared, with Mom's line (P13).**
    - `DinnerTiles` lifted from Use it up, and "+" is `planDinner`.
    - The swap sentence (`dayNote`) under the saving on tiles and sheet rows.
    - `FlagLines` on sheet rows.
    - No "+" in the sheet.
15. **Plan my week.**
    - The live scorer had no `sale` slot, so it gains one (+4 up to +8), with the words after "A regular" and `POINT_KEYS`.
    - The draft waits up to 2 s for sales (P19).
16. **Allergy-matching sale foods are listed last** (P22).
17. **Offline copy** `basket:sales:{household}`, cleared on sign-out.
18. **Who may call what is a test** (`sales-guard.test.ts`, P24).
19. **Release.**
    - Two stages: one owner tap, read-only checks, and the first scheduled run read from `net._http_response`.
    - The first-Wednesday timing check, the Friday health query, and Stop/Start.
    - Stage 2 is gated on reading what Stage 1 collected.

## Owner must do

1. **Tap to approve** when the controller applies migration 0023 to the live database. That is the only thing to do.
2. Nothing else to set up: no new account, no new key, and no secret to copy.
3. Optional, after the screens ship: open This week → **See** on the sale line, and tell us if a product or a "Saves about" looks wrong.
