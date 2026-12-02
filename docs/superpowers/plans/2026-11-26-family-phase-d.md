# Family Features Phase (d) Implementation Plan — Cook from the sales

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Once a week Basket checks a fixed basket of about 120 common foods at each household's Fred Meyer and keeps the prices in a table shared per store. It shows only real sales (at least 10% under what the product really cost in earlier weeks). It lists the family's saved dinners that use those foods, with "Saves about $X" in whole packages, and it feeds the sale foods into search cards and Plan my week.

**Architecture:**
- **Collection (Tasks 1–3, phase (c) Q1 = A).** The Supabase scheduler (`pg_cron`) calls `POST /api/cron/basket` on the app through `pg_net`, with the cron secret from Supabase Vault. The route uses the publishable key with **no session** (role `anon`). Everything it may do sits behind three narrow `security definer` functions that check the secret first: `basket_due`, `basket_spend` and `basket_write`. It looks foods up with the app's own Kroger client credentials, which are already live.
- **Data.** One shared table, `store_basket_prices`, and one helper table, `basket_misses`, both with row-level security on and **no grants**. A household reads its own store's prices only through `store_sales(h)`, which checks membership.
- **Honesty.** The sale rule and the savings math are pure (`lib/domain/sales.ts`, `lib/sales/dinners.ts`). SQL only hands over the latest ad week's rows, plus each product's earlier weekly prices.
- **Matching.** Dinners, search cards and the Plan my week point find sale foods with phase (e)'s generous matcher (`usesFoods` over `mealLines` / raw card lines). Dollars are counted only for lines that match strictly (`sameFood`, split out of `coversItem`).
- **No AI, no service-role key, no new paid route.** "Search recipes with …" only fills the search box. Kroger lookups are counted into the live all-households counter before they run.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase Postgres/RLS, `pg_cron` 1.6, `pg_net` 0.20, Supabase Vault, `pgcrypto` (already in `extensions`), `zod`, Vitest, Playwright, pgTAP. No new npm dependencies.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-d-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-d-questions.md`. These are verbatim copies of the designers' files. Every recommended answer applies: Q1 = A, Q2 = A, Q3 = A.
- The artboards, by absolute path: `/home/claude/basket-redesign/family/d/d-mockups.png` and `/home/claude/basket-redesign/family/d/canvas/project/01-Week-Sales-Line.dc.html` … `06-Sales-States.dc.html`.
  - Their **layout and copy bind**. Their **colours do not**: see "Artboard colour → token" below.
  - Names, amounts and prices in them are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md`:
  - (d): a real sale is at least 10% under the median of what the product actually cost in earlier weeks. That is the sale price if the week had one, otherwise the regular price, and never the regular tag.
  - (c) Q1 = A: the weekly price collection moves into this phase, as its first tasks.
  - Cron names are shared with phase (g): `cron_ok`, vault `cron_secret`, vault `app_url`, env `CRON_SECRET`, routes under `/api/cron/*`. This phase ships first, so it sets them up.
  - Owner Q1 (allergies): an allergen recipe may be added after the clear warning wherever recipes are added. Only Plan my week's drafts leave it out.
- `docs/superpowers/specs/2026-11-26-family-phases.md`, Q7 = A: a Supabase scheduler plus a narrow security-definer function behind a cron secret.

The design and the decisions bind. Where this plan and the design disagree, the design wins, except where the design conflicts with the live code. Those cases are listed under "Changes from the designers' plan" at the end. If an executor finds a disagreement that is not ruled there, stop and tell the controller.

**Base and branch:**
- Work in `/home/claude/basket-fd` on branch `family-d`, cut from live `main` at `4a089b9`. Phases (a), (b), (c) and (e) are live on it. `package.json` is at `0.4.0`.
- `node_modules` is a symlink: never reinstall.
- Merges from `main` are controller-only, and never a rebase. `.superpowers/` is git-ignored: never commit it.

**Migration:**
- The file is `supabase/migrations/0023_store_sales.sql`. The design's "0013" and the phase overview's "0010" both mean 0023.
- It is additive and re-runnable, safe under `psql -1` on the live database, and safe for the code on `main`, which never names anything in it.
- It is applied by hand **before** the deploy (see Release).

**Scheduler: Supabase `pg_cron` + `pg_net` calling a Vercel route with the secret.** This is the choice, for these reasons:
1. **Owner Q7 = A** puts the scheduler in Supabase, with a narrow definer function behind a cron secret. Vercel Schedules or Cron would move the scheduler to Vercel, which the owner did not choose.
2. **The cadence.** The work needs hourly ticks on Wednesday and Thursday (up to 30 batches of 40 for 10 stores), daily otherwise, and a weekly clean-up that is pure SQL. `pg_cron` does all three, and the clean-up never leaves the database.
3. **Shared with phase (g).** Its reminders need the same scheduler, secret and SQL check, and the decisions name them.
4. **Checked live (read-only, 2026-12-01).** On the production project, `pg_cron` 1.6.4 and `pg_net` 0.20.4 are available but not yet installed, and `supabase_vault` 0.3.2 and `pgcrypto` are installed. The migration installs the first two.
5. **Why not all-SQL.** Kroger cannot be called from SQL: its client secret lives only in Vercel, and moving it into the database would widen who can read it. So the database decides *when* and *what*, and the app does the lookup.

**Secrets and keys:**
- **No Supabase service-role key.** The cron route uses `createAnonClient()` (publishable key, no cookies, no session). Its only powers are the three secret-checked functions, which are granted to `anon` and revoked from `authenticated`. Household reads stay on the user's session and RLS.
- **Kroger.** `lib/kroger/token.ts` already gets an app token by client credentials (`KROGER_CLIENT_ID`, `KROGER_CLIENT_SECRET`, scope `product.compact`). It is `server-only` and kept in memory. Both variables are set in Vercel for production and preview (checked by name only, 2026-12-01). **No new Kroger variable is needed.** The token never leaves the server, and nothing logs it.
- **New: `CRON_SECRET`.** It goes in Vercel, production only, as type `sensitive`, and is the same value as vault `cron_secret`. The controller creates it inside Postgres from random bytes and copies it to Vercel once with the Vercel MCP (Release step 2). It never appears in SQL text, chat, the ledger, a commit or a log.
- **Vault `app_url`** = `https://basket-ashy.vercel.app`, the production address that `KROGER_REDIRECT_URI` already uses.

**Spend guard:**
- Reading sales costs nothing. It is one database function call.
- Every basket lookup is charged by `basket_spend` into the live all-households counter (`kroger_global_calls.calls`) **before** the call, and refused once the UTC day would pass **6,000**. Families' own lookups keep the 400-a-household cap and the 8,000 ceiling (`kroger_spend`, `kroger_limited`), and the basket's calls count toward that 8,000. There is no household on this path, so `ai_gate` / `takeGate` cannot apply.
- "Search recipes with {food}" only fills the box. The search runs through the existing gated `POST /api/recipes/search`, and only when the person taps Search.
- No AI, Brave or Spoonacular call is added.

**Kroger budget and backoff:**

| | Value |
|---|---|
| Basket | `BASKET`, 110–130 foods, the same for every store |
| Stores checked | at most **10**: trusted households' stores first, then by the oldest household |
| Per route call | at most **`BATCH` = 40** lookups, **6** at a time, each with the live 5 s timeout (`krogerGet`) |
| Per store per week | about 120 lookups (once per food per ad week, Wednesday to Tuesday, Pacific) |
| Per week, all stores | ≤ 1,200, plus retries of failed pairs |
| App's own stand-down | `basket_spend` refuses when today's (UTC) all-households total + n > 6,000 |
| Families' ceiling | 8,000 a day (`kroger_limited`), unchanged |
| Kroger's quota | 10,000 product calls a day |
| Ticks (UTC) | hourly at :07 on Wed and Thu (48 ticks against ≤ 30 batches needed); daily at 14:37 on the other days |

What happens on each answer:
- **429** from Kroger: stop this call at once. Lookups still in flight finish, no new one starts, and the remaining pairs stay due for the next tick (1 h on Wed/Thu, otherwise the next day). `stopped: 'backoff'`.
- **401:** the live `krogerGet` forgets the token. Stop as for 429.
- **5xx, timeout or network error:** that pair counts in `failed` and stays due. On the third failure in one call, stop as for 429.
- **Any other 4xx:** the pair is marked missed for this ad week, because it will not succeed on retry.
- **An answer with no relevant product:** the pair is marked missed for this ad week.
- **Lookups are charged before they run and never refunded,** so the counter can only over-count. Nothing loops: one route call does one batch and returns, and the next tick does the next batch.

**Env:** `CRON_SECRET` only.
- Local: `scripts/e2e-local.sh` exports it.
- CI: `.github/workflows/ci.yml` sets it on the e2e step.
- Both use `local-cron-secret-0123456789abcdef0123`, which `supabase/seed.sql` puts in the local vault.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Check `node_modules/next/dist/docs/` (route handlers, `maxDuration`) before writing the route or the page.
- **Never open `.env*` files.** Never run `supabase db reset`, `supabase stop` or `migration repair`. If a permission check refuses any step, stop and report to the controller. Do not work around it.
- No Supabase service-role key, anywhere. Household reads and writes use the signed-in user's session under RLS. The cron route uses `createAnonClient()` only.
- **The secret:**
  - The route compares `sha256("Bearer " + CRON_SECRET)` with `sha256(authorization header)` using `crypto.timingSafeEqual`. SQL compares `extensions.digest(…, 'sha256')` of both sides.
  - The secret is never logged, never returned, never in a URL, and never in a client module. It is read only in `app/api/cron/basket/route.ts`.
  - The rpc goes as POST: never `{ get: true }`, which would put the secret in a URL.
  - A wrong or missing secret gets 401 from the route, and `false` / `0` / no rows from SQL, with no detail.
- `store_basket_prices` and `basket_misses` get no grant to `anon` or `authenticated`, ever. pgTAP proves a member and anon can neither read nor write them.
- Migrations only add. `create or replace` is used only for this migration's own functions, and `cron_ok` (phase (g) will keep the same body).
- **Honest sales:** a food is "on sale" only through `saleOf` (Task 4). No other code compares a promo with a regular price for display in this phase. The words "On sale", "Saves about" and "is/are on sale" appear only for sales that `saleOf` passed.
- **Money:** whole cents. A dinner's saving counts whole packages (or whole pounds) through the live `offerFor`. Always "about". Dollar savings show only on saved dinners (Q3 = A), never on search cards, and never as a percentage. The one percentage on screen is the artboard's own rule line, "at least 10%".
- Never order, spend or put anything in a cart. This phase only reads prices.
- Nothing about people goes to Kroger. A search term is a basket food, and the location is a store id.
- `lib/domain/*` is pure: no imports from `lib/db`, `lib/sales`, `lib/use-up`, `lib/plan`, React or Next. Server-only modules start with `import 'server-only'`.
- **Allergies (owner Q1).** "+" on a dinner from the sales goes through phase (e)'s `planDinner`, which opens the shared `AllergyWarning` ("Pick a different dinner", then "Add anyway"). It writes only for the warning the person saw.
  - Search cards show "On sale:" on allergen cards too, beside their allergy line.
  - Plan my week's drafts still never hold an allergen dinner. The live `runs()` exclusion is untouched.
  - Wording rule: no "safe", "nut-free", "allergen-free", "no allergens" or "free of" in this phase's code, copy or comments. `lib/sales/*` and `components/sales/*` join the strict list in `tests/unit/allergy-wording.test.ts`.
- **Writes:**
  - The only user write in this phase is "+". Every failure reaches the user through `planDinner`'s sentences ("That didn’t save. Try again.", "{Day} was just taken. Try again.", the offline sentence).
  - The cron path's failures reach the controller: the route answers 500 with `{ error: 'failed' }`, `net._http_response` keeps the status, and the logs keep the counts.
- **Design system (live):**
  - Use only these:
    - `components/ui`: `Button`, `ButtonLink`, `IconButton`, `ScreenHeader`, `ErrorBanner`, `Loading`, `SkeletonLines` (`size="small"`), `Toast`, `Icon`;
    - `Sheet`, `MealTile`, `FlagLines`, `MadeLine`, `AllergyWarning`;
    - the `--bk-*` tokens through their utilities;
    - `lib/ui.ts`: `ghostButton`, `quietLink`, `screenEndOutside`.
  - `tests/unit/design-guard.test.ts` stays green: no raw hex, no `rem`, no `env()`, bracket tokens without spaces, `min-h-11` (never a fixed `h-`/`size-` 9–13 on a control).
  - Both looks (Butter and Cast Iron) come from tokens only, with no `dark:` overrides.
  - **Accent only where allowed:** the one filled main action per screen, the active tab, and "Tonight". The sales screen has no filled main action, so its links, "+", "See", "Show all" and "Search recipes with …" are ink. The allergy sheet keeps its own filled "Pick a different dinner".
  - **Sale colour:** `text-sale` on `bg-surface` / `bg-ground`, and the sheet's "This week" box is `bg-sale-tint` with `text-sale`. `tests/unit/tokens.test.ts` already pins sale on ground, surface and sale-tint in both looks.
  - Colour never carries the meaning alone: every sale line has its words.
  - Reduced motion: only the existing `bk-press`, `bk-fade-in` and `bk-skeleton`. Lucide icons only: `Plus`, `Search`, `ChevronRight`, `ChevronLeft`.
- **Artboard colour → token:**

| Artboard | Where | Token |
|---|---|---|
| `#17201B` | text | `text-ink` |
| `#5B6560`, `#4A544F`, `#6B756F` | subtitle, product line, "usually …", notes, week line | `text-ink-soft` |
| `#FFF` | rows, cards | `bg-surface` |
| `#F7F8F5` | page | `bg-ground` |
| `#1F7A4D` | "See", "Show all 7", "+", "Open Household", "Search recipes with …" | `quietLink` / `IconButton` (`bg-sunk`) / `ghostButton` (never accent) |
| `#9A3412`-like sale reds (`#B4410F`, `#8A2C06`) | "Saves about $4 · …", sale price, "On sale:" | `text-sale` |
| `#FDEBDD`-like tint | "This week" box | `bg-sale-tint` |
| `#EEF0ED` | "Usually" box | `bg-sunk` |
| `#E3E7E2`, `#E8EBE7` | hairlines | `border-line` / `divide-line` |
| `#C9D1C9` | grey loading rows | `SkeletonLines size="small"` |
| `#A6261B` | "We couldn’t load the sales. Try again." | `ErrorBanner` |
| `#E8A13A` | favorite star | not built (`MealTile` as live) |

- Touch targets are at least 44 px both ways. Contrast is at least 4.5:1 in both looks. No sideways scroll at 360 px. Use real `button` / `a` elements.
- **Copy is fixed where quoted**, with curly apostrophes and quotes as written. All of this phase's sentences live in `SALES_COPY` and the line functions in `lib/sales/words.ts` (Task 4). The exceptions are the Plan my week words (Task 8), and the "+" sentences, which are Use it up's own (`USE_UP_COPY`, `outcomeLine`).
- Existing tests keep passing. An existing assertion may change only where a task says so, and each changed assertion is listed in the commit body.
- **Every task ends with:**
  - `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks");
  - **one** commit ending with the two trailer lines below.
  - pgTAP runs as `npx supabase test db` against the shared local stack.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand.
  - If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body.
  - **Shard-safe:** every test makes its own household with `createHousehold`. No test depends on another, on order, or on rows another test made.
  - The basket check in e2e runs only for the fake sale store, Tacoma-Sprague (`70100112`), which no other spec uses. Nothing in this phase may change what another spec's store (Tacoma-Stevens, `70100390`) sees.
  - Never send a cart. Never link a Kroger account.
- Steps marked **controller** are not the implementer's.
- **Review tier** is on every task. `full` means its own review; `batched` means it is reviewed with the task named beside it.

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **The secret boundary.** Each of these must get nothing:
   - anon calling `basket_due`, `basket_spend` or `basket_write` with a wrong, empty, short or null secret;
   - a signed-in member calling them at all (no execute for `authenticated`);
   - a member or anon reading or writing `store_basket_prices` / `basket_misses` directly;
   - the route with no header, `Bearer wrong`, the right secret with a trailing space, or the right secret without `Bearer `;
   - `CRON_SECRET` unset or shorter than 32 characters (503).

   The secret must never appear in a response, a log line or `.next/static`. → Tasks 1, 3, 9.
2. **A sale that isn't one.** The same promo every week; promo equal to or above regular; exactly 10% under (counts) and one cent short of 10% (doesn't); three earlier weeks versus four; a week with two rows; a 70-day-old week (left out); last week's ad shown after this week's check ran; a Prefer-organic household whose only sale for an organic-kind food is a plain product. → Tasks 1, 4, 5.
3. **Another household's or another store's data.** `store_sales(h)` for a household you are not in; a household with no store; two households at one store see the same rows; a household at another store sees none of them. In e2e, a basket check must never put sales into another spec's store. → Tasks 1, 3, 9.
4. **Runaway lookups.** A route call never makes more than 40 lookups. A 429 stops the call. A failed lookup is retried next tick, not in a loop. Another 4xx is not retried this week. Above 6,000 for the day nothing is looked up. A store nobody uses is never checked. Never more than 10 stores. → Tasks 1, 3.
5. **"Saves about" that overstates.**
   - A food the household always has, or is using up, saves nothing and is not named.
   - "chicken broth" never saves on chicken thighs, and "coconut milk" never saves on milk (strict `sameFood` for dollars).
   - A generous-only match names the food with no amount.
   - By-the-pound foods count whole pounds.
   - A Prefer-organic household gets no dollars from a plain product on an organic-kind food.

   → Task 5.

---

## File Structure

```
supabase/migrations/0023_store_sales.sql      NEW  extensions, two tables, ad_week_start, cron_ok, basket_due, basket_spend,
                                                    basket_write, store_sales, basket_tick, three cron jobs
supabase/seed.sql                             NEW  the local/CI vault secret (idempotent)
supabase/tests/rls_test.sql                   (mod) the 0023 block; plan(N) raised
lib/db/types.ts                               (mod) two tables, seven functions
lib/sales/basket.ts                           NEW  BASKET (food, term, role), basketEntry, roleOf
lib/kroger/http.ts                            (mod) KrogerHttpError (status), same message
lib/kroger/matches.ts                         (mod) export mapLimit (no behaviour change)
lib/kroger/fake.ts, lib/kroger/products.ts    (mod) per-store sale fixtures at the fake Tacoma-Sprague store
tests/fixtures/kroger/products-sale-*.json    NEW  three fixtures
lib/db/anon.ts                                NEW  createAnonClient (server-only, no session)
lib/sales/refresh.ts                          NEW  refreshBasket: due → spend → search → write (server-only)
app/api/cron/basket/route.ts                  NEW  POST, secret-checked
scripts/e2e-local.sh, .github/workflows/ci.yml   (mod) CRON_SECRET; vault seed; bundle check
lib/domain/sales.ts                           NEW  StoreRow, Sale, median, saleOf, bestForFood, orderSales (pure)
lib/sales/words.ts                            NEW  SALES_COPY and every line function
lib/use-up/match.ts                           (mod) sameFood split out of coversItem (no behaviour change)
lib/db/queries/sales.ts                       NEW  parseStoreRows, listStoreSales
lib/sales/dinners.ts                          NEW  skipFood, mealSaving, saleDinners, saleFoodsIn, planSaleFoods
lib/sales/view.ts, lib/sales/cache.ts         NEW  salesView (pure), the offline copy
lib/signout.ts                                (mod) basket:sales: keys cleared on sign-out
components/sales/useStoreSales.ts             NEW  the one sales read (week, screen, search, plan)
components/sales/SalesLine.tsx                NEW  the line on This week
components/WeekScreen.tsx                     (mod) SalesLine after UseUpLine
components/BottomNav.tsx                      (mod) hidden on /week/sales
components/DinnerTiles.tsx                    NEW  the "+" tile grid lifted out of UseUpDinners (shared)
components/use-up/UseUpDinners.tsx            (mod) a thin wrapper over DinnerTiles
components/sales/useSalesScreen.ts, SalesScreen.tsx, SaleRow.tsx, SaleSheet.tsx   NEW
app/(app)/week/sales/page.tsx                 NEW
components/flags/FlagLines.tsx                (mod) cardLines knows "onSale"
components/add-meal/SearchTab.tsx, AddMealScreen.tsx   (mod) "On sale:" on cards
lib/domain/plan.ts, lib/domain/plan-words.ts  (mod) the sale point and its words
lib/plan/inputs.ts, lib/plan/draft-store.ts, components/plan/usePlanDraft.ts   (mod) saleFoods in, waits for the read
tests/unit/allergy-wording.test.ts            (mod) lib/sales and components/sales are strict
e2e/helpers/sales.ts, e2e/sales.spec.ts       NEW
e2e/screens/later.ts, playwright.config.ts    (mod) layout audit; android-small runs the sales 360 test
docs/…, package.json                          (mod) Task 10
```

**Live names this plan relies on (checked against `4a089b9`):**
- **Kroger** (`lib/kroger/*`, all `server-only` except `size.ts`):
  - `isKrogerConfigured()`, `isKrogerFake()`, `getKrogerToken()`, `forgetKrogerToken()`, `KrogerNotConfigured` (`token.ts`);
  - `krogerGet(path, params)`, which throws `Error('kroger ${path} ${status}')` (`http.ts`);
  - `searchProducts(term, locationId)` and `toCandidates(products, term)`, which marks `relevant` by every word of `term` (`products.ts`);
  - `fakeProductsResponse(term)` with `BY_KEYWORD`, and fixtures in `tests/fixtures/kroger/` (`fake.ts`);
  - `mapLimit` (private) and `DAILY_LOOKUPS` (`matches.ts`).
  - The fake stores (`locations-98402.json`): `70100390` "Fred Meyer - Tacoma-Stevens" (used by `chooseStore`), `70100112` "Fred Meyer - Tacoma-Sprague" (used by no spec) and `01400376` QFC.
- **Packages and organic:**
  - `Candidate`, `poolOf` (first five relevant), `offerFor(canonical, parts, c, count?)` (by the pound when `soldBy === 'WEIGHT'`), and `packagesNeeded` (`lib/domain/packages.ts`);
  - `ORGANIC_ROLES` and `isOrganic` (`lib/domain/organic.ts`);
  - `parseSize` (`lib/kroger/size.ts`).
- **Counters (SQL):**
  - `kroger_global_calls (day date pk, calls int, untrusted_calls int)`, keyed by UTC day;
  - `kroger_spend(h, n)` and `kroger_limited()` (`> 8000`);
  - `households.trusted`, `households.kroger_location_id`, `households.kroger_location_name`, `households.created_at`, `public.is_member(h)`.
- **Matchers:**
  - `coversItem`, `usesFoods(lines, foods)` (runs `foodLine` itself), `mealLines(meal)`, `foodKey`, `searchHref({ day, slot, foods })` (`lib/use-up/match.ts`);
  - `linesOf(option)` and `sharedIn` (`lib/recipes/search/overlap.ts`).
- **"+":**
  - `planDinner(sb, { householdId, week, weekMeals, days, slot, timeZone, row, offline, acknowledged?, now? })` → `PlanShow` (`lib/use-up/actions.ts`);
  - `nextOpen` (`lib/use-up/add.ts`);
  - `USE_UP_COPY`, `isAddedLine`, `noOpenLine` (`lib/use-up/words.ts`).
- **Use it up's grid:** `UseUpDinners` (`components/use-up/UseUpDinners.tsx`). It uses `MealTile`, `MadeLine` (exported by `FavoritesBrowser`), `FlagLines`, `flagsOf`, `cardFlagText`, `AllergyWarning`, `Toast` and `IconButton`. Its test ids are `use-up-dinner`, `use-up-uses` and `use-up-plan`.
- **Week and data:**
  - `useWeekData(household)` → `{ sb, data: { week, weekMeals, meals, people, … } | null, error, changes, reload }`;
  - `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `mealPhotoSrcs`, `toMeal`, `listAlwaysHave`, `listUseUp`;
  - `orderFavorites`, `isRetired`, `lastHad`, `latestAnswer`, `mealLine`;
  - `scaleMeal(meal, people, servings?)` → `ScaledLine { canonical, qty, role, sources }`;
  - `daysOfWeek`, `todayIn`, `dinnerDate`, `dayName`;
  - `useOffline()` (`components/verdicts/useDinnerToAsk.ts`);
  - `saveDraft` / `loadDraft` (`lib/drafts.ts`, with a 7-day expiry);
  - `GROUPS` / `groupFor(role)` (`lib/list/groups.ts`), whose titles are Meat and seafood, Beans and tofu, Produce, Dairy and eggs, Bakery, Frozen, Pantry and Other;
  - `getMyHouseholdOnce()`.
- **This week:** `WeekScreen` renders `<UseUpLine …/>` right after `<BusyLine …/>` inside `<section aria-label="Dinners">` (`components/WeekScreen.tsx:498-499`). `BottomNav` returns null for `/week/add`, `/week/plan` and `/week/use-up` (`components/BottomNav.tsx:18`).
- **Search cards:** `cardLines(have)` with `MOST_LINES = 3` and drop order `shares, made, quick, usesUp` (`components/flags/FlagLines.tsx`); `MetaLine` in `SearchTab.tsx`; `AddMealScreen` reads `listUseUp` in its week effect.
- **Plan my week:**
  - `PointKey`, `POINTS`, `PlanBase` (with `usesUp?`, `pastNights?`), `Ctx`, `pointsFor` (`lib/domain/plan.ts`);
  - `reasonLine` (parts order: noSwap, new, quick, use_up, regular, verdict, shares, rested, favorite; first two kept) and `whyLists` (`lib/domain/plan-words.ts`);
  - `planBase(o)` (`lib/plan/inputs.ts:94`), and `POINT_KEYS` in `lib/plan/draft-store.ts:31`;
  - `usePlanDraft` builds `base` at `components/plan/usePlanDraft.ts:158-176`. Its `ready` is `!!base && !!data && !empty`.
- **Sign-out:** `OWN_KEYS` in `lib/signout.ts:7`.
- **Tests:**
  - `tests/helpers/sb-stub.ts` `stub(answer)`, which has no `rpc`, so tests that need rpc pass a small object with `rpc: vi.fn()`;
  - `lib/fixtures/plan.ts` (`jambalaya`: chicken thighs 1 lb, bell pepper 1 each, …; `pilaf`; `ratatouille`), `familyOfFive`;
  - route-test style from `tests/unit/kroger-match-route.test.ts`; component-test style from `tests/unit/use-up-screen.test.tsx`.
- **e2e helpers:**
  - `createHousehold`, `FAMILY` (`household.ts`); `clientFor`, `seedFavorites` (`db.ts`);
  - `pinToday` (`clock.ts`); `setLook` (`look.ts`); `routeFoodImages` (`fixtures.ts`);
  - `SCREENS_LATER` (`screens/later.ts`). The fake search's "Chicken tacos" has "1 lb boneless chicken thighs".
- **pgTAP:** `rls_test.sql` is at `plan(339)`, with `pg_temp.act_as` (null → anon), `pg_temp.rows_changed`, `t_kv`, HA, HB, and C as a member of HA. It already asserts that every public table has RLS.
- **CI:** `.github/workflows/ci.yml` runs pgTAP in `verify` and e2e in three shards, each on a fresh `supabase start`. The e2e step's env block carries the fakes. Playwright's `webServer` inherits that env.

**Order.**
- Tasks 1, 2 and 4 are independent of each other.
- Task 3 needs 1 and 2. **Stage 1 release can follow Task 3** (see Release), so price history starts before the screens exist.
- Task 5 needs 2 and 4, and Task 6 needs 5.
- **Tasks 6, 7 and 8 run one after another**, since each runs the four checks over one `.next`.
- Then Task 9, then Task 10.

---

### Task 1: Migration 0023, access tests, types — review tier: **full**

**Files:**
- Create: `supabase/migrations/0023_store_sales.sql`, `supabase/seed.sql`
- Modify: `supabase/tests/rls_test.sql` (a new block before `select * from finish();`, and `plan(339)` raised by the assertions in it: 42 as listed → `plan(381)`; the file's own count is the authority), `lib/db/types.ts`

**Interfaces (SQL), in this order:**
1. **Header comment**, modelled on 0022's. It says:
   - The file only adds. It depends on 0006 and 0008 (`kroger_global_calls`, `households.kroger_location_id`, `households.trusted`) and on nothing after 0022.
   - It is re-runnable.
   - It installs `pg_cron` (schema `pg_catalog`) and `pg_net` (schema `extensions`). Vault and `pgcrypto` are already installed.
   - Since 0009, new tables get no default grants. These two get none at all, so only the definer functions below can touch them.
   - Three functions are granted to `anon` **on purpose**. The cron route has no session, and the cron secret is the lock. The security advisors will list them, and that is expected.
   - The jobs do nothing until vault holds both `cron_secret` and `app_url` (Release step 2).
   - Apply it BEFORE deploying: `psql -1 -v ON_ERROR_STOP=1 -f 0023_store_sales.sql`. The file has no `begin`/`commit`.
   - The lock timeout makes it give up after 5 s, and then nothing was applied. Nothing existing is altered, so it takes no lock on a live table.
   - After applying by hand, record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0023', 'store_sales') on conflict do nothing;`.
   - Check it with `select count(*) from public.store_basket_prices;` and `select jobname, schedule from cron.job where jobname like 'basket-%';`.
2. `set local lock_timeout = '5s';`
3. `create extension if not exists pg_cron with schema pg_catalog;` and `create extension if not exists pg_net with schema extensions;`.
4. **Tables:**
   - `public.store_basket_prices`:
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

     Indexes, each `if not exists`: `store_basket_prices_loc_seen_idx (location_id, seen_on)` and `store_basket_prices_loc_upc_idx (location_id, upc, seen_on)`.
   - `public.basket_misses (location_id text not null, food text not null, week_start date not null, primary key (location_id, food, week_start))`: a food the check found nothing usable for. It is not asked again that ad week.
   - Both: `enable row level security`, `revoke all … from anon, authenticated`, **no policy and no grant**.
5. **`public.ad_week_start(d date default (now() at time zone 'America/Los_Angeles')::date) returns date`**, `language sql stable set search_path = ''`. It returns the Wednesday on or before `d`: `d - ((extract(isodow from d)::int + 4) % 7)`. Execute is revoked from `public, anon, authenticated`.
6. **`public.cron_ok(secret text) returns boolean`**, `language plpgsql stable security definer set search_path = ''`, `create or replace` (phase (g) keeps this exact body):
   - false when `secret` is null or shorter than 32 characters;
   - false when vault has no `cron_secret`;
   - otherwise `extensions.digest(secret, 'sha256') = extensions.digest(<vault cron_secret>, 'sha256')`.

   Execute is revoked from `public, anon, authenticated`.
7. **`public.basket_due(secret text, foods text[], max_rows int, only_loc text default null) returns table (location_id text, food text)`**, definer. It returns nothing unless all of these hold:
   - `cron_ok(secret)`;
   - `foods` has 1–200 entries, each 1–60 characters;
   - `max_rows` is 1–60.

   Which stores:
   - If `only_loc` is given: that store, if some household uses it.
   - Otherwise: the distinct non-null `households.kroger_location_id`, ranked by `bool_or(trusted) desc, min(created_at)`, **at most 10**.

   The result is the pairs (store, food) with no `store_basket_prices` row for that store and food with `ad_week_start(seen_on) = ad_week_start()`, and no `basket_misses` row for `(store, food, ad_week_start())`. They are ordered by store rank, then the food's position in `foods`, with `limit max_rows`.
8. **`public.basket_spend(secret text, n int) returns boolean`**, definer:
   - false unless `cron_ok` holds and `n` is 1–60;
   - `today` is `(now() at time zone 'utc')::date`;
   - it runs `insert into kroger_global_calls (day, calls) values (today, 0) on conflict do nothing`, then `select calls … for update`;
   - if `calls + n > 6000` it returns false and adds nothing; otherwise `calls = calls + n` (never `untrusted_calls`) and it returns true.
9. **`public.basket_write(secret text, loc text, rows jsonb, missed text[]) returns int`**, definer:
   - 0 unless `cron_ok` holds;
   - 0 unless `loc` is some household's `kroger_location_id`;
   - 0 unless `rows` is a JSON array of at most 200 and `missed` has at most 60 entries.

   It inserts from `jsonb_to_recordset(rows) as x(food text, upc text, name text, "sizeText" text, size jsonb, "soldBy" text, "regularCents" int, "promoCents" int)`, with these values:
   - `seen_on = (now() at time zone 'America/Los_Angeles')::date`;
   - `name` cut to 200 characters and `sizeText` cut to 60;
   - `promo_cents` stored only when `0 < promo < regular`, otherwise null.

   A `where` clause repeats the table's checks, so one bad row is skipped while the rest go in. `on conflict do nothing`.

   Then it inserts each food in `missed` (1–60 characters) into `basket_misses` for `ad_week_start()`, `on conflict do nothing`. It returns the number of price rows inserted (`get diagnostics`).
10. **`public.store_sales(h uuid) returns table (food text, upc text, name text, size_text text, size jsonb, sold_by text, regular_cents int, promo_cents int, seen_on date, history int[])`**, `stable security definer`:
    - It raises `not_member` unless `public.is_member(h)`.
    - `loc` is the household's `kroger_location_id`. Null → no rows.
    - `wk` is the latest `ad_week_start(seen_on)` among that store's rows with `seen_on >= pacific_today - 21`. None → no rows. So once this week's check has written anything, last week's prices are never mixed in.
    - It returns each (food, upc)'s latest row with `ad_week_start(seen_on) = wk`.
    - `history` is one value per earlier ad week `w` with `wk - 60 <= w < wk`, for the same store and UPC: `min(coalesce(promo_cents, regular_cents))` over that week's rows, oldest first. It is `'{}'` when there is none.

    Execute: `revoke … from public, anon; grant … to authenticated`.
11. Grants for the three cron functions: `revoke execute on function basket_due(text,text[],int,text), basket_spend(text,int), basket_write(text,text,jsonb,text[]) from public, authenticated; grant execute … to anon;`.
12. **`public.basket_tick() returns void`**, definer:
    - It returns quietly when vault lacks `cron_secret` or `app_url`, or when no household has a store.
    - Otherwise: `perform net.http_post(url := <app_url> || '/api/cron/basket', body := '{}'::jsonb, headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || <cron_secret>), timeout_milliseconds := 55000);`.

    Execute is revoked from `public, anon, authenticated`.
13. **Jobs.** `cron.schedule(name, schedule, command)` replaces a job of the same name, so a re-run is harmless. pg_cron runs in UTC.
    - `select cron.schedule('basket-hourly', '7 * * * 3,4', 'select public.basket_tick()');`
    - `select cron.schedule('basket-daily', '37 14 * * 0,1,2,5,6', 'select public.basket_tick()');`
    - `select cron.schedule('basket-cleanup', '11 9 * * 1', $$delete from public.store_basket_prices where seen_on < current_date - 120; delete from public.basket_misses where week_start < current_date - 21; delete from cron.job_run_details where end_time < now() - interval '14 days'$$);`

**`supabase/seed.sql`** (local and CI only; never applied to production). It is one idempotent statement: `select vault.create_secret('local-cron-secret-0123456789abcdef0123', 'cron_secret') where not exists (select 1 from vault.secrets where name = 'cron_secret');`. There is **no `app_url`** in it, so the local and CI schedulers never call anything.

**Interfaces (TS):** `lib/db/types.ts`, in the generated style:
- Tables `store_basket_prices` and `basket_misses` (`Row` / `Insert` / `Update`, `Relationships: []`).
- Functions:
  - `basket_due: { Args: { secret: string; foods: string[]; max_rows: number; only_loc?: string | null }; Returns: { location_id: string; food: string }[] }`
  - `basket_spend: { Args: { secret: string; n: number }; Returns: boolean }`
  - `basket_write: { Args: { secret: string; loc: string; rows: Json; missed: string[] }; Returns: number }`
  - `store_sales: { Args: { h: string }; Returns: { food: string; upc: string; name: string; size_text: string; size: Json | null; sold_by: string; regular_cents: number; promo_cents: number | null; seen_on: string; history: number[] }[] }`
  - `cron_ok`, `ad_week_start`, `basket_tick` as generated.

- [ ] **Step 0: Check the base.** `git log -1 --format=%h` is `4a089b9` or a descendant on `family-d`. `ls supabase/migrations | tail -1` prints `0022_use_it_up.sql`. `grep -n "select plan(" supabase/tests/rls_test.sql` prints `plan(339)`.
- [ ] **Step 1: Failing pgTAP tests.**
  - **Fixtures, as the superuser:**
    - If vault has no `cron_secret`, create `'test-cron-secret-0123456789abcdef0123'`. Then store the vault's value in `t_kv` as `CRON`, whichever it is.
    - Set HA's and HB's store to `'70100001'`.
    - Insert a household HX (no members, `trusted = false`) on `'70100002'`.
    - `PT` is `(now() at time zone 'America/Los_Angeles')::date`, and `AW` is `ad_week_start(PT)`.
  - Descriptions start with `0023`. Each line is one assertion:
    1. As A: `select … from store_basket_prices` → `throws_ok(…, '42501')`.
    2. As A: insert into `store_basket_prices` → `42501`.
    3. As A: `select … from basket_misses` → `42501`.
    4. As anon: `select … from store_basket_prices` → `42501`.
    5. As anon: `basket_write('wrong-secret-0123456789abcdef0123456', '70100001', <one good row>, '{}')` → 0.
    6. As anon: `basket_write(null, …)` → 0.
    7. As anon: with the right secret, `[good 'chicken thighs' row, a row with a 12-digit UPC]` → 1.
    8. As the superuser: `store_basket_prices` has exactly 1 row for `'70100001'`.
    9. As anon: with the right secret, an `'eggs'` row with `promoCents = regularCents` → 1, and its stored `promo_cents` is null (one `ok`).
    10. As anon: the right secret with `loc = '99999998'` (no household) → 0.
    11. As A: `basket_write(<right>, …)` → `42501`.
    12. As A: `basket_due(<right>, …)` → `42501`.
    13. As anon: `basket_due(<right>, array['chicken thighs','bell peppers','eggs'], 10, '70100002')` → 3 rows.
    14. The same for `'70100001'` → 1 row (`bell peppers`).
    15. After `basket_write(<right>, '70100001', '[]', array['bell peppers'])`, the same call → 0 rows.
    16. A wrong secret → 0 rows.
    17. `max_rows = 61` → 0 rows.
    18. 201 foods → 0 rows.
    19. With `only_loc` null: count(distinct location_id) ≤ 10, and every location_id is some household's store.
    20. With HX set `trusted = true`: the `only_loc` null call returns at least one `'70100002'` pair.
    21. With today's `kroger_global_calls.calls` set to 100: `basket_spend(<right>, 40)` → true.
    22. … and `calls` = 140 (`untrusted_calls` unchanged).
    23. With `calls` = 5990: `basket_spend(<right>, 40)` → false.
    24. … and `calls` is still 5990.
    25. A wrong secret → false.
    26. `n = 61` → false.
    27. As A: `store_sales(HA)` returns 2 rows (chicken thighs, eggs).
    28. As B: `store_sales(HB)` returns the same 2 UPCs.
    29. The superuser writes a `'70100002'` row. As A: `store_sales(HA)` has no row with that UPC.
    30. As A: `store_sales(HB)` → `throws_ok(…, 'not_member')`.
    31. As anon: `store_sales(HA)` → `42501`.
    32. With HB's store set to null by the superuser: as B, `store_sales(HB)` → 0 rows.
    33. **History.** As the superuser, insert UPC `'0000000000777'` at `'70100001'` for food `'ground turkey'`:
        - week AW−28: regular 299;
        - week AW−21: regular 289;
        - week AW−14: two days, regular 299 and regular 299 with promo 199;
        - week AW−7: regular 279;
        - a row 70 days before AW: 150;
        - today: regular 299, promo 199.

        As A, its `history` = `array[299,289,199,279]`.
    34. With a `'70100001'` row for food `'tofu'` only in week AW−7 (this week has rows): as A, `store_sales(HA)` returns no row with `seen_on < AW`.
    35. `ad_week_start('2026-11-26') = '2026-11-25'` and `('2026-11-25') = '2026-11-25'` and `('2026-11-24') = '2026-11-18'` (one `ok`).
    36. `cron_ok`: not executable by anon, authenticated or public (`has_function_privilege`).
    37. `basket_tick` and `ad_week_start`: not executable by anon or authenticated.
    38. All seven new functions have `search_path=""` in `proconfig`. All except `ad_week_start` are `prosecdef`.
    39. `cron_ok('short')` and `cron_ok(null)` are false when called as the superuser.
    40. As the superuser, with vault lacking `app_url`: `lives_ok('select public.basket_tick()')`.
    41. `cron.job` has exactly the three `basket-%` jobs with the schedules above.
    42. `pg_extension` has `pg_cron` and `pg_net`.
- [ ] **Step 2: Migration and seed.**
  - Write both files.
  - **Controller:** apply 0023 to the **shared local DB** by hand, twice (the second run must be a no-op), with `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/0023_store_sales.sql`. Then run `supabase/seed.sql` the same way and insert the version row.
  - Then the implementer runs `npx supabase test db`. Expected: PASS, 381 tests.
  - If `create extension pg_cron` or `pg_net` fails locally, stop and tell the controller.
- [ ] **Step 3: Types and checks.** Edit `lib/db/types.ts` by hand, then run the four checks.
- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0023_store_sales.sql supabase/seed.sql supabase/tests/rls_test.sql lib/db/types.ts
git commit -m "feat(db): weekly store prices behind the cron secret, readable only as your own store's sales (0023)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 2: The basket, Kroger errors with a status, the fake sale store — review tier: **batched** (with Task 3)

**Files:**
- Create: `lib/sales/basket.ts`, `tests/unit/basket.test.ts`, `tests/fixtures/kroger/products-sale-chicken-thighs.json`, `products-sale-bell-peppers.json`, `products-sale-penne.json`
- Modify: `lib/kroger/http.ts`, `lib/kroger/matches.ts` (only `export` on `mapLimit`), `lib/kroger/fake.ts`, `lib/kroger/products.ts` (pass `locationId` to the fake)
- Test: `tests/unit/kroger-products.test.ts` (new cases only), `tests/unit/kroger-http.test.ts` (new)

**Interfaces:**
- Produces:
  ```ts
  // lib/sales/basket.ts (pure)
  export interface BasketFood { food: string /* lower case, as a list names it */; term: string /* what Fred Meyer is searched for */; role: Role }
  export const BASKET: readonly BasketFood[];
  export function basketEntry(food: string): BasketFood | undefined;
  /** The basket's role for a food; a food no longer in the basket reads as 'pantry'. */
  export function roleOf(food: string): Role;

  // lib/kroger/http.ts
  export class KrogerHttpError extends Error { readonly status: number }   // message stays `kroger ${path} ${status}`

  // lib/kroger/matches.ts
  export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]>;

  // lib/kroger/fake.ts
  /** The fake Fred Meyer whose searches find this week's sales (no other spec uses it). */
  export const FAKE_SALE_STORE = '70100112';
  export const fakeProductsResponse = (term: string, locationId?: string): unknown;
  ```
- **Basket contents:** 110–130 entries, written out by hand from this outline. No generated or fetched list. Roles follow the live `Role`.
  - **meat / fish:** chicken thighs, chicken breasts, whole chicken, chicken drumsticks, ground beef, beef chuck roast (term "chuck roast"), stew beef, steak (term "sirloin steak"), ground turkey, pork chops, pork shoulder, pork tenderloin, bacon, italian sausage, chicken sausage, ham, salmon, cod, tilapia, shrimp.
  - **veg_protein:** tofu, black beans (term "canned black beans"), kidney beans, chickpeas, white beans (term "cannellini beans"), pinto beans, lentils.
  - **produce:** onions (term "yellow onions"), red onions, garlic, potatoes (term "russet potatoes"), sweet potatoes, carrots, celery, bell peppers, broccoli, broccolini, cauliflower, zucchini, cucumbers, tomatoes (term "roma tomatoes"), cherry tomatoes, spinach, kale, romaine lettuce, cabbage, mushrooms, green beans, asparagus, corn (term "sweet corn"), avocados, lemons, limes, cilantro, parsley, ginger, jalapenos, butternut squash, eggplant, green onions, apples, bananas, oranges, grapes, strawberries, blueberries, brussels sprouts.
  - **dairy:** milk, butter, eggs, cheddar cheese, shredded cheese (term "shredded mexican cheese"), mozzarella, parmesan, feta, cream cheese, sour cream, plain yogurt, greek yogurt, heavy cream, half and half, cottage cheese.
  - **bakery:** bread (term "sandwich bread"), flour tortillas, corn tortillas, hamburger buns.
  - **frozen:** frozen peas, frozen broccoli, frozen corn, frozen berries, chicken nuggets, frozen pizza.
  - **pantry:** pasta (term "penne pasta"), spaghetti, rice (term "long grain white rice"), brown rice, quinoa, canned tomatoes (term "diced tomatoes"), tomato sauce, tomato paste, chicken broth, vegetable broth, coconut milk, peanut butter, olive oil, flour, sugar, oats (term "rolled oats"), cereal, salsa, pasta sauce (term "marinara sauce"), soy sauce, canned tuna, canned corn, mac and cheese, crackers, tortilla chips, applesauce.
- **`KrogerHttpError`:** `krogerGet` throws it for every non-200 answer, with `status`. The message is unchanged, so existing assertions on the text still pass.
- **The fake sale store.** `fakeProductsResponse(term, locationId)`:
  - When `locationId === FAKE_SALE_STORE`, it first checks `SALE_BY_KEYWORD`:
    - `'chicken thigh'` → `products-sale-chicken-thighs.json`: one product, UPC `0020000000101`, "Heritage Farm Boneless Skinless Chicken Thighs", `size: "1 lb"`, `soldBy: "WEIGHT"`, `price { regular: 3.99, promo: 2.99 }`;
    - `'bell pepper'` → `products-sale-bell-peppers.json`: UPC `0000000004065`, "Green Bell Pepper", `size: "each"`, `soldBy: "UNIT"`, `regular: 1.29, promo: 0.79`;
    - `'penne'` → `products-sale-penne.json`: UPC `0001111085001`, "Kroger Penne Pasta", `size: "16 oz"`, `regular: 1.99, promo: 1.89`. That is 5% off: **not** a real sale.
  - Otherwise it behaves exactly as today, for every location. `searchProducts` passes its `locationId`.
  - The three files copy the shape of `products-chicken-thighs.json` (`data[].upc`, `description`, `brand`, `items[0].size`, `soldBy`, `price`, `inventory`), with no images.

- [ ] **Step 1: Failing tests.**
  - `basket.test.ts`:
    - 110 ≤ `BASKET.length` ≤ 130;
    - every `food` is unique, lower case, 1–60 characters, and has a non-empty `foodKey`;
    - every `term` is 2–80 characters;
    - every role is a live `Role`, and each of meat+fish, produce, dairy and pantry has at least 10 entries;
    - `'chicken thighs'`, `'bell peppers'`, `'eggs'`, `'black beans'`, `'milk'` and `'pasta'` are present;
    - `basketEntry('pasta')!.term === 'penne pasta'`; `roleOf('zzz') === 'pantry'`; `roleOf('tofu') === 'veg_protein'`.
  - `kroger-products.test.ts`:
    - `fakeProductsResponse('chicken thighs', FAKE_SALE_STORE)`, through `toCandidates(…, 'chicken thighs')`, gives one relevant candidate with `regularCents 399` and `promoCents 299`;
    - `fakeProductsResponse('chicken thighs', '70100390')` and `fakeProductsResponse('chicken thighs')` equal today's fixture;
    - `fakeProductsResponse('bell pepper', '70100390')` is the empty fixture.
  - http: a stubbed `fetch` answering 429 → `krogerGet` rejects with a `KrogerHttpError` whose `status` is 429 and whose message is `'kroger /products 429'`.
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

### Task 3: The weekly check behind the cron secret — review tier: **full**

**Files:**
- Create: `lib/db/anon.ts`, `lib/sales/refresh.ts`, `app/api/cron/basket/route.ts`, `tests/unit/basket-refresh.test.ts`, `tests/unit/cron-basket-route.test.ts`
- Modify:
  - `scripts/e2e-local.sh`: add `CRON_SECRET=local-cron-secret-0123456789abcdef0123` to the `export` line. After the existing build checks, add `if grep -rl "local-cron-secret" .next/static >/dev/null 2>&1; then echo "the cron secret is in the browser bundle" >&2; exit 1; fi`.
  - `.github/workflows/ci.yml`, e2e job:
    - a step after "Start local Supabase", "Put the local cron secret in the vault": `psql "$(npx supabase status -o env | grep '^DB_URL=' | cut -d'"' -f2)" -v ON_ERROR_STOP=1 -f supabase/seed.sql`. It is idempotent: it does no harm if `supabase start` already seeded.
    - `CRON_SECRET: local-cron-secret-0123456789abcdef0123` in the e2e step's `env`.

**Interfaces:**
- Consumes: Task 1's functions and types; Task 2's `BASKET`, `basketEntry`, `KrogerHttpError`, `mapLimit`; `searchProducts`, `toCandidates`, `isKrogerConfigured`, `poolOf`.
- Produces:
  ```ts
  // lib/db/anon.ts  (server-only)
  /** The publishable key with no cookies and no session (role anon). Only for the secret-checked cron functions. */
  export function createAnonClient(): SupabaseClient<Database>;   // persistSession: false, autoRefreshToken: false

  // lib/sales/refresh.ts  (server-only)
  export const BATCH = 40;
  export const PARALLEL = 6;
  export const STOP_AFTER_FAILURES = 3;
  export type RefreshStop = 'done' | 'backoff' | 'limit' | 'none_due' | 'not_configured';
  export interface RefreshResult { looked: number; wrote: number; missed: number; failed: number; stopped: RefreshStop }
  export async function refreshBasket(
    sb: SupabaseClient<Database>, secret: string,
    o?: { only?: string; search?: typeof searchProducts },
  ): Promise<RefreshResult>;

  // app/api/cron/basket/route.ts
  export const maxDuration = 60;
  export async function POST(req: Request): Promise<Response>;
  //   503 { error: 'not_configured' }  CRON_SECRET unset or shorter than 32
  //   401 { error: 'unauthorized' }    header is not exactly `Bearer <CRON_SECRET>`
  //   400 { error: 'bad_request' }     body is not {} or { only: /^[A-Za-z0-9]{1,20}$/ }
  //   200 RefreshResult                500 { error: 'failed' }
  ```
- **`refreshBasket`**:
  1. If `!isKrogerConfigured()`, return `not_configured` with no rpc.
  2. `rpc('basket_due', { secret, foods: BASKET.map(f => f.food), max_rows: BATCH, only_loc: o.only ?? null })`. An error throws. Slice to `BATCH`. If none, return `none_due`.
  3. `rpc('basket_spend', { secret, n: due.length })`. An error throws. If false, return `limit` and look nothing up.
  4. `mapLimit(due, PARALLEL, …)`. Each pair, unless stopped:
     - `term = basketEntry(food)!.term`;
     - `toCandidates(await search(term, loc), term)`, then `poolOf(…).filter((c) => c.relevant)` (at most 5);
     - none → `missed`; otherwise the rows carry the **basket food** (never the term) and `{ upc, name, sizeText, size, soldBy, regularCents, promoCents }`.
     - On a throw:
       - `KrogerHttpError` 429 or 401 → `failed++`, stop (`backoff`);
       - another 4xx → `missed`;
       - anything else → `failed++`, and at the third failure stop (`backoff`).

     A failed pair is neither written nor marked missed.
  5. Per store with rows or misses: one `rpc('basket_write', { secret, loc, rows, missed })`. An error throws, and `wrote` sums the answers.
  6. `console.info('basket check', { looked, wrote, missed, failed, stopped })`. That is counts only: never the secret, a header, a token or a URL.
- **Route:**
  - Read `process.env.CRON_SECRET`.
  - Compare `sha256(req.headers.get('authorization') ?? '')` with `sha256('Bearer ' + secret)` using `timingSafeEqual`.
  - Parse the body: an empty or `{}` body is fine.
  - `refreshBasket(createAnonClient(), secret, { only })`.
  - A throw → 500, with `console.error('basket check failed', e instanceof Error ? e.message : 'unknown')`.
  - No cookies, no household and no `requireHousehold`. The route never echoes the header.

- [ ] **Step 1: Failing tests.**
  - `basket-refresh.test.ts`, with a stand-in `sb = { rpc: vi.fn() }` answering by function name and an injected `search`:
    - nothing due → `none_due`, no `basket_spend`, no search;
    - spend refused → `limit`, no search, no write;
    - 3 due pairs over 2 stores → 3 searches, 2 writes, and each row's `food` is the basket food (`'pasta'`, not `'penne pasta'`);
    - the due answer has 100 pairs → exactly 40 searches and `basket_spend` with `n: 40`;
    - no relevant candidate → that food in `missed` and in no `rows`;
    - six relevant candidates → five rows;
    - a 429 on the first pair (with `PARALLEL` forced to 1 through a one-at-a-time stand-in) → `stopped: 'backoff'`, no further search, and the failed pair in neither `rows` nor `missed`;
    - a 400 → `missed`;
    - three 503s → `backoff`; two 503s and one success → `done`, `failed: 2`;
    - `isKrogerConfigured` false (mock `@/lib/kroger/token`) → `not_configured` and `rpc` never called;
    - `only: '70100112'` is sent as `only_loc`;
    - the `console.info` spy saw only the counts object.
  - `cron-basket-route.test.ts`, mocking `@/lib/sales/refresh` and `@/lib/db/anon`, with `process.env.CRON_SECRET` set to a 40-character value:
    - no header → 401;
    - `Bearer wrong` → 401;
    - the right secret plus a trailing space → 401;
    - the secret without `Bearer ` → 401;
    - `CRON_SECRET` unset → 503; 20 characters → 503;
    - the right header → 200 with the refresh result, `refreshBasket` called once with the anon client;
    - `{ only: '70100112' }` passed through; `{ only: '../x' }` → 400;
    - a throw → 500 `{ error: 'failed' }`;
    - across all of these, no response body and no `console.*` call contains the secret.
- [ ] **Step 2:** `npx vitest run tests/unit/basket-refresh.test.ts tests/unit/cron-basket-route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks. The live path (anon client → definer function → Kroger fake) is proven end to end by Task 9.
- [ ] **Step 5: Commit**

```bash
git add lib/db/anon.ts lib/sales/refresh.ts app/api/cron/basket/route.ts scripts/e2e-local.sh .github/workflows/ci.yml tests/unit/basket-refresh.test.ts tests/unit/cron-basket-route.test.ts
git commit -m "feat: check the basket's prices each week behind the cron secret, 40 at a time, stopping on Kroger's first refusal" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 4: The sale rule and the words (pure) — review tier: **full**

**Files:**
- Create: `lib/domain/sales.ts`, `lib/sales/words.ts`, `tests/unit/sales.test.ts`, `tests/unit/sales-words.test.ts`
- Modify: `tests/unit/allergy-wording.test.ts` (add `'lib/sales/words.ts'` and `'lib/domain/sales.ts'` to `strict`)

**Interfaces:**
- Consumes: `Quantity`, `Role` types; `isOrganic` (`lib/domain/organic.ts`).
- Produces:
  ```ts
  // lib/domain/sales.ts (pure)
  export interface StoreRow {
    food: string; upc: string; name: string; sizeText: string; size: Quantity | null; soldBy: 'UNIT' | 'WEIGHT';
    regularCents: number; promoCents: number | null; seenOn: string /* YYYY-MM-DD */; history: number[] /* oldest first */;
  }
  export interface Sale {
    food: string; row: StoreRow; saleCents: number; usualCents: number; offCents: number;
    thin: boolean /* fewer than MIN_WEEKS earlier weeks: compared with today's regular */; weeks: number;
    /** An organic-first household's organic-kind food whose standing sale is not an organic product: named, never counted in dollars. */
    organicMiss: boolean;
  }
  export const MIN_WEEKS = 4;
  /** The middle of whole cents: the mean of the two middle values, rounded half up. 0 for none. */
  export function median(values: number[]): number;
  /** A real sale, or null. organicMiss is false here; bestForFood sets it. */
  export function saleOf(row: StoreRow): Sale | null;
  /** One sale per food: an organic-first food takes its best organic sale if it has one, else its best sale with organicMiss; best = largest offCents, then lower saleCents, then name. Foods in first-seen order. */
  export function bestForFood(rows: StoreRow[], organicFirst?: (food: string) => boolean): Sale[];
  /** Ordered by `groupIndex(food)` (the caller passes the list's group order), then larger offCents, then food. */
  export function orderSales(sales: Sale[], groupIndex: (food: string) => number): Sale[];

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
  export function priceText(cents: number): string;                     // 199 → "$1.99", 300 → "$3.00"
  /** per: "a lb" by the pound, "each" for a one-item size, else null. */
  export function priceWords(sale: Sale): { now: string; usual: string; per: 'a lb' | 'each' | null };
  export function knowWords(sale: Sale): string;
  /** null under 50¢. */
  export function aboutWords(cents: number): string | null;
  export function savesWords(s: { cents: number; foods: string[] }): { strong: string; rest: string; joiner: ' · ' | ' ' } | null;
  /** The sheet's per-dinner line for one food. */
  export function familyWords(p: { cents: number; count: number; weight: boolean }): { strong: string | null; rest: string };
  export function salesLine(sales: Sale[]): string | null;
  export function foodsCount(n: number): string;                       // "1 food", "11 foods"
  export function showAll(n: number): string;                          // "Show all 7"
  /** "Fred Meyer · Tacoma-Sprague · prices checked Wednesday" (weekday when 6 days old or less, else "Nov 18"). */
  export function storeLine(locationName: string | null, checkedOn: string, today: string): string;
  export function staleLine(checkedOn: string): string;                 // "Prices were last checked Nov 18. They may have changed."
  export function offlineLine(checkedOn: string, today: string): string; // "You’re offline. These are the prices from Wednesday."
  export function searchLabel(food: string): string;                   // "Search recipes with chicken thighs"
  export function searchNoteFor(day: Day): string;                     // "Opens Wednesday’s search with it typed in."
  /** The search card line: { strong: "On sale:", rest: "chicken thighs, bell peppers" }; three names then "…"; null for none. */
  export function onSaleLine(foods: string[]): { strong: string; rest: string } | null;
  export function capital(food: string): string;                       // "chicken thighs" → "Chicken thighs"
  ```
- **The rule (`saleOf`), with integers only:**
  - Null unless `promoCents !== null && 0 < promoCents < regularCents`.
  - When `history.length >= MIN_WEEKS`: `usual = median(history)`, `thin: false`. Otherwise `usual = regularCents`, `thin: true`.
  - It is a sale iff `promoCents * 10 <= usual * 9`, so exactly 10% counts.
  - `offCents = usual − promoCents`, `saleCents = promoCents`, `weeks = history.length`.
- **Words:**
  - `knowWords`:
    - not thin → "Usual price is the middle of what it cost over the last {weeks} weeks at your store.";
    - thin with `weeks ≥ 1` → "We’ve watched this for {weeks} week|weeks, so for now it’s compared with today’s regular price.";
    - `weeks === 0` → "This is the first week we’ve watched this, so for now it’s compared with today’s regular price."
  - `aboutWords`:
    - `cents ≥ 100` → `Saves about $${Math.round(cents / 100)}`;
    - otherwise `r = Math.round(cents / 5) * 5`, and `r ≥ 100` → "Saves about $1";
    - `cents ≥ 50` → `Saves about ${r}¢`;
    - else null.
  - `savesWords`:
    - with an amount → `{ strong: aboutWords, rest: foods.join(', '), joiner: ' · ' }`;
    - under 50¢ with foods → `{ strong: 'On sale:', rest: foods.join(', '), joiner: ' ' }`;
    - no foods → null.
  - `familyWords` → `{ strong: aboutWords(cents), rest: weight ? '{count} lb for your family' : '{count} to buy for your family' }`.
  - `salesLine`: none → null; one → "On sale at Fred Meyer: eggs"; two → "On sale at Fred Meyer: a, b"; three or more → "On sale at Fred Meyer: a, b and {n − 2} more".
  - `storeLine` strips a leading `Fred Meyer -` / `Fred Meyer` from the store name. With no name: "Fred Meyer · prices checked …". Month-day uses UTC formatting of the date, as `plan-words` does.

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
])('%s', (_n, r, want) => { const got = saleOf(r); want === null ? expect(got).toBeNull() : expect(got).toMatchObject(want); });
it('finds the middle', () => { expect(median([3, 1, 2])).toBe(2); expect(median([1, 2, 3, 4])).toBe(3); expect(median([5])).toBe(5); expect(median([])).toBe(0); });
it.each([[450, 'Saves about $5'], [449, 'Saves about $4'], [100, 'Saves about $1'], [98, 'Saves about $1'], [97, 'Saves about 95¢'],
  [77, 'Saves about 75¢'], [50, 'Saves about 50¢']])('%i → %s', (c, s) => expect(aboutWords(c)).toBe(s));
it('under 50¢ names the food, and nothing is nothing', () => {
  expect(aboutWords(49)).toBeNull();
  expect(savesWords({ cents: 30, foods: ['eggs'] })).toEqual({ strong: 'On sale:', rest: 'eggs', joiner: ' ' });
  expect(savesWords({ cents: 450, foods: ['chicken thighs', 'bell peppers'] })).toEqual({ strong: 'Saves about $5', rest: 'chicken thighs, bell peppers', joiner: ' · ' });
  expect(savesWords({ cents: 0, foods: [] })).toBeNull();
});
```

  Also write out these cases:
  - **`bestForFood`:**
    - two `'eggs'` UPCs off 100 and 60 → the first;
    - a food with no real sale is absent;
    - first-seen order is kept;
    - with `organicFirst = () => true`: a plain product off 100 and an organic product (name "Simple Truth Organic Eggs") off 40 → the organic one, `organicMiss: false`;
    - only the plain one on sale → it, with `organicMiss: true`.
  - **`orderSales`:** group index first, then `offCents`, then the food name.
  - **`priceWords`:**
    - by the pound → `{ now: '$1.99', usual: '$2.99', per: 'a lb' }`;
    - a size `{ amount: 1, kind: 'count', base: 'each' }` → `per: 'each'`;
    - `16 oz` → `per: null`;
    - `priceText(300)` → `'$3.00'`.
  - **`knowWords`**, all three forms, and "1 week" singular.
  - **`familyWords`:** `{ cents: 300, count: 3, weight: true }` → `{ strong: 'Saves about $3', rest: '3 lb for your family' }`; `{ cents: 20, count: 2, weight: false }` → `{ strong: null, rest: '2 to buy for your family' }`.
  - **`salesLine`** for 0, 1, 2, 3 and 11 sales (11 → "On sale at Fred Meyer: a, b and 9 more").
  - **`storeLine`:**
    - `('Fred Meyer - Tacoma-Sprague', '2026-12-02', '2026-12-04')` → "Fred Meyer · Tacoma-Sprague · prices checked Wednesday";
    - 7 days old → "… prices checked Nov 25";
    - `null` name → "Fred Meyer · prices checked Wednesday".
  - `staleLine('2026-11-18')`, `offlineLine('2026-12-02', '2026-12-04')` → "You’re offline. These are the prices from Wednesday.", `searchNoteFor('wed')`, `foodsCount(1)`, `foodsCount(11)`, `showAll(7)`, `onSaleLine([])` → null, and four foods → rest `'a, b, c…'`.
  - No `SALES_COPY` value matches `/\bsafe\b|nut-free|allergen-free|free of|no allergens/i`.
- [ ] **Step 2:** `npx vitest run tests/unit/sales.test.ts tests/unit/sales-words.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/domain/sales.ts lib/sales/words.ts tests/unit/sales.test.ts tests/unit/sales-words.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: tell a real sale from a permanent tag, and say it plainly" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 5: Reading your store's sales, and what a dinner saves — review tier: **full**

**Files:**
- Create: `lib/db/queries/sales.ts`, `lib/sales/dinners.ts`, `tests/unit/sales-queries.test.ts`, `tests/unit/sales-dinners.test.ts`
- Modify: `lib/use-up/match.ts` (split `sameFood` out of `coversItem`; no behaviour change), `tests/unit/allergy-wording.test.ts` (add `'lib/sales/dinners.ts'`)
- Test: `tests/unit/use-up-match.test.ts` runs unchanged.

**Interfaces:**
- Consumes: Task 4's `StoreRow`, `Sale`, `bestForFood`; Task 2's `roleOf`; `usesFoods`, `mealLines`, `coversItem`, `foodKey`; `offerFor`, `Candidate`; `scaleMeal`; `orderFavorites`, `isRetired`; `toMeal`; `linesOf`; `ORGANIC_ROLES`.
- Produces:
  ```ts
  // lib/use-up/match.ts
  /** coversItem's word rule without its pantry/frozen refusal: the same words in order once DESCRIBERS (and "whole" on dairy or bakery) are set aside. */
  export function sameFood(food: string, item: { canonical: string; role: Role }): boolean;
  // coversItem(food, item) === !NEVER_COVERED.has(item.role) && sameFood(food, item)

  // lib/db/queries/sales.ts
  /** Rows as StoreRow; a row with a bad UPC, a price under 1 cent, an unknown soldBy or a bad date is dropped; a size that is not a Quantity becomes null. */
  export function parseStoreRows(raw: unknown): StoreRow[];
  /** rpc store_sales, parsed. Throws on an error, with the error's message. */
  export async function listStoreSales(sb: Sb, householdId: string): Promise<StoreRow[]>;

  // lib/sales/dinners.ts (pure)
  export interface Skip { alwaysHave: string[]; useUp: string[] }
  /** True when the household always has this food or is using it up this week (by foodKey, or coversItem for use-up foods). */
  export function skipFood(food: string, skip: Skip): boolean;
  export interface SavingPart { food: string; cents: number; count: number; weight: boolean }
  export interface Saving { cents: number; foods: string[]; parts: SavingPart[] }
  /** Dollars from strictly matching scaled lines; names from the generous matcher. */
  export function mealSaving(o: { lines: ScaledLine[]; names: string[] /* mealLines(meal) */; sales: Sale[]; skip: Skip }): Saving;
  export interface SaleDinner { row: MealRow; saving: Saving }
  export function saleDinners(rows: MealRow[], people: Person[], sales: Sale[], skip: Skip, verdicts: Verdict[]): SaleDinner[];
  /** Search cards: the sale foods these card lines use (usesFoods; raw lines are fine). */
  export function saleFoodsIn(lines: string[], sales: Sale[]): string[];
  /** Plan my week: the sale foods that may earn the point (no organicMiss, not skipped). */
  export function planSaleFoods(sales: Sale[], skip: Skip): string[];
  /** For bestForFood: Prefer organic is on and the food's basket role is an organic kind. */
  export function organicFirstFor(preferOrganic: boolean): (food: string) => boolean;
  ```
- **`mealSaving`:**
  1. `foods` = `usesFoods(names, sales.map(s => s.food))` minus `skipFood`, in sales order.
  2. Group `lines` by `normFood(canonical)` and keep the group's role and its `qty` parts.
  3. For each group, take the first sale `s` with `sameFood(s.food, { canonical, role })`.
     - None, `skipFood(s.food)`, or `s.organicMiss` → no dollars.
     - Otherwise `count = offerFor(canonical, parts, candidateOf(s.row)).count`, where `candidateOf` maps the row to a `Candidate` with `relevant: true` and `inStock: true`. Add `count × s.offCents` and push a `SavingPart` with `weight: s.row.soldBy === 'WEIGHT'`.
     - A strict food missing from `foods` is added, so `foods` covers every part.
  4. `cents` is the sum.
- **`saleDinners`:**
  - Drop rows with no ingredients and retired rows (`isRetired`). Allergen dinners stay (owner Q1).
  - For each: `meal = toMeal(row)`, `lines = scaleMeal(meal, people)` (the household's portions, with the vegetarian swap and person changes as the list buys them), `names = mealLines(meal)`.
  - Keep a dinner when `saving.foods.length > 0`.
  - Order by `cents` descending, then `foods.length` descending, then `orderFavorites` order (stable).
- **`organicFirstFor(p)`** = `(food) => p && ORGANIC_ROLES.has(roleOf(food))`.

- [ ] **Step 1: Failing tests.**
  - **`sales-queries.test.ts`** (a stand-in `sb = { rpc: vi.fn() }`):
    - drops a 12-digit UPC, `regular_cents: 0` and `sold_by: 'BOX'`, and keeps the rest;
    - a size `{ amount: 'x' }` becomes null;
    - `history: null` reads as `[]`;
    - an rpc error throws with its message;
    - the call is `rpc('store_sales', { h })`.
  - **`sales-dinners.test.ts`.** The sales are:
    - `thighs`: WEIGHT, regular 299, promo 199, four weeks of 299 → off 100;
    - `peppers`: size `{1 count each}`, regular 149, promo 99, no history → thin, off 50;
    - `milk`: size `64 fl oz`, regular 349, promo 249, history four × 349 → off 100.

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
it('adds up whole pounds and whole items, and broth is not thighs', () => {
  expect(mealSaving({ lines, names: ['chicken thighs', 'bell pepper', 'chicken broth'], sales: [thighs, peppers], skip: none }))
    .toEqual({ cents: 450, foods: ['chicken thighs', 'bell peppers'], parts: [
      { food: 'chicken thighs', cents: 300, count: 3, weight: true }, { food: 'bell peppers', cents: 150, count: 3, weight: false }] });
});
it('a food you are using up saves nothing and is not named', () => {
  expect(mealSaving({ lines, names: ['chicken thighs', 'bell pepper'], sales: [thighs, peppers], skip: { alwaysHave: [], useUp: ['bell peppers'] } }))
    .toMatchObject({ cents: 300, foods: ['chicken thighs'] });
});
it('coconut milk never saves on milk', () => {
  const curry: ScaledLine[] = [{ canonical: 'coconut milk', qty: { amount: 400, kind: 'volume', base: 'ml' }, role: 'pantry', sources: ['C'] }];
  expect(mealSaving({ lines: curry, names: ['coconut milk'], sales: [milk], skip: none }).cents).toBe(0);
});
```

    Also write out these cases:
    - **Generous only.** `names` `['red bell pepper']` with the scaled canonical `'red bell pepper'` → `{ cents: 0, foods: ['bell peppers'], parts: [] }`, so `savesWords` reads "On sale: bell peppers".
    - **Always have.** `alwaysHave: ['Chicken Thighs']` → thighs neither named nor counted.
    - **Prefer organic.** `thighs` with `organicMiss: true` → named, 0 cents, no part.
    - **`saleDinners`** over `MealRow` literals from `jambalaya`, `pilaf` and `ratatouille`, with `familyOfFive` and sales `[thighs, peppers]`:
      - jambalaya before ratatouille (more cents);
      - pilaf absent;
      - a retired jambalaya dropped;
      - a jambalaya whose vegetarian swap is kidney beans still counts its thighs (the swap adds kidney beans, never removes the thighs line the list buys for the others).
    - **`saleFoodsIn`.** `(['1 lb boneless chicken thighs', '2 cups chicken broth'], [thighs])` → `['chicken thighs']`; `(['2 cups chicken broth'], [thighs])` → `[]`.
    - **`planSaleFoods`** drops an `organicMiss` sale and a skipped food.
    - **`organicFirstFor`.** `organicFirstFor(true)('chicken thighs')` is true, `('pasta')` false, and `organicFirstFor(false)('chicken thighs')` false.
    - **`sameFood`.** `('chicken thighs', { canonical: 'boneless skinless chicken thighs', role: 'meat' })` true; `('pasta', { canonical: 'pasta', role: 'pantry' })` true; `('milk', { canonical: 'coconut milk', role: 'pantry' })` false.
- [ ] **Step 2:** `npx vitest run tests/unit/sales-queries.test.ts tests/unit/sales-dinners.test.ts tests/unit/use-up-match.test.ts`. Expected: the new files FAIL, and `use-up-match` passes.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/db/queries/sales.ts lib/sales/dinners.ts lib/use-up/match.ts tests/unit/sales-queries.test.ts tests/unit/sales-dinners.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: read your store's sales and what each saved dinner really saves" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 6: One sales read, the offline copy, the line on This week — review tier: **batched** (with Task 7)

**Files:**
- Create: `lib/sales/view.ts`, `lib/sales/cache.ts`, `components/sales/useStoreSales.ts`, `components/sales/SalesLine.tsx`, `tests/unit/sales-view.test.ts`, `tests/unit/sales-line.test.tsx`
- Modify:
  - `components/WeekScreen.tsx`: `<SalesLine household={household} />` right after `<UseUpLine …/>`.
  - `components/BottomNav.tsx`: also hidden on `/week/sales`.
  - `lib/signout.ts`: `/^basket:sales:/` joins `OWN_KEYS`.
  - `tests/unit/signout.test.ts`: one case.
  - `tests/unit/allergy-wording.test.ts`: add `lib/sales/view.ts`, `lib/sales/cache.ts` and `sourceFiles('components/sales')`.

**Interfaces:**
- Consumes: Tasks 4 and 5; `GROUPS`, `groupFor`, `roleOf`; `saveDraft` / `loadDraft`; `useOffline`; `todayIn`.
- Produces:
  ```ts
  // lib/sales/cache.ts
  export const salesKey = (householdId: string): string => `basket:sales:${householdId}`;
  export interface CachedSales { locationId: string; rows: StoreRow[] }
  export function saveSales(householdId: string, value: CachedSales): void;
  /** parseStoreRows on the way back; anything else → null. */
  export function loadSales(householdId: string): CachedSales | null;

  // lib/sales/view.ts (pure)
  export type SalesState = 'no_store' | 'loading' | 'none_yet' | 'nothing' | 'ready' | 'error';
  export interface SalesView {
    state: SalesState; sales: Sale[] /* ordered */; rows: StoreRow[]; checkedOn: string | null;
    stale: boolean; thin: boolean; offline: boolean;
  }
  export const STALE_DAYS = 9;
  export function salesView(o: {
    locationId: string | null; rows: StoreRow[] | null /* null: not answered yet */; failed: boolean; offline: boolean;
    cached: CachedSales | null; today: string; organicFirst: (food: string) => boolean;
  }): SalesView;
  /** The list's group order for a food (via roleOf → groupFor); for orderSales. */
  export function groupIndexOf(food: string): number;

  // components/sales/useStoreSales.ts
  /** Reads store_sales once per mount and when the household's store changes; keeps the last good answer for offline. */
  export function useStoreSales(household: Household): SalesView & { reload(): void };

  // components/sales/SalesLine.tsx
  export function SalesLine({ household }: { household: Household }): ReactElement | null;
  ```
- **`salesView` rules:**
  - `locationId` null → `no_store`, and no request is made.
  - `rows` null and not failed → `loading`.
  - Failed:
    - offline with a cache for the same `locationId` → the view from the cache, with `offline: true`;
    - otherwise `error`.
  - `[]` → `none_yet`.
  - Otherwise `sales = orderSales(bestForFood(rows, organicFirst), groupIndexOf)`. None → `nothing`; else `ready`.
  - `checkedOn` = the latest `seenOn`.
  - `stale` = more than `STALE_DAYS` days before `today`.
  - `thin` = `ready` and **every** sale is thin.
- **`useStoreSales`:**
  - Its `sb` is the browser client the app's hooks use.
  - On a good answer it calls `saveSales`.
  - `offline` comes from `useOffline()`, and `today` from `todayIn(household.time_zone)`.
  - `organicFirst = organicFirstFor(household.prefer_organic)`.
- **`SalesLine`:**
  - It renders only when the view is `ready`. In every other state, a failure included, it renders nothing, and it never blocks or errors the week.
  - It is styled like `UseUpLine`: `data-testid="sales-line"`, `<p className="min-w-0 flex-1 text-small text-ink-soft">{salesLine(sales)}</p>` and a `Link` "See" with `aria-label="See what’s on sale"` to `/week/sales` (`min-h-11`, ink, semibold).

- [ ] **Step 1: Failing tests.**
  - **`sales-view.test.ts`**, one case per rule:
    - `no_store`; `loading`; `error`;
    - offline with a cache for the same store → that store's sales with `offline: true`;
    - a cache for another store → `error`;
    - `none_yet`; `nothing` (rows with no real sale);
    - `ready` ordered by the live group order (a dairy sale after a produce sale);
    - `stale` at 10 days and not at 9;
    - `thin` true only when every sale is thin.
  - **`sales-line.test.tsx`** (jsdom, `useStoreSales` mocked as in `use-up-screen.test.tsx`):
    - `ready` with 11 sales → the text "On sale at Fred Meyer: a, b and 9 more" and a link to `/week/sales`;
    - `none_yet`, `nothing`, `error` and `no_store` → `container` empty.
  - **`signout.test.ts`:** `basket:sales:h1` is removed.
- [ ] **Step 2:** `npx vitest run tests/unit/sales-view.test.ts tests/unit/sales-line.test.tsx tests/unit/signout.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add lib/sales/view.ts lib/sales/cache.ts components/sales/useStoreSales.ts components/sales/SalesLine.tsx components/WeekScreen.tsx components/BottomNav.tsx lib/signout.ts tests/unit/sales-view.test.ts tests/unit/sales-line.test.tsx tests/unit/signout.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: one line on This week when something is really on sale" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: On sale this week — the screen and a food's sheet — review tier: **full**

**Files:**
- Create: `components/DinnerTiles.tsx`, `components/sales/useSalesScreen.ts`, `components/sales/SalesScreen.tsx`, `components/sales/SaleRow.tsx`, `components/sales/SaleSheet.tsx`, `app/(app)/week/sales/page.tsx`, `tests/unit/sales-screen.test.tsx`
- Modify: `components/use-up/UseUpDinners.tsx` (a thin wrapper over `DinnerTiles`; same test ids and behaviour)
- Test: `tests/unit/use-up-screen.test.tsx` and the use-up e2e run unchanged.

**Interfaces:**
- Consumes: Task 6's `useStoreSales`; Task 5's `saleDinners`, `SaleDinner`, `Skip`; Task 4's words; `planDinner`, `nextOpen`, `searchHref`, `USE_UP_COPY`, `isAddedLine`, `noOpenLine`; `useWeekData`, `listPlanMeals`, `listVerdicts`, `listDinnerDates`, `mealPhotoSrcs`, `listAlwaysHave`, `listUseUp`; `basketEntry`.
- Produces:
  ```ts
  // components/DinnerTiles.tsx — lifted from UseUpDinners, behaviour unchanged
  export function DinnerTiles(props: {
    dinners: { row: MealRow; line: ReactNode }[]; itemTestId: string; toastTestId: string; anywayLabel: string;
    photos: Record<string, string | null>; people: Person[]; verdicts: Verdict[]; dinnerDates: Dinner[]; today: string;
    nextNight: Day | null; offline: boolean; plan: (row: MealRow, acknowledged?: string) => Promise<PlanShow>;
  }): ReactElement;

  // components/sales/useSalesScreen.ts — thin wiring; every write is planDinner
  export interface SalesScreenData {
    view: SalesView & { reload(): void };
    dinners: SaleDinner[] | null /* null while the pool loads */; photos: Record<string, string | null>;
    people: Person[]; verdicts: Verdict[]; dinnerDates: Dinner[]; today: string; slot: string;
    nextNight: Day | null; everyNightPlanned: boolean; locationName: string | null;
    plan(row: MealRow, acknowledged?: string): Promise<PlanShow>;
  }
  export function useSalesScreen(household: Household): SalesScreenData;

  export function SalesScreen({ household }: { household: Household }): ReactElement;
  export function SaleRow({ sale, onOpen }: { sale: Sale; onOpen: () => void }): ReactElement;
  export function SaleSheet(props: { sale: Sale; dinners: SaleDinner[]; nextNight: Day | null; slot: string; onClose: () => void }): ReactElement;
  ```
- **The page** follows `app/(app)/week/use-up/page.tsx`: `getMyHouseholdOnce()` → `redirect('/onboarding')` when there is none, and `metadata = { title: 'On sale this week' }`.
- **`useSalesScreen`:**
  - `useWeekData` supplies the week, `weekMeals` and people.
  - The pool is `listPlanMeals`, `listVerdicts`, `listDinnerDates` and `mealPhotoSrcs`, read on open and on each `changes`, as `useUseUp` does.
  - `skip` = `{ alwaysHave: listAlwaysHave, useUp: listUseUp(week) }`. A failed read of either gives `[]` and never blocks.
  - `dinners = saleDinners(pool.rows, people, view.sales, skip, verdicts)`.
  - `nextNight = nextOpen(...)` at render, for display only. `plan` calls `planDinner`, which chooses the night again at the tap.
  - The screen does **not** mount `useWeekList`, so it makes no Kroger match or AI estimate request.
- **`SalesScreen` (artboards 02, 03, 06):** `ScreenHeader title="On sale this week" back={{ href: "/week", label: "Back" }}`, then:
  - **Under the title** (`text-small text-ink-soft`):
    - `storeLine(locationName, checkedOn, today)`;
    - then, each only when it applies and in this order: `SALES_COPY.thin`, `staleLine`, `offlineLine`.
  - **States** (artboard 06):
    - `no_store`: a card with `noStoreTitle` (semibold), `noStoreBody`, and a `ButtonLink` ghost "Open Household" to `/household`.
    - `none_yet`: `noneYetTitle` / `noneYetBody`.
    - `nothing`: `nothingTitle` / `nothingBody`.
    - `error`: `ErrorBanner message={SALES_COPY.loadFailed} actionLabel="Try again" onAction={view.reload}`.
    - `loading`: `Loading label="Loading sales"`, then each heading over `SkeletonLines lines={3} size="small"`.
  - **Dinners from the sales** (heading `text-heading`):
    - `DinnerTiles` with `itemTestId="sale-dinner"`, `toastTestId="sales-plan"` and `anywayLabel={USE_UP_COPY.anyway}`;
    - each tile's line is `data-testid="sale-saves"`: `<strong className="font-semibold text-sale">{strong}</strong>{joiner}<span className="text-sale">{rest}</span>` from `savesWords(saving)`;
    - the first 3 tiles show; then a `quietLink`-styled `button` `showAll(n)` when there are more, which shows them all;
    - `+` is off with no open night (the "Every night …" line from `noOpenLine`, as Use it up shows it) or offline;
    - with sales but no dinner: `SALES_COPY.noDinners`;
    - while the pool loads, `SkeletonLines`.
  - **What’s on sale:**
    - the heading with `foodsCount(n)` at the right (`text-small text-ink-soft`);
    - the sales under the live `GROUPS` titles (`groupFor(roleOf(food)).title`, as `text-label` uppercase-free headings), in `view.sales` order;
    - then `SALES_COPY.rule` in `text-small text-ink-soft`.
- **`SaleRow`:**
  - It is a full-width `button` (`min-h-14`, `data-testid="sale-row"`, `aria-label` `${capital(food)}, ${now}${per ? ' ' + per : ''}, usually ${usual}`).
  - On the left: `capital(food)` (`text-body font-semibold text-ink`), and under it `{name}{sizeText ? ' · ' + sizeText : ''}` in `text-label text-ink-soft line-clamp-2 break-words`.
  - On the right, in a fixed `w-28 shrink-0 text-right` column: `{now}{per ? ' ' + per : ''}` in `text-small font-semibold text-sale`, and `usually {usual}` in `text-label text-ink-soft`.
  - Then `Icon ChevronRight`.
  - A very long name takes two lines and then "…", and the price column keeps its width.
- **`SaleSheet`** (artboard 04): `Sheet label="On sale" title={capital(food)}`.
  - **The product line:** `{name} · {soldBy === 'WEIGHT' ? SALES_COPY.byPound : sizeText}`.
  - **Two boxes side by side:**
    - "This week": `bg-sale-tint`, label `text-label text-sale`, price `text-title font-bold text-sale`, `per` in `text-small`;
    - "Usually": `bg-sunk`, ink.
  - **`knowWords(sale)`.**
  - **"Your dinners that use it":** the `dinners` whose `saving.foods` include this food, as plain rows: the name (`text-body font-semibold`), then that food's `familyWords(part)`, with `strong` in `text-sale` when present and the rest after " · ". A dinner with no part for this food shows the name only. Hidden when there is none.
  - **With an open night:** a `ghostButton` link with `Icon Search` and `searchLabel(food)` to `searchHref({ day: nextNight, slot, foods: [food] })`, then `searchNoteFor(nextNight)` in `text-label text-ink-soft`. Both are hidden with no open night.

- [ ] **Step 1: Failing tests** (`sales-screen.test.tsx`, jsdom, `useSalesScreen` mocked):
  - **`no_store`:** "Pick your Fred Meyer first." and a link "Open Household" to `/household`.
  - **The other states:**
    - `none_yet` and `nothing` show their two sentences;
    - `error` shows "We couldn’t load the sales. Try again." and Try again calls `reload`;
    - `loading` shows "Loading sales".
  - **Ready, with 4 dinners:**
    - 3 `sale-dinner` tiles and "Show all 4"; tapping it shows 4;
    - the first `sale-saves` reads "Saves about $5 · chicken thighs, bell peppers";
    - the store line, the thin line and the rule line show;
    - "What’s on sale" and "2 foods".
  - **The rows:** a `sale-row` for "Chicken thighs" with "$1.99 a lb" and "usually $2.99". Tapping it opens the sheet with "This week", "Usually", the four-week sentence, "Your dinners that use it" with "Saves about $3 · 3 lb for your family", and a link "Search recipes with chicken thighs" whose `href` is `/week/add?day=wed&slot=dinner&q=chicken%20thighs`.
  - **No open night:** no search link, and the full-week sentence shows.
  - **Offline:** "You’re offline. These are the prices from Wednesday." shows, and every "+" is disabled.
  - **Stale:** "Prices were last checked Nov 18. They may have changed." shows.
  - **The wording rule:** no text matches `/safe|nut-free|free of|no allergens/i`.
- [ ] **Step 2:** `npx vitest run tests/unit/sales-screen.test.tsx tests/unit/use-up-screen.test.tsx`. Expected: the new file FAILS, and use-up passes.
- [ ] **Step 3: Implement.** Lift `DinnerTiles` first. Then run `use-up-screen.test.tsx`; it must pass untouched.
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/DinnerTiles.tsx components/use-up/UseUpDinners.tsx components/sales "app/(app)/week/sales/page.tsx" tests/unit/sales-screen.test.tsx
git commit -m "feat: On sale this week — your dinners from the sales, what's on sale, and how we know" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: Sales on search cards and in Plan my week — review tier: **full** (it edits the scorer)

**Files:**
- Modify:
  - `components/flags/FlagLines.tsx` (`cardLines` knows `onSale`);
  - `components/add-meal/SearchTab.tsx`, `components/add-meal/AddMealScreen.tsx`;
  - `lib/domain/plan.ts`, `lib/domain/plan-words.ts`;
  - `lib/plan/inputs.ts`, `lib/plan/draft-store.ts`, `components/plan/usePlanDraft.ts`.
- Test: `tests/unit/flag-lines.test.ts`, `tests/unit/plan.test.ts`, `tests/unit/plan-words.test.ts`, `tests/unit/plan-inputs.test.ts`, `tests/unit/plan-draft-store.test.ts`. New cases only.

**Interfaces:**
- Consumes: Task 5's `saleFoodsIn`, `planSaleFoods`; Task 6's `useStoreSales`; Task 4's `onSaleLine`, `capital`; `usesFoods`, `mealLines`, `singular`.
- Produces:
  ```ts
  // components/flags/FlagLines.tsx
  export type CardLine = "quick" | "usesUp" | "onSale" | "shares" | "made" | "allergy" | "dislike";
  // order: quick, usesUp, onSale, shares, made, allergy, dislike; with four or more, drop shares, then made, then onSale, then quick, then usesUp

  // lib/domain/plan.ts
  export type PointKey = … | 'sale';
  POINTS.sale = 4; POINTS.saleMax = 8;
  export interface PlanBase { … /** The sale foods this dinner uses (lib/plan supplies it); absent: none. */ onSale?(meal: Meal): string[] }
  // Point { key: 'sale', points: min(n × 4, 8), foods }

  // lib/domain/plan-words.ts
  /** "Chicken thighs are on sale", "Milk is on sale", "Chicken thighs and bell peppers are on sale" (first two foods). */
  export function saleWords(foods: string[]): string;

  // lib/plan/inputs.ts — planBase gains
  saleFoods?: string[];   // non-empty → onSale: (meal) => usesFoods(mealLines(meal), saleFoods)
  ```
- **Search cards:**
  - `AddMealScreen` calls `useStoreSales(household)` and passes `saleFoods = view.state === 'ready' ? view.sales : []` to `SearchTab`.
  - Per card, `onSale = saleFoodsIn(linesOf(option), saleFoods)`.
  - `MetaLine` gains `onSale: { strong; rest } | null`. It renders after `usesUp` and before `shares`: `data-testid="result-on-sale"`, `<strong className="font-semibold text-sale">On sale:</strong> <span className="text-sale">…</span>`.
  - The card's `aria-label` gains `, On sale: …` after the uses-up part.
  - No dollar amount (Q3 = A). The sort orders are unchanged. An allergen card shows it too.
- **The scorer:**
  - `Ctx` gains a memoised `onSale(m)`.
  - In `pointsFor`, right after the use-up point: `const sale = ctx.onSale(c.meal); if (sale.length > 0) add({ key: 'sale', points: Math.min(sale.length * POINTS.sale, POINTS.saleMax), foods: sale });`.
  - Every dinner that uses a sale food gets it. Buying more of a sale food is fine, so it is not once-a-week like Use it up.
- **The words:**
  - `reasonLine` pushes `saleWords(sale.foods)` **after "A regular" and before the verdict**, so artboard 05's "A regular · Chicken thighs are on sale" holds.
  - `whyLists` `forIt` gains `${saleWords(foods)} this week`, right after the use-up line.
  - `saleWords` uses "are" for two foods, or for one whose last word is plural (`singular(w) !== w`), else "is", with the first letter upper case.
- **`draft-store.ts`:** `POINT_KEYS` gains `sale: true`. A stored draft without it still parses.
- **`usePlanDraft`:**
  - `const sales = useStoreSales(household)`;
  - `saleFoods = sales.state === 'ready' ? planSaleFoods(sales.sales, { alwaysHave: raw?.alwaysHave ?? [], useUp: raw?.useUp ?? [] }) : []`, passed to `planBase`;
  - `ready` also needs `sales.state !== 'loading'`.
  - A sales answer that arrives after the first draft never reshuffles it (the live rule for late prices). An error or no store is `[]`, and the draft is as before.
  - Allergen dinners stay out by the live `runs()`.

- [ ] **Step 1: Failing tests.**
  - **`cardLines`:**
    - `{ quick, usesUp, onSale, shares }` → `['quick', 'usesUp', 'onSale']`;
    - `{ usesUp, onSale, made, allergy }` → `['usesUp', 'onSale', 'allergy']`;
    - `{ quick, onSale, allergy, dislike }` → `['onSale', 'allergy', 'dislike']`.
  - **`plan.test.ts`:**
    - with `onSale` returning `['chicken thighs']` for jambalaya, its points include `{ key: 'sale', points: 4, foods: ['chicken thighs'] }`;
    - three foods → 8;
    - two equal dinners, one on sale → the sale one is drafted first;
    - an allergen dinner that uses a sale food is still never drafted;
    - without `onSale`, every existing case is unchanged.
  - **`plan-words.test.ts`:**
    - `saleWords(['chicken thighs'])` → "Chicken thighs are on sale"; `(['milk'])` → "Milk is on sale"; `(['rice'])` → "Rice is on sale"; `(['chicken thighs','bell peppers','eggs'])` → "Chicken thighs and bell peppers are on sale";
    - `reasonLine` with `regular` + `sale` + `all_liked` → "A regular · Chicken thighs are on sale";
    - `whyLists` has "Chicken thighs are on sale this week".
  - **`plan-inputs.test.ts`:** `planBase({ …, saleFoods: ['chicken thighs'] }).onSale!(jambalaya)` → `['chicken thighs']`; with `[]`, `onSale` is undefined.
  - **`plan-draft-store.test.ts`:** a draft with a `sale` point round-trips; an older draft without one still loads.
- [ ] **Step 2:** `npx vitest run tests/unit/flag-lines.test.ts tests/unit/plan.test.ts tests/unit/plan-words.test.ts tests/unit/plan-inputs.test.ts tests/unit/plan-draft-store.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run the same command. Expected: PASS. Then the four checks.
- [ ] **Step 5: Commit**

```bash
git add components/flags/FlagLines.tsx components/add-meal lib/domain/plan.ts lib/domain/plan-words.ts lib/plan components/plan/usePlanDraft.ts tests/unit
git commit -m "feat: search cards name what's on sale, and Plan my week favours it" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 9: End to end — review tier: **full**

**Files:**
- Create: `e2e/helpers/sales.ts`, `e2e/sales.spec.ts`
- Modify:
  - `e2e/screens/later.ts`: add `{ name: "sales", path: "/week/sales", setup: (page) => expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible() }`.
  - `playwright.config.ts`: `android-small`'s `testMatch` becomes `/(layout|plan-week|use-it-up|sales)\.spec\.ts/`.

**Interfaces:**
```ts
// e2e/helpers/sales.ts
export const SALE_STORE = { id: "70100112", name: "Fred Meyer - Tacoma-Sprague" };
/** Sets the household's store through the member's own session (column grant from 0004). */
export async function useStore(email: string, store: { id: string; name: string }): Promise<void>;
/** POST /api/cron/basket for the sale store only, until it answers stopped: 'none_due' (at most 6 calls); returns the last answer. */
export async function runBasketCheck(request: APIRequestContext): Promise<{ stopped: string }>;
export const PAID = ["/api/recipes/search", "/api/estimates", "/api/kroger/match", "/api/meals/draft", "/api/plan/new-recipes"];
```

**Header:**
- `test.use({ serviceWorkers: "block" })`. `beforeEach`: `routeFoodImages(page)`.
- `android-small` runs only test 10 (the `test.skip` line from `use-it-up.spec.ts`).
- Every test makes its own household with `createHousehold`. Only `SALE_STORE` is ever checked. Two tests running the check at once is harmless: rows are kept `on conflict do nothing`, and each loops to `none_due`.

**Tests:**
1. **No store.** `/week/sales` shows "Pick your Fred Meyer first." and "Open Household" (`href="/household"`). `/week` has no `sales-line`.
2. **No prices yet.** `useStore(email, { id: "70199999", name: "Fred Meyer - Test" })`. `/week/sales` shows "No prices for your store yet." `/week` has no `sales-line`.
3. **The check, the line and the screen.**
   - Seed `jambalaya` and `pilaf` with `seedFavorites`. Then `useStore(email, SALE_STORE)` and `runBasketCheck(request)` → `none_due`.
   - On `/week`, `sales-line` starts with "On sale at Fred Meyer:" and contains "chicken thighs". **See** leads to `/week/sales`.
   - Then `page.goto("/week/sales")` with the `PAID` recorder on:
     - the store line matches `/^Fred Meyer · Tacoma-Sprague · prices checked \w+$/`;
     - the thin line shows;
     - the first `sale-dinner` is "Chicken sausage jambalaya", whose `sale-saves` matches `/^Saves about \$\d+ · chicken thighs, bell peppers$/`;
     - "Broccolini quinoa pilaf" is not listed;
     - `sale-row` "Chicken thighs" shows "$2.99 a lb" and "usually $3.99", and "Bell peppers" shows "$0.79 each";
     - no row reads "Pasta" (5% off in the fake);
     - after 2 s the `PAID` list is empty.
4. **The sheet and the search box.** Pin Sunday (`pinToday(page, "sun")`) and run the check. Tap "Chicken thighs":
   - the sheet shows "This week" with "$2.99", "Usually" with "$3.99", "This is the first week we’ve watched this, so for now it’s compared with today’s regular price.", "Chicken sausage jambalaya" with `/Saves about \$\d+ · \d+ lb for your family/`, and "Opens Sunday’s search with it typed in.";
   - tapping **Search recipes with chicken thighs** lands on Add a meal with "What’s for dinner?" holding "chicken thighs";
   - after 2 s, no `/api/recipes/search` request has gone out.
5. **Add.** Pin Sunday and run the check. Tap "Add Chicken sausage jambalaya to Sunday" → `sales-plan` reads "Added Chicken sausage jambalaya to Sunday." On `/week`, `day-row-sun` shows it.
6. **Allergies (owner Q1).**
   - `createHousehold` with `FAMILY` where Daughter has `allergies: ["bell pepper"]`. Seed jambalaya, use the sale store, pin Sunday, run the check.
   - "+" opens the sheet with `allergy-box`, and there is no Sunday row. "Pick a different dinner" closes it, still with no row.
   - "+" again, then **Add anyway** → "Added Chicken sausage jambalaya to Sunday."
   - No screen text matches `/safe|nut-free|free of|no allergens/i`.
7. **Search card.** Sale store and check. `/week/add?day=thu&slot=dinner`, then search "tacos" → the "Chicken tacos" card's `result-on-sale` reads "On sale: chicken thighs", with no `$` in it.
8. **Plan my week.** Seed jambalaya, pilaf and `falafel`, use the sale store, run the check, and open `/week/plan`. The `plan-night-*` holding "Chicken sausage jambalaya" reads `/are on sale/`.
9. **The door is locked, and stores stay apart.**
   - `request.post("/api/cron/basket")` with no header → 401; with `authorization: "Bearer nope"` → 401.
   - `clientFor(email)`:
     - `.from("store_basket_prices").select("upc")` → an error;
     - `.rpc("basket_write", { secret: "x".repeat(40), loc: SALE_STORE.id, rows: [], missed: [] })` → an error;
     - `.rpc("store_sales", { h: <another test household's id> })` → an error whose message contains `not_member`.
   - A second household on Tacoma-Stevens (`useStore` with `70100390`) sees `none_yet`: the sale store's check wrote nothing for it.
10. **Both looks, 360 px.** For `light` and `dark` (`setLook`) at 360×780, after the check, with one dinner:
    - `document.documentElement.scrollWidth <= 360`;
    - each `sale-row` is at least 44 px high, and its price column stays inside the viewport;
    - "+", "See", "Show all" (when shown) and the sheet's search link are at least 44 px both ways;
    - screenshots go to `e2e/screenshots/{project}/sales-{look}.png` (full page) and `sale-sheet-{look}.png`.

- [ ] **Step 1:** Write the helper, the spec, and the `later.ts` and `playwright.config.ts` lines.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/sales.spec.ts`. Expected: PASS on every project. The local vault must already hold the seed secret (Task 1 Step 2, controller).
- [ ] **Step 3:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/use-it-up.spec.ts e2e/plan-week.spec.ts e2e/fits-this-week.spec.ts e2e/fred-meyer-prices.spec.ts e2e/fred-meyer-cart.spec.ts e2e/prefer-organic.spec.ts e2e/layout.spec.ts e2e/family-flags.spec.ts`. Expected: PASS.
- [ ] **Step 4: Commit.** The commit body says that "nothing really on sale", stale and offline states are covered by Task 6 and 7 unit tests only, because the fake has one sale store.

```bash
git add e2e/helpers/sales.ts e2e/sales.spec.ts e2e/screens/later.ts playwright.config.ts
git commit -m "test: Cook from the sales end to end — the check, the screen, the sheet, the warning, the locked door, both looks" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 10: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1: Doc edits.**
  - **`premium-pass.md`.** After the "Phase (e) rollout list", add "**Phase (d) rollout list** (added by family phase (d) Task 10)". Each item is shot and checked in Butter and in Cast Iron:
    - the sale line on This week;
    - On sale this week: the store line, the dinner tiles with "Saves about", "Show all", the grouped sale rows, the rule line, and every state on artboard 06;
    - the sale sheet's two price boxes, sale tint against sunk;
    - "On sale:" on search cards;
    - the sale reason in the Plan my week draft.
  - **`basket-design.md` §8.** After the "Real deal" bullet, add: "2026-12 (family phase d): the usual price is the median of what the product actually cost in each earlier week of the last 60 days (the sale price if it had one, else the regular price), never the regular tag; under four weeks of history a sale is compared with today's regular price and says so. See docs/superpowers/specs/2026-11-26-family-phase-d-design.md."
  - **`post-launch-backlog.md`**, under "Deferred minors to do later", one line: "Cook from the sales (phase d): the household's own `price_observations` are still unused (a 'price you usually pay' on the list could read them); more than 10 stores; a 'coconut' qualifier so milk sales stop finding coconut-milk dinners by name; the sale food's '+' inside its sheet."
  - **`package.json`.** `"version": "0.5.0"`, the next minor after main's 0.4.0.
- [ ] **Step 2:** Run the four checks, then commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Cook from the sales in the redesign rollout list and the design doc; version 0.5.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller): whole-branch review** on the advisor model, against the Review Focus list. Read 0023 line by line for the secret boundary. The gates:
  - **By reading:**
    - only `app/api/cron/basket/route.ts` reads `CRON_SECRET`;
    - only `lib/sales/refresh.ts` calls the three cron functions;
    - only `saleOf` decides a sale;
    - `components/sales` writes only through `planDinner`;
    - `UseUpDinners` behaves as before.
  - `git diff 4a089b9 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|[0-9.]rem\b|env\('` finds nothing outside tests.
  - `git ls-files .superpowers` is empty.
  - The full suite runs once: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
  - `family-d` is pushed and CI is green on all three shards. Note the e2e time against the 40-minute shard limit.
  - Then tag `d-ready`.

---

## Release (controller only)

Releases follow the owner's standing approval. Every production write through the Supabase or Vercel MCP may ask the owner to tap a confirmation on the phone. If one is cancelled or refused, stop, say so, and wait. Never route around it.

**Stage 1 — collection only (recommended right after Task 3 is reviewed).**
- Main gains only Tasks 1–3. Nothing on screen changes.
- The scheduler starts building history now, and four weeks of history is what turns on the full rule. Tomorrow, Wednesday 2026-12-02, starts an ad week.
- If Stage 1 is skipped, do every step below once, at Stage 2.

0. **Bring main in.** If `origin/main` moved past `4a089b9`, run `git merge origin/main` (never rebase). If a new `0023_*` arrived, renumber this file and its header before anything is applied. Run the four checks, push, and wait for CI to go green.
1. **Apply 0023, BEFORE the deploy.**
   - `list_migrations` shows 0022 and not 0023.
   - Apply the file with `apply_migration` (name `store_sales`). **The owner taps the confirmation.** If the 5 s lock timeout fires, nothing was applied, so try again a little later.
   - Record it: `insert into supabase_migrations.schema_migrations (version, name) values ('0023', 'store_sales') on conflict do nothing;`.
   - Check it:
     - `select extname from pg_extension where extname in ('pg_cron','pg_net')` → 2 rows;
     - `select jobname, schedule from cron.job where jobname like 'basket-%'` → the 3 jobs;
     - `relrowsecurity` true on both tables;
     - **through the API** as a signed-in user, `rpc store_sales` for their household → `[]`, not an unknown-function error. If the API does not know it, run `notify pgrst, 'reload schema';`;
     - `get_advisors` (security) lists only the three intended "anon can execute a security definer function" notes, for `basket_due`, `basket_spend` and `basket_write`. Record why in the ledger.
2. **Secrets.** The value is never typed, printed, logged or written down.
   1. In SQL: `select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret') where not exists (select 1 from vault.secrets where name = 'cron_secret');`. The value is born inside Postgres, so it is not in the statement text.
   2. Read it once, `select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'`. Pass it straight to the Vercel MCP `create_project_env`: project `prj_mkYB01zbXeDIjprH7IUiKppf1Lg8`, team `team_N78d1B8FuP9f9wlxpl6gxBTw`, key `CRON_SECRET`, type `sensitive`, target `production` only, comment "Cron secret for /api/cron/* (same as vault cron_secret); server only".
      - Do not echo it in chat, the ledger, a commit or a report.
      - If either tool refuses, stop and ask the owner.
   3. Do **not** set vault `app_url` yet, so the jobs keep returning early until the route is live.
3. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-d && git push origin main`. The deploy picks up `CRON_SECRET`, which was set before it.
4. **Verify the deploy.**
   - The production deployment reaches READY.
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - `curl -s -o /dev/null -w '%{http_code}' -X POST https://basket-ashy.vercel.app/api/cron/basket` → `401` (no header). That shows the route exists and refuses without the secret.
5. **Turn the scheduler on.** `select vault.create_secret('https://basket-ashy.vercel.app', 'app_url') where not exists (select 1 from vault.secrets where name = 'app_url');`.
6. **The first run, by hand.**
   - `select public.basket_tick();`, then after about 60 s, `select status_code, content from net._http_response order by created desc limit 1;`. Expect 200 and `{"looked":40,…,"stopped":"done"}`, or `none_due` if no household has a store.
     - A 401 means the two secrets differ: redo step 2.2.
     - A 403 or an HTML login page means Deployment Protection covers production: stop and tell the owner.
   - `select location_id, count(*) from public.store_basket_prices where seen_on = (now() at time zone 'America/Los_Angeles')::date group by 1;` → the family's store has about 40 rows ×1–5 products.
   - `select calls from public.kroger_global_calls where day = (now() at time zone 'utc')::date;` rose by 40.
   - `get_runtime_logs` shows one `basket check` line with counts only. Search the logs for `Bearer`: nothing.
7. **The first scheduled run.**
   - The next one is :07 past the hour (UTC) on a Wednesday or Thursday, otherwise 14:37 UTC.
   - Afterwards:
     - `select status, return_message, start_time from cron.job_run_details where command like '%basket_tick%' order by start_time desc limit 3` → `succeeded`;
     - the newest `net._http_response` is 200;
     - the store's row count grew, or the answer was `none_due` once the week is complete.
   - On the following Thursday, check that the family's store has every basket food once for this ad week (`count(distinct food)` ≈ `BASKET.length` minus misses).

**Stage 2 — the screens (after Task 10's gates).**
1. Steps 0, 3 and 4 above, with this addition: signed in on production, `/week/sales` loads and `/week` still loads.
2. **Tell the owner**, in plain words:
   - **What to tap:** This week → under the dinners, "On sale at Fred Meyer: …" → **See** → tap a food → **+** on a dinner.
   - **What to expect:** "For the first few weeks a sale is compared with today's regular price; from about week five it's compared with what the food really cost."
   - **What departs from the approved design:**
     - The dinners show as Favorites tiles in two columns, as on Use it up, not single rows, and without the swap line.
     - A food's sheet lists its dinners with their saving, but "+" is on the main screen, not inside the sheet.
     - The foods are grouped under the shopping list's own headings ("Meat and seafood", "Dairy and eggs", …).
     - Foods you always have, or are using up this week, don't count toward "Saves about".
     - With Prefer organic on, a sale on a non-organic product of an organic kind of food is named but not counted in dollars.
     - Plan my week waits a moment for the sales before it drafts.
   - **The first thing to watch for:** a dinner listed for a sale food it only resembles by name (for example milk and coconut milk). It shows "On sale: milk" with no dollar amount, because dollars need an exact match.

---

## Changes from the designers' plan

1. **Base, branch and order.** Built on `family-d`, cut from live `main` at `4a089b9`, with (a), (b), (c) and (e) live. Phase (c) Q1 = A moved the weekly collection here: it is Tasks 1–3 and can ship alone as Stage 1. The old "Stream 1 after (e)'s Task 8" guards, and the "Step 0 checks 0008 and 0012", are gone. Tasks 6–8 run one after another. *Why:* live main, and one `.next`.
2. **Migration 0013 → 0023.**
   - It is additive and re-runnable. It opens with `set local lock_timeout = '5s'`, and its header carries the `psql -1` command, the `schema_migrations` record and the anon-grant note.
   - The extensions name their schemas (`pg_catalog`, `extensions`).
   - Jobs use `cron.schedule`'s replace-by-name instead of unschedule/schedule.
   - `basket_due` gains `only_loc`.
   - `store_sales` returns the latest ad week only.
   - pgTAP grows by 42.
   - *Why:* 0020–0022 set this standard, and 0013–0015 are taken by the other phases' numbering.
3. **Scheduler.** Supabase `pg_cron` + `pg_net` calling `/api/cron/basket`, justified at the top, not Vercel Schedules. Times are in UTC. Vault `app_url` is set only after the deploy, so nothing calls a route that does not exist yet. *Why:* owner Q7 = A, the cadence, and phase (g).
4. **The secret.**
   - The route compares sha256 digests with `timingSafeEqual`, so the length leaks nothing.
   - The secret is born inside Postgres and copied once to Vercel. It is never in SQL text.
   - `e2e-local.sh` fails a build whose browser bundle contains it.
   - The local and CI vault get it from `supabase/seed.sql`, run explicitly in CI and by the controller locally (no `db reset`).
   - *Why:* the brief's "never in the bundle or the logs".
5. **Kroger.**
   - No new key: the live app credentials (`KROGER_CLIENT_ID`, `KROGER_CLIENT_SECRET`, `product.compact`) are already set for production.
   - `KrogerHttpError` carries the status, so a 429 stops the batch at once, another 4xx is marked missed, and three failures stop the call.
   - Up to five relevant products per food (the list's `poolOf`), not three, so organic products are kept for Prefer-organic households.
6. **e2e isolation.** The fake gains per-store sale fixtures at Tacoma-Sprague (`70100112`), a store no other spec uses. The check runs with `only` that store, and the fake chicken thighs at Tacoma-Stevens are unchanged. *Why:* the table is shared per store, and CI runs three shards. A check for every store would hand another spec's Plan my week a sale point.
7. **Design system.** The old plan's inline hex (`#8A2C06`, `#EEF0ED`, …) and "No dark styles" are removed. Sale text uses the live `text-sale` / `bg-sale-tint` tokens, already contrast-tested in both looks. Every artboard colour is mapped. *Why:* the redesign shipped, and raw hex fails `design-guard.test.ts`.
8. **Groups.** The foods sit under the list's live headings (`GROUPS`), not the four artboard headings. Basket entries carry a `Role` instead of a four-way group. *Why:* the spec says "grouped as the list groups them", and the live list's headings changed.
9. **Matchers.**
   - Finding dinners, search cards and the Plan my week point use (e)'s generous `usesFoods` (over `mealLines`, or raw card lines).
   - Dollars use `sameFood` (coversItem's word rule without its pantry refusal), so "chicken broth" and "coconut milk" never save.
   - The old plan used `coversItem` for dollars, which never matches pantry or frozen rows, so black beans or pasta on sale would never have saved anything.
10. **What saves nothing.** Foods the household always has, or is using up this week, are neither counted nor named. The old plan used the list's "I have it" flags, which an unplanned dinner does not have, and reading them would mount `useWeekList` (Kroger and AI calls).
11. **Prefer organic (brief).** For an organic-first household and an organic-kind food, an organic sale product stands for the food when one is on sale. Otherwise the food is named and counted at $0, and gets no plan point.
12. **Dinners as tiles, shared.** "Dinners from the sales" reuses Use it up's tile grid, lifted into `components/DinnerTiles.tsx`; `UseUpDinners` becomes a wrapper. "+" is `planDinner`: the allergy warning (owner Q1), the night chosen at the tap, the same sentences. The swap line is not on tiles, as on Favorites and Use it up. The old plan's `FavoritesBrowser` props (`order`, `extraLine`, `limit`) do not exist live.
13. **The sheet has no "+".** Its dinners are plain rows with that food's saving. *Why:* the allergy warning is itself a sheet, and the live app never stacks one sheet on another.
14. **Plan my week.** Live phase (c) has no `sale` slot (its change 11 left it to here). This phase adds `PointKey 'sale'` (+4 a food, up to +8), `PlanBase.onSale`, the words (after "A regular", matching artboard 05) and `POINT_KEYS`. The draft waits for the sales read, and a late answer never reshuffles it.
15. **Search cards.** `cardLines` gains `onSale` inside the three-line budget, dropped after shares and made.
16. **Which week is shown.** `store_sales` returns the latest ad week that has rows (within 21 days), never a mix. "Stale" means older than 9 days. The thin line shows when every sale is thin.
17. **Offline.** The last good answer is kept as `basket:sales:{household}` (via `saveDraft`) and cleared on sign-out.
18. **The page hides the bottom nav**, as Use it up does.
19. **Size and release.** Ten tasks, each ending with the four checks and one commit. The release is controller-only, in two stages, with 0023 applied by hand before the deploy and the first run verified through `net._http_response`.

## Owner must do

1. **Tap to approve** when the controller applies migration 0023 to the live database. It is the same kind of confirmation as for phases (c) and (e), and it may ask once more for the two vault entries and the one Vercel setting.
2. **Nothing to set up yourself.** No new account and no new Kroger key: the app's Kroger keys are already in Vercel. The controller creates the one new secret (`CRON_SECRET`) and its database copy, and never shows it to anyone.
3. **Nothing to decide about timing.** The weekly price check ships on its own first (Stage 1), with nothing new on screen, so price history starts as early as this Wednesday and "real sale" is fully honest weeks sooner. You'll be told when it starts.
4. After Stage 2, try it once: This week → **See** on the sale line → tap a food → **+** on a dinner, and tell us if a "Saves about" looks wrong.
