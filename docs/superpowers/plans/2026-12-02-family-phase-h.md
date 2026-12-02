# Family Phase (h) — Breakfasts, Lunches and Lunchboxes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The household sets up its usual weekday breakfasts and one lunchbox per child once. From then on they go into every week's list and budget in the right amounts, and lunchboxes skip the days marked "No school" that week (**h1**). Then breakfast and lunch can be turned on for the week screen, to see each day and pick something else for a day (**h2**). h1 and h2 are two releases; h1 ships on its own.

**Architecture:**
- **Amounts (pure).** `lib/domain/basics.ts` turns the picks, the days, this week's days off and the people into a day-by-day plan and a list of `ScaledLine`s. `lib/domain/basic-picks.ts` holds the built-in picks as data. No AI.
- **One seam into the list.** The lines ride in `ListInputs.extra` and are added to `scaled` in `buildList` (`lib/useWeekList.ts:167`). Everything after that seam is unchanged and applies to them as to any dinner food: merging into one row per food, count rounding, store assignment (`storeFor`), Fred Meyer lookups through the existing capped match path, AI estimates through the existing capped estimate path, "I have it", use-it-up (`coveringFoods`), "on sale", the Safeway estimate marking (`safewayCounted`, `safewayNote`), the cart review and the Instacart send. Plan my week's costs (`lib/plan/cost.ts`) build from the same `raw`, so its budget includes them too.
- **Only slots that are on are bought, from h1.** `listWeekMeals` reads every slot, so h1's list passes the freshly read `households.slots` to `weekEntries` (Task 3). A `week_meals` row in a slot that is off (or left behind by a reverted h2) never buys food.
- **Package-friendly amounts.** The package maths (`lib/domain/packages.ts`) ignores `slice` and assumes 1 g/ml for unknown foods, so built-in picks are written in ounces, cups of foods with a known density, or `each` only for foods with a known item weight (Task 1 adds the missing weights to `lib/domain/density.ts`). Task 3 pins the package counts for a full week.
- **Data.** One additive migration, **0025** (table `basics`, `weeks.days_off`). h2 needs **no** migration: `households.slots` and its update grant exist since 0001, and `setWeekMeal` already checks the slot.
- **Screens.** h1: a "Breakfasts and lunches" section on Household with one editor sheet, a card under the dinners on This week, and a school-days sheet. h2: two switches, a Dinners · Breakfasts · Lunches control, and one-column day lists for breakfasts and lunches beside the existing dinner pinboard.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4 (`--bk-*` tokens, `components/ui`), Supabase (Postgres, RLS, Realtime), Vitest, Playwright, pgTAP. No new dependencies.

**Spec:** `/home/claude/basket-redesign/family/h/design.md` and `questions.md`, with the owner's answers (Dec 2, all A): 1A two releases, h1 the usuals and h2 day by day; 2A Basket takes turns through the picks; 3A one main, two sides and one snack for every child; 4A a day off applies to every child, and each child keeps their own usual school days. Mockups: `h-mockups.png` and `canvas/project/01…09-*.dc.html`. Use them for layout and words only. Their hex colours, their "light only" note and their row-style week are superseded by the shipped Butter / Cast Iron tokens and the shipped pinboard week. Task 7 copies the two spec files into `docs/superpowers/specs/`. **The spec binds.** This plan decides only what the spec leaves open. If an executor finds the two disagree, stop and tell the controller.

**Base.** `family-h` from live `main` at `12b8364` (0.7.0). Migrations 0001–0023 are in production and frozen. Phase (g) is built in parallel and takes **0024**. This phase takes **0025**. Never write a 0024 or 0026 file.

**What changed since the designers' plan (2026-11-26), checked against today's code:**
- **Migration number** 0015 → **0025**. 0010–0015 were never used. Style is 0020/0022's: re-runnable, `set local lock_timeout = '5s'`, no `begin`/`commit`, applied by hand with a `schema_migrations` insert.
- **Look.** The redesign shipped. No hex, no inline colours (`#A6261B`, `#EEF0ED` in the old plan are gone). Use tokens: `text-error`, `bg-error-tint`, `bg-sunk`, `border-line`, `border-line-strong`, `text-ink-soft`. `pillButton`/`primaryButton` no longer exist: use `Button`/`ButtonLink` (`variant="main"` / `"ghost"`), `TextField`, `Segmented`, `Switch`, `Sheet`, `ErrorBanner`, `SkeletonLines` from `components/ui` and `components/Sheet`.
- **The week is a pinboard**, not day rows. There is no `DayRow.tsx`: an empty day is `components/week/OpenDay.tsx`, a planned day is `MealTile`, tonight may be `TonightHero`. The section is `<section aria-label="Dinners">` with `BusyLine`, `UseUpLine` and `SalesLine` under the grid. h2 does not restyle the pinboard. It shows breakfasts and lunches as one-column day lists of their own.
- **Allergy lines** come from phase (a)'s shipped `findFlags` and `flagCopy`, one line per flag per pick (`pickAllergyLines`, Task 4), drawn by `components/basics/PickFlagLines.tsx` in `FlagLines`' look. `FlagLines` itself is not used for picks: with two or more allergy flags it switches to `allergyCopy`, whose body says "This recipe lists…", and a pick is not a recipe. The wording is `flagCopy`'s card wording: "Tree nut allergy: Daughter (4)" / "Trail mix often has tree nuts. Check labels." (trail mix is an "often has" food in `lib/domain/families.ts`). The design's sample "Trail mix lists almonds" is not produced (a built-in pick has no ingredient list), and no second word list is written. The gaps the matcher has on packaged foods (frozen waffles, granola bars, cereal) are closed in the one shared list (Task 4). A dislike reads "Has yogurt. Son won’t eat it.", exactly as the design. A child with any allergy also gets one standing line, "Packaged foods vary. Check every label.", whether or not a pick matched.
- **Cleaned food names.** The ingredient-name hotfix (`lib/domain/food-name.ts`, `cleanFoodName`) runs on every saved food name. Every pick's food names go through it too (Task 1).
- **Stores.** Store naming from the chain, Safeway counted at Basket's estimate and marked in every total (`safewayCounted`, `safewayNote`, `listTotals`), Instacart send: all downstream of `buildList`, so nothing in this plan calls them. Tests pin that lunchbox foods behave the same (Task 3).
- **Sales** (0023, `lib/sales`): the list's "on sale" mark is per row, so it covers lunchbox foods with no change.
- **Cook mode** (`lib/cook`, `/cook`) reads a meal, not a slot. A breakfast picked in h2 can be cooked like any meal. Nothing changes there.
- **Countable rounding** (`roundUpCount`, `lib/domain/units.ts`) ships in 0.7.1 on `family-polish`. The list already rounds counts up once per row (`lib/domain/list.ts:100`). Anywhere this phase shows an amount it uses `<Qty q={roundUpCount(q)} />` once 0.7.1 is merged. Before that merge, use `formatQuantityRoundedUp`, which already exists.
- **Household is a stale prop.** `useWeekList` and `useWeekData` get the page's `household`. h2 must read `slots` fresh in each load, as `useWeekData` already reads `busy_days` (`components/useWeekData.ts:51`).
- **`slots[0]` is read as the dinner slot** in `WeekScreen`, `FavoritesScreen`, `FavoritesBrowser`, `AddMealScreen`, `usePlanDraft`, `useSalesScreen`, `useUseUp` and `useDinnerToAsk`. h2's writer keeps `'dinner'` first, always.
- **Phase (b) helpers** exist: `cleanDays` (`lib/domain/busy.ts`), `weekEntries` (`lib/list/entries.ts`), and the read-apply-verify write in `lib/db/queries/busy.ts` (`setBusyChoice`), which `setDayOff` copies.

## Global Constraints

- Read `AGENTS.md` first. Check `node_modules/next/dist/docs/` before touching `searchParams`, route pages or `metadata`.
- **Secrets and files.** No service-role key. No secrets in client bundles. Never open, cat, grep or source any `.env*` file. Search only `app`, `components`, `lib`, `tests`, `e2e`, `supabase`, `scripts` and `docs`.
- **Database.** Every call uses the signed-in user's session and RLS. Migrations only add. 0025 is re-runnable (`if not exists`, guarded `do` blocks, `drop policy if exists` before `create policy`), starts with `set local lock_timeout = '5s'`, and has no `begin`/`commit`. The new table has RLS, grants by name (0009 removed default grants), and pgTAP proving another household can't read or write it.
- **No AI and no new paid call.** No task adds a fetch to an outside service. New foods are priced only by the existing paths (`requestMatches` → `/api/kroger/match`, `requestEstimates` → `/api/estimates`), each already capped and guarded. Tests make no paid call: unit tests stub nothing outside, and e2e runs only through `scripts/e2e-local.sh`, which sets `AI_FAKE=1 KROGER_FAKE=1 INSTACART_FAKE=1`.
- **Kids' data stays in the household.** `basics` holds only days and picks. A line's `sources` (which say "Son’s lunchbox") never leave the phone. Today's senders already send only `{ canonical, qty }` (estimates), `canonicals` (matches), `{ canonical, text, qty }` (Instacart) and `{ key, upc, quantity }` (cart); no task widens any of them.
- **Money.** Breakfast and lunchbox foods reach the list only as `ScaledLine`s in `ListInputs.extra`. Whole packages, cents, rounding and estimate marking come from existing code, never from this plan's code. A food from a basic and the same food from a dinner are one row. A list cached before this release has no `extra`, which is read as `[]`.
- **Allergy wording.** Allergy and won't-eat lines on picks come from `findFlags` and `flagCopy`, one per flag, each naming its pick, never "This recipe". Strings "safe", "nut-free", "allergen-free", "no allergens" and "free of" never appear in this phase's files. Basket never says a lunchbox is safe. An allergen pick can still be picked (design; no confirm sheet, ruled with conditions), and its line stays on the editor, the Household row, the h1 week card and (h2) that day's lunchbox line. A child with any allergy sees the standing line "Packaged foods vary. Check every label." in their lunchbox editor and on the week card; breakfasts show it when anyone has an allergy. An allergy line never waits on a request that can fail quietly: the editor does not open until people have loaded. `tests/unit/allergy-wording.test.ts` gains this phase's files in `strict`.
- **Design guard.** No hex, no rem and no `env()` in `.ts`/`.tsx`. Brackets only as `--bk-` tokens. Accent only where allowed: a sheet's one main action (`Button variant="main"`: the editor's Save, the school-days sheet's Done), the active tab, and the "Tonight" label. Everything else is `ghost`, ink or tokens. Targets ≥ 44 × 44. Inputs use `TextField`. No sideways scroll at 360 px. Both looks: Butter and Cast Iron. Reduced motion: no motion beyond `components/ui`'s own. Icons from `lucide-react` through `Icon` (no inline `<svg>`): `Soup` (breakfasts), `Backpack` (lunchboxes), `CalendarDays` (school days), `TriangleAlert` (through `FlagLines`). `design-guard.test.ts`, `allergy-wording.test.ts`, `typography.test.ts` and `tokens.test.ts` stay green with no new exemptions.
- **Copy** is fixed where quoted, with curly apostrophes. A shared name is written with its age through `personLabel` ("Daughter (4)").
- **No nagging.** Nothing prompts anyone to set this up outside Household. The week always opens on Dinners.
- **Limits.** At most 24 picks in a basic, 6 foods in a pick, pick names 1–60 characters after trimming, amounts above 0 and at most 1,000. Lunchboxes are for people under 18.
- **Tests.** Existing tests keep passing. An existing assertion changes only where a task says so, and each change is listed in that commit's body. Every task ends with `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks") and one commit. pgTAP runs with `npx supabase test db` when the local stack is up, otherwise in CI. e2e runs only through `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`, in all three projects of `playwright.config.ts` (WebKit `iphone-17`, Chromium `pixel-7` and `android-small`).
- Steps marked **controller** or **owner** are not the implementer's.

**Commit trailers** (last paragraph of every commit):

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

## Review Focus

1. **The amounts and the packages.** Five school days with two mains give three of one and two of the other. Two sides a day come from three picks. A day off removes exactly that day's foods. A child with Tuesday and Thursday only. A week that starts on Wednesday. Breakfast for this family is 3.8 portions, and Mom's share of the bacon is not bought. The same food from a breakfast, two lunchboxes and a dinner is one row with the sum, rounded up once. Fifteen lunchboxes of sandwiches buy enough loaves, and a week of cereal buys two or three boxes, not fourteen. A person expects the list to match what they will pack. *(Task 1 unit, Task 3 through the real `buildList` and `packagesNeeded`, Task 7 e2e.)*
2. **Things that must not buy food, and a week that must not look cheaper.** A basic with no picks or no main. A lunchbox whose child was deleted. A `basics` or `days_off` read that failed: the list shows its error or cached state, never a quietly cheaper week. A `week_meals` row in a slot that is off, already in h1. (h2) A breakfast day replaced by a picked breakfast, and a slot turned off on the other phone while this one holds an old `household` prop. *(Tasks 1, 3, 7, 8.)*
3. **Another household, another child.** `basics` rows are readable and writable only by members. A lunchbox cannot name another household's person. Deleting a person deletes their lunchbox and nothing else. `days_off` on another household's week can't be changed. *(Task 2 pgTAP.)*
4. **Allergy lines on picks.** The line appears for the right child only (a lunchbox checks that child; breakfasts check everyone). It shows on the editor, the Household row and the week card, and (h2) under that child on that day. It uses phase (a)'s matcher on the pick's food names and its name, and every built-in pick has a written-out expected result for each of the nine common allergens. Two allergies on one pick give two lines that name the pick, never "This recipe". No string sounds like a guarantee. *(Tasks 4, 5b, 6, 9a; wording test.)*
5. **Junk in `picks`.** The column is JSON written by a browser: a pick with no foods, a food with amount 0 or a string, 500 picks, a 20,000-character name, a food name that is only prep words ("thinly sliced"). Reading cleans it entry by entry, and one bad entry never breaks the list or the week. *(Task 1 `cleanPicks`, Task 2 size check.)*

## Review tiers

`full` means the task gets its own review. `batched` means it is reviewed together with the task named beside it, in that task's review.

| Release | Task | Tier |
|---|---|---|
| h1 | 1 The usuals as amounts (pure), item weights | full |
| h1 | 2 Migration 0025, pgTAP, types, queries | full |
| h1 | 3 The usuals reach the list and the budget; only slots that are on | full |
| h1 | 4 The words, the allergen table and the allergy lines (pure) | batched (with Task 5a) |
| h1 | 5a Household: the section | full |
| h1 | 5b Household: the editor, chips and your own food | full |
| h1 | 6 The week's card and the school-days sheet | full |
| h1 | 7 h1 end to end, docs, version | full |
| h2 | 8 Turning breakfast and lunch on | full |
| h2 | 9a The tabs and the day lists | full |
| h2 | 9b The add screen's words, dinner-only parts, Repeat | full |
| h2 | 10 h2 end to end, docs, version | full |

## File Structure

```
supabase/migrations/0025_breakfasts_lunchboxes.sql   people (id, household_id) key; basics (table, indexes, RLS, grants, realtime); weeks.days_off
supabase/tests/rls_test.sql                          (mod) a 0025 block just before finish()
lib/db/types.ts, lib/db/rows.ts                      (mod) generated style; BasicRow
lib/domain/basics.ts          Pick types, PER_BOX, limits, cleanPicks, ownPick, activeDays, planBasic, basicLines, weekBasics
lib/domain/basic-picks.ts     BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS (data only)
lib/domain/density.ts         (mod, additive data) item weights for bagel, waffle, tortilla, pita, string cheese, granola bar, fruit leather
lib/domain/families.ts        (mod, additive data) "often has" entries for waffle, granola bar, cereal
lib/db/queries/basics.ts      toBasic, listBasics, saveBasic, readDaysOff, setDayOff, readSlots; (h2) setSlots
lib/week/basics-copy.ts       every word of the section, editor, card and sheet; pickAllergyLines; (h2) slotWords, shownSlots, usualNote, boxLines, slotHelp
lib/useWeekList.ts            (mod) ListInputs.extra; the load reads basics, days off and slots; buildList adds extra
lib/list/entries.ts           (mod, h1) weekEntries takes the slots that are on; plannedDays
lib/plan/cost.ts              (mod) extraCost: what the usuals add this week
lib/db/queries/weeks.ts       (mod, h2) copyWeek takes the slots to copy
components/basics/PickFlagLines.tsx                                                   allergy and won't-eat lines for picks
components/basics/BasicsSection.tsx                                                   Household (5a)
components/basics/BasicEditor.tsx, PickChips.tsx, OwnFoodForm.tsx                     Household (5b)
components/basics/BasicsCard.tsx, SchoolDaysSheet.tsx                                 This week (h1)
components/basics/SlotTabs.tsx, SlotDays.tsx, UsualRow.tsx, LunchboxRow.tsx           This week (h2)
app/(app)/household/HouseholdScreen.tsx              (mod) one line: <BasicsSection> before <StaplesSection>
components/useWeekData.ts, components/WeekScreen.tsx (mod)
components/week/OpenDay.tsx, components/MealSheet.tsx, components/add-meal/AddMealScreen.tsx, components/add-meal/SearchTab.tsx   (mod, h2: the slot's words; dinner-only parts)
e2e/basics.spec.ts (h1), e2e/slots.spec.ts (h2), e2e/helpers/basics.ts, e2e/a11y.spec.ts (mod)
```

**Files shared with phase (g)** (its plan: `/home/claude/basket-fgg/docs/superpowers/plans/2026-12-02-family-phase-g.md`):

| File | g's edit | h's edit | Merge |
|---|---|---|---|
| `app/(app)/household/HouseholdScreen.tsx` | `<RemindersSection>` directly after the Budget `</section>`; an import | `<BasicsSection>` directly before `<StaplesSection>`; an import | Different hunks; hand-merge the import block |
| `components/WeekScreen.tsx` | `<PrepCard>` directly above the `VerdictCard` block; `dinnerTime` prop on `MealSheet` | h1: `BasicsCard` after the Dinners `</section>`, `SchoolDaysSheet` after `BusyNightsSheet`, one `useMemo`. h2: a `view` state, `SlotTabs` directly above the Dinners section, and the section wrapped in `view === "dinner"` | h2's wrap sits below g's card, so g's card stays on every view. Hand-merge the imports and the `MealSheet` props |
| `components/useWeekData.ts` | `if (shown) void fillPrep(sb, shown);` beside `fillFacts` | `basics`, `daysOff` in `WeekData`; `"basics"` in the subscription list; (h2) `slots` added to the `households` select | Hand-merge |
| `components/MealSheet.tsx` | `AheadLine` and `dinnerTime` | (h2) `CookDoubleRow` and g's `AheadLine` render only when `weekMeal.slot === 'dinner'` | If g is merged first, h2 gates both; if not, h2 gates `CookDoubleRow` and the controller adds the `AheadLine` gate at the merge |
| `components/ui/Switch.tsx` | gains optional `disabled` | (h2) needs the same `disabled` | If g is not on main by Task 8, Task 8 adds the identical prop (`disabled?: boolean`, passed to the input). The merge then keeps one copy |
| `supabase/tests/rls_test.sql` | 0024 block before `finish()`; raises `plan(N)` | 0025 block before `finish()`, after 0024's when both are in; raises `plan(N)` | Re-add both counts by hand; the file's own count is the authority |
| `lib/db/types.ts`, `lib/db/rows.ts` | regenerated; two row types | regenerated; `BasicRow` | Regenerate from the local stack after both migrations |
| `package.json` | 0.8.0, or the next minor after h | next minor after `main` at release | Controller serialises |
| `docs/superpowers/specs/2026-11-26-post-launch-backlog.md` | marks notifications done | adds this phase's lines | Appends |
| `e2e/a11y.spec.ts` | its new screens | the section, editor, card, sheet (h1); tabs and day lists (h2) | Appends; hand-merge |
| `docs/superpowers/plans/2026-11-26-premium-pass.md` | its rollout lines | this phase's rollout lines | Appends |
| `docs/superpowers/specs/2026-11-26-basket-design.md` | its dated note | (h2) one dated line on slots | Appends |
| `lib/domain/families.ts`, `lib/domain/density.ts` | not edited, but g's `findPrep` reads food names (thaw words) | additive data (Tasks 1, 4) | No textual clash expected. At the merge, run g's `prep` table tests: a new "often has" or item-weight entry must not change a thaw result |

g's readers filter `slot = 'dinner'` and `leftover_of is null` (literal), so the breakfast and lunch rows h2 makes are never reminded about. That is intended, and listed under Not doing.

---

# Release h1 — the usuals

### Task 1: The usuals as amounts (pure), item weights — review tier: **full**

**Files:**
- Create: `lib/domain/basics.ts`, `lib/domain/basic-picks.ts`, `tests/unit/basics.test.ts`
- Modify: `lib/domain/density.ts` (`EACH` gains `bagel: 100, waffle: 35, tortilla: 45, pita: 60, 'string cheese': 28, 'granola bar': 24, 'fruit leather': 14`), `tests/unit/density.test.ts` (one assertion per new weight, and `eachGramsKnown('flour tortillas') === 45`). This is shared data: a dinner that lists tortillas or bagels as `each` now buys against a weight-sized package instead of counting nothing there. Run `packages.test.ts` and `build-list.test.ts`, and list any assertion that changes in the commit body.

**Interfaces:**
- Consumes: `eachGramsKnown` (`lib/domain/density.ts`); `portionFactor`, `eatsRole` (`lib/domain/portions.ts`); `quantityOrCount` (`lib/domain/units.ts`); `ScaledLine` (`lib/domain/scaling.ts`); `normFood` (`lib/domain/list.ts`); `cleanFoodName` (`lib/domain/food-name.ts`); `Day` (`lib/domain/weeks.ts`); `Person`, `Role` (`lib/domain/types.ts`); `cleanDays` (`lib/domain/busy.ts`).
- Produces:
  ```ts
  // basics.ts — pure: no lib/db, React or Next imports
  export type BasicSlot = 'breakfast' | 'lunch';
  export type PickKind = 'main' | 'side' | 'snack';
  export interface PickFood { canonical: string; amount: number; unit: string; role: Role }
  export interface Pick { key: string; name: string; short?: string; kind: PickKind; foods: PickFood[] }
  export interface Basic { id: string; slot: BasicSlot; personId: string | null; days: Day[]; picks: Pick[] }
  export const PER_BOX: Readonly<Record<PickKind, number>>;      // { main: 1, side: 2, snack: 1 }
  export const MAX_PICKS = 24, MAX_FOODS = 6, MAX_NAME = 60, MAX_AMOUNT = 1000;
  export function cleanPicks(raw: unknown): Pick[];
  export type OwnUnit = 'each' | 'oz' | 'cup';
  export const OWN_UNITS: readonly OwnUnit[];                  // ['each', 'oz', 'cup']: the units the package maths handles
  export function ownPick(kind: PickKind, name: string, amount: number, unit: OwnUnit, role?: Role): { pick: Pick } | { error: string };
  export function activeDays(basic: Basic, weekDays: Day[], o: { daysOff: Day[]; replaced: Day[] }): Day[];
  export interface DayPlan { day: Day; picks: Pick[] }
  export function planBasic(basic: Basic, days: Day[]): DayPlan[];
  export function basicLines(basic: Basic, plan: DayPlan[], people: Person[], source: string): ScaledLine[];
  export interface PlannedBasic { basic: Basic; person: Person | null; days: Day[]; plan: DayPlan[] }
  export function weekBasics(basics: Basic[], people: Person[], weekDays: Day[], o: { daysOff: Day[]; breakfastPlanned: Day[] },
    sourceFor: (b: Basic, p: Person | null) => string): { lines: ScaledLine[]; planned: PlannedBasic[] };
  export const isChild = (p: Person): boolean => p.age < 18;
  // basic-picks.ts — data only; keys are stable and start with 'b:', 'm:', 's:' or 'k:'
  export const BREAKFASTS: readonly Pick[]; export const LUNCH_MAINS: readonly Pick[];
  export const LUNCH_SIDES: readonly Pick[]; export const LUNCH_SNACKS: readonly Pick[];
  ```
- Rules:
  - `cleanPicks`: a non-array gives `[]`. Entries are judged one by one, and at most `MAX_PICKS` are kept. Each needs: a non-empty string `key`; a `name` trimmed to 1–`MAX_NAME` characters (cut, not dropped); a `kind` of the three; an optional `short` string kept when 1–30 characters; and `foods`, an array of 0–`MAX_FOODS` entries. A food needs `canonical` with `cleanFoodName(canonical)` not null (stored as `normFood` of it, cut to 80 characters), `amount` a finite number above 0 and ≤ `MAX_AMOUNT`, `unit` a string (trimmed, cut to 20 characters), and `role` a known `Role`. One bad food drops the whole pick. A duplicate key keeps the first.
  - `ownPick`: `cleanFoodName(name)` null, or a name empty after trimming → `{ error: 'Give it a name.' }`. Longer than 60 → "Keep the name under 60 letters." Amount not above 0 or above 1,000 → "Enter an amount above zero." A unit not in `OWN_UNITS` is read as `'each'`. Otherwise a pick `{ key: 'own:' + kind + ':' + normFood(name), name: name.trim(), kind, foods: [{ canonical: normFood(cleanFoodName(name)), amount, unit, role: role ?? 'other' }] }`. There is no free-text unit: "pack", "bag" or "box" would each buy a whole retail package per lunchbox (`CONTAINERS` in `lib/domain/packages.ts`).
  - `activeDays`: the basic's days in `weekDays` order. A lunch basic also drops `daysOff`. A breakfast basic drops `replaced` and ignores `daysOff`.
  - `planBasic` (turn-taking; i counts active days from 0, restarting each week): a basic with no main has an empty plan. Breakfast: one main a day, `mains[i % n]`; side and snack picks of a breakfast are ignored. Lunch: `mains[i % n]`. Sides: all of them when there are `PER_BOX.side` or fewer; otherwise `PER_BOX.side` in a row starting at `sides[(i × PER_BOX.side) % n]`, wrapping. Snacks: `snacks[i % n]`. A kind with no picks adds nothing.
  - `basicLines`: one `ScaledLine` per food per day (the list builder adds them up and rounds once). `sources: [source]`. `canonical` is `normFood(food.canonical)`, and `role` is the food's. Lunch: `quantityOrCount(food.amount, food.unit)` (a lunchbox is already child-sized). Breakfast: `food.amount ×` the unrounded sum of `portionFactor(age, appetite)` over people for whom `eatsRole(diet, food.role)`. With nobody eating it, the line is left out.
  - `weekBasics`: a lunch basic whose `personId` matches nobody in `people` (or a person 18 or over) is skipped entirely. `replaced = breakfastPlanned` for the breakfast basic and `[]` for lunch. `planned` keeps `basics`' order and leaves out skipped basics.
  - **Built-in picks** (amounts per adult for breakfasts, per lunchbox for the rest; every food has a real `Role`, so it lands in the right aisle and store). Units follow one rule: **ounces** for anything sold by weight; **cups or tablespoons** only for foods with a density in `lib/domain/density.ts` (oats, berries, milk, maple syrup, peanut butter); **`each`** only for foods with an item weight in `EACH` (eggs, apples, bananas, cucumbers, and the seven Task 1 adds). Never `slice` (the package maths counts it as nothing).
    - Breakfasts: Oatmeal with berries (`short: 'oatmeal'`; rolled oats ½ cup pantry, blueberries ½ cup produce, milk ½ cup dairy); Eggs, toast and bacon (`short: 'eggs'`; eggs 2 each dairy, sandwich bread 2 oz bakery, bacon 1.5 oz meat); Cereal and milk (`short: 'cereal'`; cereal 1.5 oz pantry, milk 1 cup dairy); Yogurt and granola (`short: 'yogurt'`; yogurt 6 oz dairy, granola 1 oz pantry); Bagels and cream cheese (`short: 'bagels'`; bagels 1 each bakery, cream cheese 1 oz dairy); Frozen waffles (`short: 'waffles'`; frozen waffles 2 each frozen, maple syrup 2 tbsp pantry); Smoothies (`short: 'smoothies'`; frozen mixed berries 5 oz frozen, bananas 1 each produce, yogurt 4 oz dairy); Peanut butter toast (`short: 'peanut butter toast'`; sandwich bread 2 oz bakery, peanut butter 2 tbsp pantry).
    - Mains: Turkey sandwich (sandwich bread 2 oz bakery, sliced turkey 2 oz meat, cheddar cheese 0.75 oz dairy); Cheese quesadilla (flour tortillas 1 each bakery, shredded cheese 1 oz dairy); PB&J (sandwich bread 2 oz bakery, peanut butter 2 tbsp pantry, strawberry jam 0.5 oz pantry); Hummus and pita (hummus 2 oz dairy, pita bread 1 each bakery); Bagel and cream cheese (bagels 1 each bakery, cream cheese 1 oz dairy); Pasta salad (pasta 2 oz pantry, cherry tomatoes 2 oz produce, italian dressing 0.5 oz pantry); Dinner leftovers (`foods: []`).
    - Sides: Apple (apples 1 each produce); Banana (bananas 1 each produce); Grapes (grapes 3 oz produce); Baby carrots (baby carrots 3 oz produce); Cucumber slices (cucumbers 0.25 each produce); Yogurt (yogurt 4 oz dairy); Cheese stick (string cheese 1 each dairy); Hard-boiled egg (eggs 1 each dairy).
    - Snacks: Granola bar (granola bars 1 each pantry); Pretzels (pretzels 1 oz pantry); Popcorn (popcorn 0.5 oz pantry); Crackers (crackers 1 oz pantry); Trail mix (trail mix 1 oz pantry); Fruit leather (fruit leather 1 each pantry).

- [ ] **Step 1: Write the failing tests** (`tests/unit/basics.test.ts`, with `familyOfFive` from `lib/fixtures/household.ts`: portion factors 1, 1, 0.7, 0.6, 0.5)

```ts
const sunWeek: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const school: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
const food = (canonical: string, amount = 1, unit = 'each', role: Role = 'produce'): PickFood => ({ canonical, amount, unit, role });
const p = (key: string, kind: PickKind, foods: PickFood[]): Pick => ({ key, name: key, kind, foods });
const box = (picks: Pick[], days = school): Basic => ({ id: 'b', slot: 'lunch', personId: 'son', days, picks });
const total = (lines: ScaledLine[], c: string) => lines.filter((l) => l.canonical === c).reduce((n, l) => n + l.qty.amount, 0);

it('takes turns through the mains: three and two over five days', () => {
  const b = box([p('sandwich', 'main', [food('bread', 2, 'slice', 'bakery')]), p('quesadilla', 'main', [food('tortillas', 1, 'each', 'bakery')])]);
  const plan = planBasic(b, school);
  expect(plan.map((d) => d.picks[0].key)).toEqual(['sandwich', 'quesadilla', 'sandwich', 'quesadilla', 'sandwich']);
  const lines = basicLines(b, plan, familyOfFive, 'Son’s lunchbox');
  expect(total(lines, 'bread')).toBe(6);
  expect(total(lines, 'tortillas')).toBe(2);
  expect(lines.every((l) => l.sources[0] === 'Son’s lunchbox')).toBe(true);
});
it('packs two sides a day from three, and all of them when there are two or fewer', () => {
  const sides = ['apple', 'carrots', 'yogurt'].map((k) => p(k, 'side', [food(k)]));
  const three = planBasic(box([p('m', 'main', []), ...sides]), ['mon', 'tue', 'wed']);
  expect(three.map((d) => d.picks.filter((x) => x.kind === 'side').map((x) => x.key))).toEqual([['apple', 'carrots'], ['yogurt', 'apple'], ['carrots', 'yogurt']]);
  expect(planBasic(box([p('m', 'main', []), sides[0]]), ['mon', 'tue']).map((d) => d.picks.filter((x) => x.kind === 'side').length)).toEqual([1, 1]);
});
it('a lunchbox with no main, and a basic with no picks, plan nothing', () => {
  expect(planBasic(box([p('apple', 'side', [food('apple')])]), school)).toEqual([]);
  expect(planBasic(box([]), school)).toEqual([]);
});
it('a main that buys nothing still fills the day', () => {
  const b = box([p('leftovers', 'main', []), p('apple', 'side', [food('apple')])]);
  expect(total(basicLines(b, planBasic(b, school), familyOfFive, 's'), 'apple')).toBe(5);
});
it('skips days off for lunchboxes only, and follows the week’s own order', () => {
  expect(activeDays(box([]), sunWeek, { daysOff: ['thu', 'fri'], replaced: [] })).toEqual(['mon', 'tue', 'wed']);
  const breakfast: Basic = { id: 'x', slot: 'breakfast', personId: null, days: school, picks: [] };
  expect(activeDays(breakfast, sunWeek, { daysOff: ['thu', 'fri'], replaced: ['tue'] })).toEqual(['mon', 'wed', 'thu', 'fri']);
  expect(activeDays(box([], ['tue', 'thu']), ['wed', 'thu', 'fri', 'sat', 'sun', 'mon', 'tue'], { daysOff: [], replaced: [] })).toEqual(['thu', 'tue']);
});
it('scales breakfast by everyone’s portions and leaves a vegetarian out of the meat', () => {
  const b: Basic = { id: 'x', slot: 'breakfast', personId: null, days: ['mon'], picks: [p('eggs', 'main', [food('eggs', 2, 'each', 'dairy'), food('bacon', 2, 'slice', 'meat')])] };
  const lines = basicLines(b, planBasic(b, ['mon']), familyOfFive, 'Breakfasts');
  expect(total(lines, 'eggs')).toBeCloseTo(7.6, 5);
  expect(total(lines, 'bacon')).toBeCloseTo(5.6, 5);
  expect(basicLines(b, planBasic(b, ['mon']), [familyOfFive[1]], 'Breakfasts').some((l) => l.canonical === 'bacon')).toBe(false);
});
it('puts the week together and drops a lunchbox whose child is gone', () => {
  const breakfast: Basic = { id: 'x', slot: 'breakfast', personId: null, days: school, picks: [p('cereal', 'main', [food('cereal', 1, 'cup', 'pantry')])] };
  const son = box([p('sandwich', 'main', [food('bread', 2, 'slice', 'bakery')])]);
  const gone: Basic = { ...son, id: 'g', personId: 'nobody' };
  const got = weekBasics([breakfast, son, gone], familyOfFive, sunWeek, { daysOff: ['fri'], breakfastPlanned: ['mon'] }, (b) => b.slot);
  expect(got.planned.map((x) => [x.basic.id, x.days.length])).toEqual([['x', 4], ['b', 4]]);
  expect(total(got.lines, 'bread')).toBe(8);
  expect(total(got.lines, 'cereal')).toBeCloseTo(4 * 236.588 * 3.8, 0);   // cups are ml in a Quantity
});
it('cleans what the database hands back, entry by entry', () => {
  const good = { key: 'own:snack:seaweed snacks', name: 'Seaweed snacks', kind: 'snack', foods: [{ canonical: 'seaweed snacks', amount: 1, unit: 'pack', role: 'pantry' }] };
  expect(cleanPicks([good, { key: 'x' }, 'junk', { ...good, key: 'bad', foods: [{ canonical: 'x', amount: 0, unit: 'each', role: 'pantry' }] }, { ...good, name: 'again' }])).toEqual([good]);
  expect(cleanPicks(Array.from({ length: 500 }, (_, i) => ({ ...good, key: 'k' + i })))).toHaveLength(24);
  expect(cleanPicks({})).toEqual([]);
  expect(cleanPicks([{ ...good, name: 'x'.repeat(20000) }])[0].name).toHaveLength(60);
  expect(cleanPicks([{ ...good, foods: [{ ...good.foods[0], canonical: 'thinly sliced' }] }])).toEqual([]);
  expect(cleanPicks([{ ...good, foods: [{ ...good.foods[0], canonical: 'Apples, cut into wedges' }] }])[0].foods[0].canonical).toBe('apples');
});
it('makes a pick from something typed, in a unit the package maths handles', () => {
  expect(ownPick('snack', '  Seaweed Snacks ', 1, 'each')).toEqual({ pick: { key: 'own:snack:seaweed snacks', name: 'Seaweed Snacks', kind: 'snack', foods: [{ canonical: 'seaweed snacks', amount: 1, unit: 'each', role: 'other' }] } });
  expect(ownPick('snack', 'Seaweed snacks', 1, 'pack' as OwnUnit)).toMatchObject({ pick: { foods: [{ unit: 'each' }] } });
  expect(ownPick('main', ' ', 1, 'each')).toEqual({ error: 'Give it a name.' });
  expect(ownPick('main', 'finely chopped', 1, 'each')).toEqual({ error: 'Give it a name.' });
  expect(ownPick('main', 'x'.repeat(61), 1, 'each')).toEqual({ error: 'Keep the name under 60 letters.' });
  expect(ownPick('main', 'Soup', 0, 'cup')).toEqual({ error: 'Enter an amount above zero.' });
  expect(ownPick('main', 'Soup', 1001, 'cup')).toEqual({ error: 'Enter an amount above zero.' });
});
it('ships built-in picks that are well formed, unique and already clean', () => {
  for (const list of [BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS]) expect(cleanPicks(list)).toEqual(list);
  const all = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS];
  expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
  expect(BREAKFASTS.every((x) => x.kind === 'main')).toBe(true);
  expect(LUNCH_MAINS.find((x) => x.name === 'Dinner leftovers')?.foods).toEqual([]);
});
it('writes every built-in food in a unit the package maths can buy', () => {
  const foods = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS].flatMap((x) => x.foods);
  expect(foods.filter((f) => /^slices?$/.test(f.unit))).toEqual([]);
  expect(foods.filter((f) => f.unit === 'each' && eachGramsKnown(f.canonical) === null)).toEqual([]);
  const BY_VOLUME_OK = ['rolled oats', 'blueberries', 'milk', 'maple syrup', 'peanut butter'];
  expect(foods.filter((f) => ['cup', 'tbsp'].includes(f.unit) && !BY_VOLUME_OK.includes(f.canonical))).toEqual([]);
});
```

- [ ] **Step 2: Run `npx vitest run tests/unit/basics.test.ts tests/unit/density.test.ts`.** Expected: FAIL (modules and weights missing).
- [ ] **Step 3: Implement** both files and the `EACH` entries.
- [ ] **Step 4: Run the file, then the four checks.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: usual breakfasts and lunchboxes as amounts; item weights for packaged foods`.

---

### Task 2: Migration 0025, pgTAP, types, queries — review tier: **full**

**Files:**
- Create: `supabase/migrations/0025_breakfasts_lunchboxes.sql`, `lib/db/queries/basics.ts`, `tests/unit/basics-queries.test.ts`
- Modify: `supabase/tests/rls_test.sql` (a new block just before `select * from finish();`, after any 0024 block; raise `plan(N)` by the number added, reading N from the file), `lib/db/types.ts` (generated style), `lib/db/rows.ts` (`export type BasicRow = Row<"basics">;`)

**Interfaces:**
- Produces (SQL, in this order):
  - Header comment in 0022's style: what is added; depends on 0001 and 0020 only (not on 0024, so it can be applied before or after it); the apply-by-hand line `insert into supabase_migrations.schema_migrations (version, name) values ('0025', 'breakfasts_lunchboxes') on conflict do nothing;`; the check `select count(*) from public.basics;`.
  - `set local lock_timeout = '5s';`
  - In a `do` block guarded by `pg_constraint`: `alter table public.people add constraint people_id_household_key unique (id, household_id);` (`id` is already unique, so this refuses no row; it is the target of the key below).
  - `create table if not exists public.basics (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), household_id uuid not null references public.households (id) on delete cascade, slot text not null check (slot in ('breakfast','lunch')), person_id uuid, days text[] not null default '{mon,tue,wed,thu,fri}' check (days <@ array['sun','mon','tue','wed','thu','fri','sat'] and cardinality(days) <= 7), picks jsonb not null default '[]' check (jsonb_typeof(picks) = 'array' and octet_length(picks::text) <= 32768), constraint basics_slot_person check ((slot = 'breakfast' and person_id is null) or (slot = 'lunch' and person_id is not null)), foreign key (person_id, household_id) references public.people (id, household_id) on delete cascade);`
  - `create unique index if not exists basics_one_breakfast on public.basics (household_id) where slot = 'breakfast';`, `create unique index if not exists basics_one_per_person on public.basics (person_id) where person_id is not null;`, `create index if not exists basics_household_id_idx on public.basics (household_id);`, `create index if not exists basics_person_household_idx on public.basics (person_id, household_id);` (the advisors list unindexed foreign keys).
  - `alter table public.basics enable row level security; revoke all on public.basics from anon, authenticated; grant select, insert, update, delete on public.basics to authenticated;` and four policies `to authenticated`, each on `public.is_member(household_id)` (update with `using` and `with check`), each preceded by `drop policy if exists`.
  - `alter table public.weeks add column if not exists days_off text[] not null default '{}' check (days_off <@ array['sun','mon','tue','wed','thu','fri','sat'] and cardinality(days_off) <= 7);` Members already hold update on `weeks` (0001), and `weeks` is in the realtime publication (0020).
  - `basics` added to `supabase_realtime`, guarded by `pg_publication_tables` as in 0022.
- Produces (TypeScript, `lib/db/queries/basics.ts`):
  ```ts
  export function toBasic(row: BasicRow): Basic;                         // days through cleanDays, picks through cleanPicks
  export async function listBasics(sb: Sb, householdId: string): Promise<Basic[]>;   // breakfast first, then lunchboxes by created_at; throws on error
  export async function saveBasic(sb: Sb, householdId: string, b: { slot: BasicSlot; personId: string | null; days: Day[]; picks: Pick[] }): Promise<Basic>;
  export async function readDaysOff(sb: Sb, weekId: string): Promise<Day[]>;          // throws on error
  export async function setDayOff(sb: Sb, weekId: string, day: Day, off: boolean): Promise<Day[]>;
  export async function readSlots(sb: Sb, householdId: string): Promise<string[]>;   // households.slots read fresh; throws on error
  ```
  - `saveBasic` finds the existing row (breakfast: `household_id` and `slot = 'breakfast'`; lunch: `person_id`), then updates it by id or inserts. Picks go through `cleanPicks` and days through `cleanDays` first. An insert answered `23505` (the other phone saved first) reads again and updates. An update that changes no row (RLS) throws `'That didn’t save.'`. The last Save wins (design).
  - `setDayOff` copies `setBusyChoice`'s pattern: read the row's `days_off`, apply, write the whole list with `.select('id')` (zero rows is an error), read again, apply once more if the tap did not hold, and throw if it still does not.

- [ ] **Step 1: Write the failing pgTAP block.** Fixtures as the superuser inside the block (the shared `pg_temp.seed` is not edited, so g's edits to it can't collide): one extra person per household (`'0025 P_A'`, `'0025 P_B'` in `t_kv`) and one breakfast row for HB. Each test description starts `'0025 '`. As A unless said:
  - Insert a breakfast for HA succeeds. A sees 1 `basics` row; `where household_id = HB` gives 0.
  - Insert a breakfast for HB → `42501`. Update of HB's row changes 0 rows (`pg_temp.rows_changed`). Delete of HB's row changes 0 rows. As the superuser, HB's row is still there.
  - A lunch row for HA with `P_A` succeeds, and C (the second HA member) reads it. A second lunch for `P_A` → `23505`. A second breakfast for HA → `23505`.
  - A lunch row for HA with **`P_B`** → `23503`.
  - A breakfast with a `person_id` → `23514`; a lunch without one → `23514`; `slot = 'dinner'` → `23514`; `days = array['someday']` → `23514`; `picks = '{}'` → `23514`; picks of 40,000 characters → `23514`.
  - Delete `P_A` (as A): their lunch row is gone, and HA's breakfast is still there.
  - `update public.weeks set days_off = array['thu','fri']` on `W_A` changes 1 row; on `W_B` 0 rows; `array['someday']` → `23514`.
  - An update moving HA's breakfast row to `household_id = HB` → `42501` (the `with check`), and the row is unchanged.
  - As C (the second HA member): updating HA's lunch row changes 1 row, and deleting it changes 1 row.
  - As anon: `select * from public.basics` → `42501`; `update public.weeks set days_off = '{mon}'` → `42501`.
  - `basics` is in `supabase_realtime`, and `relrowsecurity` is true on it.
- [ ] **Step 2: Write the failing query tests** (`tests/unit/basics-queries.test.ts`, client stubbed with `tests/helpers/sb-stub.ts` as `household-queries.test.ts` does):
  - `toBasic` cleans junk days and picks.
  - `listBasics` puts the breakfast first.
  - `saveBasic` with no row inserts `{ household_id, slot, person_id, days, picks }` (picks cleaned). With a row, it updates by id. An insert answering `23505` leads to a re-read and an update. An update returning `[]` throws.
  - `setDayOff(weekId, 'thu', true)` on `['fri']` writes `['thu','fri']` (sun…sat order). A check read that lacks `thu` makes it try once more, then throw.
  - `readSlots` returns the row's `slots`, `['dinner']` for a null, and throws on an error.
- [ ] **Step 3: Write `0025_breakfasts_lunchboxes.sql` and the queries.** Run `npx supabase test db` if the local stack starts (run the migration twice to prove it re-runs), and `npx vitest run tests/unit/basics-queries.test.ts`. Expected: PASS.
- [ ] **Step 4: Regenerate `lib/db/types.ts`** (`npx supabase gen types typescript --local > lib/db/types.ts`, or by hand in generated style if the stack is down). Add `BasicRow`. Run the four checks. Expected: green.
- [ ] **Step 5: Commit** `feat(db): usual breakfasts, lunchboxes and days off (0025)`.

---

### Task 3: The usuals reach the list and the budget; only slots that are on — review tier: **full**

**Files:**
- Modify: `lib/useWeekList.ts`, `lib/list/entries.ts`, `lib/plan/cost.ts`, `tests/unit/build-list.test.ts`, `tests/unit/list-entries.test.ts`, `tests/unit/plan-cost.test.ts`
- Create: `lib/week/basics-copy.ts` (only `sourceName` here; Task 4 fills in the rest), `tests/unit/basics-packages.test.ts`, `tests/unit/week-list-basics.test.tsx`

**Interfaces:**
- Consumes: `weekBasics`, `isChild`, built-in picks (Task 1); `listBasics`, `readDaysOff`, `readSlots` (Task 2); `personLabel` (`lib/domain/flags.ts`); `daysOfWeek` (`lib/domain/weeks.ts`); `packagesNeeded` (`lib/domain/packages.ts`).
- Produces:
  ```ts
  // lib/useWeekList.ts
  export interface ListInputs { /* existing fields */ extra?: ScaledLine[] }   // breakfasts and lunchboxes; an older cache has none
  // lib/list/entries.ts
  export function weekEntries(rows: WeekMeal[], meals: Map<string, MealRow>, slots?: readonly string[]): { meal: Meal; servings: number | null }[];
  export function plannedDays(rows: WeekMeal[], slot: string): Day[];          // days with a cooked row in that slot (used from h2)
  // lib/plan/cost.ts
  export function extraCost(raw: ListInputs): number;                         // list total with extra minus the total without it, in cents, never below 0
  // lib/week/basics-copy.ts
  export function sourceName(basic: Basic, person: Person | null, people: Person[]): string;  // "Breakfasts" | "Son’s lunchbox" | "Daughter (4)’s lunchbox"
  ```
- `buildList`: `const scaled = [...raw.entries.flatMap(…as today…), ...(raw.extra ?? [])];`. Nothing else in it changes.
- `weekEntries(rows, meals, slots)`: when `slots` is given, rows whose `slot` is not in it are dropped **before** `cookedNights`. With `slots` omitted it behaves as today (other callers are unchanged).
- The load (`loadOnce`): `listBasics(sb, household.id)`, `readDaysOff(sb, weekId)` and `readSlots(sb, household.id)` join the existing `Promise.all`. `entries = weekEntries(weekMeals, meals, slots)`: a `week_meals` row in a slot that is off buys nothing, already in h1, so a reverted h2 or a hand-written row can't add hidden food. `extra = weekBasics(basics, people, daysOfWeek(household.week_start as Day), { daysOff, breakfastPlanned: [] }, (b, p) => sourceName(b, p, people)).lines` goes into `setRaw`. h1 passes `breakfastPlanned: []`; Task 8 fills it. **If any of the three reads throws, the whole load throws**, so the existing catch shows the cached list or the error state. The list never quietly shows a week without its breakfasts and lunchboxes.
- The subscription list gains `"basics"` and `"weeks"` (a day off on the other phone reaches this list). `"households"` is already there, so a slot change reloads too.
- The offline cache holds `extra` (it is part of `raw`), so a list loaded once keeps its breakfast and lunchbox rows offline.
- `extraCost` builds the list twice (`raw` and `{ ...raw, extra: [] }`) with `buildList` and subtracts `listTotals(...).totalCents`. Task 6 shows it on the card.

- [ ] **Step 1: Write the failing tests.**
  - `build-list.test.ts` (the file's own `inputs`/`row` helpers and fixtures):

```ts
it('adds breakfast and lunchbox foods to the same row as a dinner’s, rounded once', () => {
  const extra: ScaledLine[] = [{ canonical: 'yellow onion', qty: { amount: 3, kind: 'count', base: 'each' }, role: 'produce', sources: ['Son’s lunchbox'] }];
  const withExtra = buildList({ ...inputs([{ meal: tacos, servings: null }]), extra });
  const without = buildList(inputs([{ meal: tacos, servings: null }]));
  expect(withExtra.items).toHaveLength(without.items.length);
  expect(row(withExtra, 'yellow onion').qty.amount).toBe(Math.ceil(0.95 + 3));
  expect(row(withExtra, 'yellow onion').sources).toEqual(['Chicken tacos', 'Son’s lunchbox']);
});
it('lists a food only a lunchbox needs, in its category’s store', () => {
  const extra: ScaledLine[] = [{ canonical: 'granola bars', qty: { amount: 5, kind: 'count', base: 'each' }, role: 'pantry', sources: ['Son’s lunchbox'] }];
  const got = buildList({ ...inputs([]), extra, categoryStore: { pantry: 'costco' } });
  expect(got.items.map((i) => [i.key, i.store])).toEqual([['granola bars', 'costco']]);
});
it('opens a list cached before this release', () => {
  expect(() => buildList(inputs([{ meal: tacos, servings: null }]))).not.toThrow();   // no `extra` key at all
});
it('names where a line came from', () => {
  expect(sourceName(breakfast, null, familyOfFive)).toBe('Breakfasts');
  expect(sourceName(sonBox, familyOfFive[2], familyOfFive)).toBe('Son’s lunchbox');
  expect(sourceName(d4Box, familyOfFive[4], familyOfFive)).toBe('Daughter (4)’s lunchbox');
});
```
  - Also in `build-list.test.ts`: a lunchbox food moved to Safeway (`safeway: true`, `itemStores: [['apples','safeway']]`, an AI price row for apples at Safeway) has `store: 'safeway'`, a number for `estimateCents`, and `safewayCounted(items) === 1`. With `useUp: ['apples']`, the apples row from `extra` has `haveIt: true` and `usingUp: ['apples']`, and is not in `listTotals`.
  - `list-entries.test.ts`: a dinner row and a breakfast row with `['dinner']` → one entry; with `['dinner','breakfast']` → two; with `slots` omitted → two (today's behaviour); a leftovers row is still dropped in every case. `plannedDays(rows, 'breakfast')` → the breakfast row's day.
  - `plan-cost.test.ts`: `weekCost(raw, [])` with `raw.extra` holding one priced lunchbox food is that food's cents higher than without it (Plan my week's budget includes the usuals). `extraCost` of the same `raw` is exactly those cents; with no `extra` it is 0.
  - `basics-packages.test.ts`, **the package table**. Scenario: each lunchbox pick taken by three children on five days (15 uses), each breakfast pick for `familyOfFive` on five days. Build `extra` with `weekBasics`, run `buildList`, then `packagesNeeded(row.canonical, row.parts, size)` for each row against a realistic shelf size written in the test. One row per built-in food; where shelves sell both ways, one weight-sized and one count-sized row. Each expected count is worked by hand in a comment. At least these, which pin the fixes:

| Food (pick) | Week needs | Shelf size | Packages |
|---|---|---|---|
| sandwich bread (Turkey sandwich) | 15 × 2 oz = 30 oz | 20 oz loaf | 2 |
| sliced turkey (Turkey sandwich) | 30 oz | 9 oz | 4 |
| cereal (Cereal and milk) | 1.5 oz × 3.8 × 5 = 28.5 oz | 12 oz | 3 |
| bacon (Eggs, toast and bacon) | 1.5 oz × 2.8 × 5 = 21 oz | 16 oz | 2 |
| eggs (Eggs, toast and bacon) | 2 × 3.8 × 5 = 38 | 12 ct / 18 ct | 4 / 3 |
| granola bars (Granola bar) | 15 | 6 ct / 8.9 oz | 3 / 2 |
| string cheese (Cheese stick) | 15 | 12 ct / 12 oz | 2 / 2 |
| flour tortillas (Cheese quesadilla) | 15 | 10 ct / 17.5 oz | 2 / 2 |
| yogurt (Yogurt side) | 15 × 4 oz = 60 oz | 32 oz | 2 |
| popcorn (Popcorn) | 7.5 oz | 4.4 oz | 2 |
| apples (Apple) | 15 | 3 lb bag | 2 |
| trail mix (Trail mix) | 15 oz | 26 oz | 1 |
| rolled oats (Oatmeal with berries) | ½ cup × 3.8 × 5 = 9.5 cups | 42 oz | 1 |

  - `week-list-basics.test.tsx` (a tiny component that renders `useWeekList`, mounted with `createRoot` as `list-retry.test.tsx` does, with `lib/db/queries/*` mocked): with `listBasics` rejecting and no cache, `error` is true and `items` is empty. With `readDaysOff` rejecting, the same. With a saved cache for the week holding `extra`, a rejecting `listBasics` leaves the cached rows (lunchbox foods included) and sets `offline`. A breakfast `week_meals` row with `readSlots` → `['dinner']` adds none of its meal's foods.
- [ ] **Step 2: Run `npx vitest run tests/unit/build-list.test.ts tests/unit/list-entries.test.ts tests/unit/plan-cost.test.ts tests/unit/basics-packages.test.ts tests/unit/week-list-basics.test.tsx`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.** The existing `build-list`, `list`, `packages`, `list-offline`, `list-safeway` and `plan-cost*` tests pass unchanged. If a package row does not come out as the table says, fix the built-in amount or the `EACH` weight (Task 1's files), never the package maths.
- [ ] **Step 4: Run the four checks.** Expected: green.
- [ ] **Step 5: Commit** `feat: usual breakfasts and lunchboxes on the list and in the budget; only slots that are on are bought`.

---

### Task 4: The words, the allergen table and the allergy lines (pure) — review tier: **batched** (with Task 5a)

**Files:**
- Modify: `lib/week/basics-copy.ts`, `lib/domain/families.ts` (additive `often` entries only: `'waffle'` under wheat, egg and milk; `'cereal'` under wheat; `'granola bar'` under peanut), `tests/unit/families.test.ts` (one assertion per new entry)
- Create: `tests/unit/basics-copy.test.ts`, `tests/unit/basics-allergens.test.ts`
- The `allergy-wording.test.ts` edit for this phase's files goes in Task 5a's commit (it needs `components/basics` to exist).

**Interfaces:**
- Consumes: Task 1; `findFlags`, `flagCopy`, `personLabel`, `namesLabel` (`lib/domain/flags.ts`); `matchFood`, `COMMON_ALLERGENS` (`lib/domain/families.ts`); `dayShort`, `dayName` (`lib/week/format.ts`); `normFood`.
- Produces (all pure):
  ```ts
  export const lowerFirst: (name: string) => string;     // first letter lower-cased unless the second is a capital ("PB&J" stays)
  export function dayRange(days: Day[], weekDays: Day[]): string;
  export function rowSummary(basic: Basic | null, weekDays: Day[]): string;
  export function breakfastWeekLine(plan: DayPlan[]): string;
  export function breakfastNotes(basic: Basic, people: Person[]): string;
  export function boxWeekLines(n: number, usual: number, daysOff: Day[], weekDays: Day[]): { head: string; sub: string | null };
  export function pickNames(pick: Pick): string[];                     // pick.name and each food's canonical
  export interface PickLine { kind: 'allergy' | 'dislike'; head: string | null; body: string }
  export function pickAllergyLines(pick: Pick, who: Person[], people: Person[]): PickLine[];
  export function basicAllergyLines(basic: Basic, who: Person[], people: Person[]): PickLine[];   // allergy lines of every pick, once each
  export function whoFor(basic: { slot: BasicSlot }, person: Person | null, people: Person[]): Person[];  // lunch: [person]; breakfast: people
  export function showsLabelsLine(who: Person[]): boolean;            // anyone in `who` has an allergy
  export const LABELS_LINE = 'Packaged foods vary. Check every label.';
  export function stapleNote(picks: Pick[], staples: { canonical: string; active: boolean }[]): string | null;
  export function editorIntro(slot: BasicSlot, person: Person | null, people: Person[]): { title: string; sub: string };
  export function lunchboxCount(planned: PlannedBasic[]): number;      // sum of plan lengths of lunch basics
  ```
- **Allergy lines.** `pickAllergyLines` runs `findFlags(pickNames(pick), who)` and makes **one line per allergy flag**, using `flagCopy(f, people)`: `head` = `cardHead` ("Tree nut allergy: Daughter (4)"), and `body` names the pick. When `cardBody` starts with "Lists ", the body is "{pick.name} lists {the rest}". When it already starts with the pick's name (case-insensitive), it is used as is. Otherwise it is "{pick.name}: {cardBody}". With no allergy flag, the first dislike gives one line `{ kind: 'dislike', head: null, body: cardBody }` ("Has yogurt. Son won’t eat it."). `allergyCopy` (whose body says "This recipe lists") is never called.
- Copy:
  - `dayRange`: all seven → "every day"; none → "no days"; one run of three or more consecutive days **in `weekDays` order**, with no other days → "{dayShort first} to {dayShort last}"; otherwise the short names in week order joined "A and B" / "A, B and C". In a week starting Wednesday, Mon–Fri is two runs, so it reads "Wed, Thu, Fri, Mon and Tue".
  - `rowSummary`: null or no picks → "Not set up yet". Otherwise picks ordered mains, sides, snacks: the first name as written, the second through `lowerFirst`, joined ", ", plus " and {n} more" when there are more; one name alone when there is one; then " · " + `dayRange`. Example: "Turkey sandwich, cheese quesadilla and 5 more · Mon to Fri".
  - `editorIntro('breakfast')` → { "Weekday breakfasts", "Pick your usual ones. Basket takes turns through them and buys enough for everyone." }; `('lunch', son)` → { "Son’s lunchbox", "One main, two sides and a snack each school day. Basket takes turns through what you pick." }.
  - `breakfastWeekLine`: with no plan → "Pick at least one breakfast to start." Otherwise "This week: " + per pick in first-use order `{short ?? lowerFirst(name)} {its days, dayShort, joined "A and B" / "A, B and C"}`, joined ", ", + ".". Example: "This week: oatmeal Mon and Thu, eggs Tue and Fri, cereal Wed."
  - `breakfastNotes`: "{namesLabel of people who eat none of a picked breakfast's meat or fish food} skips the {that food}." for the first such food, then "Kids get smaller helpings." when anyone is under 14, joined by a space; "" when neither. Example: "Mom skips the bacon. Kids get smaller helpings."
  - `boxWeekLines(n, usual, daysOff, weekDays)`: head "This week: {n} lunchbox{es}." ("1 lunchbox", "0 lunchboxes"); sub "No school {full day names of daysOff in week order, joined "A and B"}." when `daysOff` is not empty, else null. With no main picked the caller shows head "Pick at least one main to start." and sub "Sides and snacks can wait." (exported as `NO_MAIN`).
  - `stapleNote`: every active staple that overlaps a picked food, by `matchFood(staple, food) || matchFood(food, staple)` (so a "whole milk" staple catches "milk", and "bread" catches "sandwich bread"), named once each by the staple's own name, first letter capital. One → "{Whole milk} is also in your staples. Staples are bought on top of this, so you may want to turn that one off." Two or more → "{Whole milk and large eggs} are also in your staples. Staples are bought on top of this, so you may want to turn those off." None → null.
  - Fixed strings, exported as constants: `SECTION_TITLE` "Breakfasts and lunches"; `SECTION_SUB` "Set these up once. They go on every week’s list in the right amounts."; `BREAKFAST_ROW` "Weekday breakfasts"; `boxRow(label)` "{label}’s lunchbox"; `SET_UP` "Set up"; `NO_CHILDREN` "Lunchboxes are for children. Add a child under Who’s eating and their lunchbox shows up here."; `LOAD_FAILED` "We couldn’t load your breakfasts and lunchboxes."; `TRY_AGAIN` "Try again"; `SAVE_FAILED` "That didn’t save. Try again."; `OFFLINE` "You’re offline. Connect to change this."; `OWN` "+ Your own".

- [ ] **Step 1: Write the failing tests.**
  - `basics-copy.test.ts`, each string exactly:
    - `dayRange`: Mon–Fri; Tue+Thu → "Tue and Thu"; Mon+Wed+Fri → "Mon, Wed and Fri"; all seven; none; Mon–Fri in a Wednesday-start week.
    - `rowSummary`: null; no picks; one pick; two picks; seven picks; "Hummus and pita, PB&J and 4 more · Mon to Fri".
    - `breakfastWeekLine` for three picks over Mon–Fri → "This week: oatmeal Mon and Thu, eggs Tue and Fri, cereal Wed."
    - `breakfastNotes` with `familyOfFive` and eggs/bacon → "Mom skips the bacon. Kids get smaller helpings."; two adults and oatmeal → "".
    - `boxWeekLines(3, 5, ['thu','fri'], school)` → { "This week: 3 lunchboxes.", "No school Thursday and Friday." }; `(1, 1, [], school)` → { "This week: 1 lunchbox.", null }.
    - `pickAllergyLines` on the **built-in** Trail mix for Daughter (4) with `allergies: ['tree nuts']` → `[{ kind: 'allergy', head: 'Tree nut allergy: Daughter (4)', body: 'Trail mix often has tree nuts. Check labels.' }]`. With `allergies: ['peanuts', 'tree nuts']` → two lines, one per allergy, and no body contains "recipe". For Son with none → `[]`. On Yogurt for Son with `dislikes: ['yogurt']` → `[{ kind: 'dislike', head: null, body: 'Has yogurt. Son won’t eat it.' }]`. PB&J for a peanut allergy → one line whose body starts "PB&J lists " and ends "Check labels.".
    - `basicAllergyLines` for a lunchbox with Turkey sandwich and Cheese quesadilla, for a child allergic to milk and wheat → one line per (pick, allergy), each body naming its pick, none containing "recipe".
    - `whoFor`: lunch → that child only; breakfast → everyone. `showsLabelsLine`: true when one person has an allergy, false when nobody does.
    - `stapleNote`: an active "whole milk" staple and Cereal and milk → "Whole milk is also in your staples. Staples are bought on top of this, so you may want to turn that one off."; "whole milk" and "large eggs" with Cereal and milk and Eggs, toast and bacon → "Whole milk and large eggs are also in your staples. Staples are bought on top of this, so you may want to turn those off."; the staple inactive → null.
    - `editorIntro` for both, and "Daughter (4)’s lunchbox".
    - Wording sweep: every string these functions return, for every built-in pick against a person allergic to all nine `COMMON_ALLERGENS`, contains none of "safe", "nut-free", "allergen-free", "no allergens", "free of" or "recipe".
  - `basics-allergens.test.ts`, **the allergen table**: for every built-in pick, by name, the list of `COMMON_ALLERGENS` that give it an allergy line (one person allergic to that one allergen at a time), written out in full as a `Record<string, string[]>` and read by a person. It fails when a pick is added without being thought about. At least these rows, which pin the gaps closed above: Frozen waffles → wheat, eggs, milk; Granola bar → peanuts, tree nuts; Cereal and milk → milk, wheat; Trail mix → peanuts, tree nuts; PB&J → peanuts, wheat; Turkey sandwich → milk, wheat; Yogurt and granola → milk, tree nuts. Any other surprising row is fixed in `families.ts` `often`, never in a second list.
- [ ] **Step 2: Run `npx vitest run tests/unit/basics-copy.test.ts tests/unit/basics-allergens.test.ts tests/unit/families.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement.** The families edit is shared data: run `flags.test.ts`, `flag-lines.test.ts`, `families.test.ts` and `swap-allergy-words.test.ts`, and list any dinner assertion that changes in the commit body (a dinner listing waffles now flags wheat, eggs and milk, which is correct).
- [ ] **Step 4: Run the files and the four checks.** Expected: green.
- [ ] **Step 5: Commit** `feat: words and allergy lines for usual breakfasts and lunchboxes; packaged foods in the allergen list`.

---

### Task 5a: Household — the section — review tier: **full**

**Files:**
- Create: `components/basics/BasicsSection.tsx`, `components/basics/PickFlagLines.tsx`, `tests/unit/basics-section.test.tsx`
- Modify: `app/(app)/household/HouseholdScreen.tsx` (one import, and `<BasicsSection household={household} people={people} />` on the line directly before `<StaplesSection household={household} />`), `tests/unit/allergy-wording.test.ts` (adds `lib/domain/basics.ts`, `lib/domain/basic-picks.ts`, `lib/week/basics-copy.ts` and `...sourceFiles('components/basics')` to `strict`, and `'lib/week/basics-copy.ts'` and `'components/basics/PickFlagLines.tsx'` to the `arrayContaining` list)

**Interfaces:**
- Consumes: Tasks 1–4; `listStaples` (`lib/db/queries/list.ts`); `findWeek` (`lib/db/queries/weeks.ts`); `weekStartFor`, `daysOfWeek`; `subscribeHousehold`; `ErrorBanner`, `SkeletonLines`, `Icon`.
- Produces:
  ```ts
  export function PickFlagLines(props: { lines: PickLine[]; labelsLine?: boolean }): JSX.Element | null;  // FlagLines' look: TriangleAlert + head in text-error semibold, body below; dislike quiet
  export function BasicsSection(props: { household: Household; people: Person[] }): JSX.Element;   // <section aria-label="Breakfasts and lunches" data-testid="basics-section">
  ```
- **PickFlagLines** draws `PickLine`s with the classes `FlagLines` uses (read `components/flags/FlagLines.tsx` and copy its markup, not its text logic). An allergy line is `role="note"`, head `text-small font-semibold text-error`, body `text-small text-ink`. A dislike is `text-small text-ink-soft`. With `labelsLine`, it ends with `LABELS_LINE` in `text-small text-ink-soft`. It renders nothing with no lines and no `labelsLine`.
- **Section** (artboards 01, 09): heading `SECTION_TITLE` (`text-heading`), `SECTION_SUB` (`text-small text-ink-soft`), then a bordered list (`rounded-md border border-line bg-surface`) of row buttons, each ≥ 44 px: an icon (`Soup` for breakfasts, `Backpack` for lunchboxes), the title, `rowSummary` under it in `text-small text-ink-soft`, and at the right `SET_UP` (`text-small font-semibold`) when not set up, else a `ChevronRight`. Rows: `BREAKFAST_ROW`, then `boxRow(personLabel(p, people))` for each person with `isChild(p)` in household order. Under a row's summary: `<PickFlagLines lines={basicAllergyLines(basic, whoFor(...), people)} />`. With no child: `NO_CHILDREN` under the list in `text-small text-ink-soft`. A row's tap calls a `onOpen(slot, person)` handler that Task 5b connects to the editor; until then it does nothing.
- **Loading:** `listBasics`, `listStaples` and this week's row (`findWeek` for `days_off`, `[]` when there is no row yet) are read together. Until all three arrive, each row shows `SkeletonLines` in place of its summary and is disabled, so an allergy line never waits on a later request. A failed load shows `ErrorBanner` with `LOAD_FAILED` and `TRY_AGAIN`. The section subscribes to `["basics", "weeks", "staples"]` with `subscribeHousehold` and reloads. `people` comes from `HouseholdScreen`'s live state, so a child added a moment ago has a row at once, and a deleted child's row goes with them.

- [ ] **Step 1: Write the failing tests** (`basics-section.test.tsx`, React Testing Library as `stores-section-safeway.test.tsx`; queries mocked with `vi.mock`):
  - With `familyOfFive` and no basics: "Weekday breakfasts", "Son’s lunchbox", "Daughter (6)’s lunchbox", "Daughter (4)’s lunchbox", four "Not set up yet" and four "Set up". With two adults only: `NO_CHILDREN`.
  - While `listBasics` is pending, rows are disabled. When it rejects, `LOAD_FAILED` and "Try again" show, and "Try again" calls it again.
  - A Daughter (4) basic with Trail mix and Granola bar, for her `['peanuts', 'tree nuts']`, shows on her row one line per (pick, allergy), heads "Tree nut allergy: Daughter (4)" and "Peanut allergy: Daughter (4)", and no text "recipe". Son's row has none.
  - `PickFlagLines` with `labelsLine` and no lines shows only "Packaged foods vary. Check every label."
- [ ] **Step 2: Run `npx vitest run tests/unit/basics-section.test.tsx tests/unit/allergy-wording.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement** the two components and the one-line mount.
- [ ] **Step 4: Run the four checks.** Expected: green, including `design-guard.test.ts` and `allergy-wording.test.ts`.
- [ ] **Step 5: Commit** `feat: breakfasts and lunches section on Household`.

---

### Task 5b: Household — the editor, chips and your own food — review tier: **full**

**Files:**
- Create: `components/basics/BasicEditor.tsx`, `components/basics/PickChips.tsx`, `components/basics/OwnFoodForm.tsx`, `tests/unit/basic-editor.test.tsx`
- Modify: `components/basics/BasicsSection.tsx` (the row tap opens the editor in a `Sheet`; `saveBasic` on Save, then reload)

**Interfaces:**
- Consumes: Tasks 1–5a; `useOffline` (`components/verdicts/useDinnerToAsk.ts`); `Sheet`; `Button`, `TextField`, `Segmented`, `Icon`.
- Produces:
  ```ts
  export function BasicEditor(props: { slot: BasicSlot; person: Person | null; people: Person[]; initial: Basic | null; weekDays: Day[]; daysOff: Day[];
    staples: { canonical: string; active: boolean }[]; offline: boolean; onSave: (b: { days: Day[]; picks: Pick[] }) => Promise<void>; onClose: () => void }): JSX.Element;
  export function PickChips(props: { label: string; kind: PickKind; slot: BasicSlot; options: Pick[]; value: Pick[]; who: Person[]; people: Person[];
    disabled: boolean; onChange: (v: Pick[]) => void }): JSX.Element;          // owns the "+ Your own" chip and OwnFoodForm
  export function OwnFoodForm(props: { kind: PickKind; slot: BasicSlot; onAdd: (p: Pick) => void; onCancel: () => void }): JSX.Element;
  ```
- **Editor** (artboards 02–04), in `Sheet` with `title` from `editorIntro`. Top to bottom:
  1. The sub line.
  2. `<PickFlagLines lines={[]} labelsLine />` when `showsLabelsLine(who)`: the standing line, whether or not anything matched.
  3. Seven day buttons in `weekDays` order (`aria-pressed`, `dayShort`, `min-h-11`, chosen = `border-ink bg-ink text-ground`, else `ghostButton`) inside `role="group"` `aria-label="Days"`. Mon–Fri are on for a new basic.
  4. Breakfast: one `PickChips` "Breakfasts" (options `BREAKFASTS` plus the basic's own picks). Lunch: three, "Mains", "Sides", "Snacks".
  5. `stapleNote` when not null (`text-small text-ink-soft`).
  6. The box (`rounded-md bg-sunk p-3`, `aria-live="polite"`): breakfast `breakfastWeekLine(planBasic(draft, activeDays(draft, weekDays, { daysOff: [], replaced: [] })))` in `text-small font-semibold`, then `breakfastNotes`. Lunch: `boxWeekLines(planBasic(draft, activeDays(draft, weekDays, { daysOff, replaced: [] })).length, activeDays(draft, weekDays, { daysOff: [], replaced: [] }).length, daysOff ∩ draft.days, weekDays)`, or `NO_MAIN` when no main is picked.
  7. `Button variant="main"` "Save". It is disabled while offline or while saving (`busy`, `busyLabel` "Saving…"). Save calls `onSave`, then closes. A failure shows `SAVE_FAILED` (`role="alert"`, `text-error`) and keeps the sheet open. Offline, the day buttons, chips and Save are disabled, and `OFFLINE` shows above Save.
  - What is saved: the days and the **picked** picks only, each with its foods copied in (a later change to a built-in list never changes what a household buys). An own pick that is un-picked is still offered until the sheet closes, then gone.
- **PickChips:** `role="group"` `aria-label={label}`, `flex flex-wrap gap-2`. Each chip is a `button` `aria-pressed`, `min-h-11`, wrapping to two lines for long names (`text-left`, no `whitespace-nowrap`). Chosen = `border border-ink bg-ink font-semibold text-ground`; not chosen = `ghostButton`. A chip whose `pickAllergyLines(pick, who, people)` has an allergy line carries `<Icon icon={TriangleAlert} size={18} />` before its name and `border-error` when not chosen, and its accessible name ends ", allergy warning". Under the group: `<PickFlagLines lines={…} />` with the lines of every **picked** pick. It is never blocked or swapped. The last chip is `OWN` (`border-[1.5px] border-dashed border-line-strong`). Tapping it replaces the chip with `OwnFoodForm` in place, and a new own pick is added picked.
- **OwnFoodForm** (artboard 04): `TextField` "What is it?"; `TextField` "In one lunchbox" (or "For one adult" for breakfasts), `inputMode="decimal"`; then `Segmented` `label="Unit"` with `OWN_UNITS` ("each", "oz", "cup"), "each" chosen first, and under it in `text-small text-ink-soft`: "Each is one whole item, like one apple or one cheese stick." Then `Button variant="ghost"` "Add to {mains|sides|snacks|breakfasts}" and "Cancel". `ownPick`'s error goes under the fields with `role="alert"`. There is no free-text unit.

- [ ] **Step 1: Write the failing tests** (`basic-editor.test.tsx`):
  - The editor for Son: Mon–Fri pressed; the box reads "Pick at least one main to start." / "Sides and snacks can wait."; tapping Turkey sandwich, Cheese quesadilla, Apple and Granola bar makes it read "This week: 5 lunchboxes."; Save calls `onSave` with `days` Mon–Fri and exactly those four picks, each with its foods.
  - With `daysOff: ['thu','fri']`: "This week: 3 lunchboxes." and "No school Thursday and Friday."
  - Daughter (4) with `['tree nuts']`: the standing line "Packaged foods vary. Check every label." shows before anything is picked; Trail mix is marked ("…, allergy warning"); picking it shows "Tree nut allergy: Daughter (4)" and "Trail mix often has tree nuts. Check labels.", and the chip stays picked. Son's editor (no allergy) has neither the mark nor the standing line.
  - Son with `dislikes: ['yogurt']`: picking Yogurt shows "Has yogurt. Son won’t eat it."
  - Own food: "+ Your own" → empty name → "Add to snacks" shows "Give it a name."; "Seaweed snacks", 1, "each" → a pressed chip "Seaweed snacks". The unit is a radio group with exactly "each", "oz" and "cup".
  - `offline` disables Save and shows "You’re offline. Connect to change this." A rejected `onSave` shows "That didn’t save. Try again." and the sheet stays.
  - An active "whole milk" staple with Cereal and milk picked shows the staple note.
  - `basics-section.test.tsx` (added): tapping "Son’s lunchbox" opens the editor titled "Son’s lunchbox".
- [ ] **Step 2: Run `npx vitest run tests/unit/basic-editor.test.tsx tests/unit/basics-section.test.tsx`.** Expected: FAIL.
- [ ] **Step 3: Implement** the three components and the section's sheet.
- [ ] **Step 4: Run the four checks.** Expected: green, including `design-guard.test.ts` and `allergy-wording.test.ts`.
- [ ] **Step 5: Commit** `feat: set up usual breakfasts and each child's lunchbox`.

---

### Task 6: The week's card and the school-days sheet — review tier: **full**

**Files:**
- Create: `components/basics/BasicsCard.tsx`, `components/basics/SchoolDaysSheet.tsx`, `tests/unit/basics-card.test.tsx`
- Modify: `lib/week/basics-copy.ts` (`cardCopy`, `schoolLine`, `schoolSummary`, `addsLine`, `SCHOOL_TITLE`, `schoolSub`), `tests/unit/basics-copy.test.ts`, `components/useWeekData.ts`, `components/WeekScreen.tsx`

**Interfaces:**
- Consumes: Tasks 1–5b; `setDayOff` (Task 2); `extraCost` (Task 3); `basicAllergyLines`, `whoFor`, `showsLabelsLine`, `PickFlagLines` (Tasks 4, 5a); `formatMoney` (`lib/domain/money-input.ts`); `formatWeekRange`; `Segmented`.
- Produces:
  ```ts
  // basics-copy.ts
  export function cardCopy(planned: PlannedBasic[], people: Person[], weekDays: Day[]): { breakfast: string | null; boxHead: string | null; boxSub: string | null };
  export function schoolDaysOf(planned: PlannedBasic[]): Day[];      // every day any lunch basic has, sun…sat order
  export function schoolLine(schoolDays: Day[], daysOff: Day[], weekDays: Day[]): string;
  export function schoolSummary(now: number, usual: number): string;
  export function addsLine(cents: number): string | null;           // null for 0
  // WeekData gains
  basics: Basic[]; daysOff: Day[];
  // components
  export function BasicsCard(props: { planned: PlannedBasic[]; people: Person[]; weekDays: Day[]; daysOff: Day[]; addsCents: number | null; onSchoolDays: () => void }): JSX.Element | null;  // data-testid="basics-card"
  export function SchoolDaysSheet(props: { sb: Sb; weekId: string; weekStart: string; weekDays: Day[]; schoolDays: Day[]; daysOff: Day[];
    countFor: (daysOff: Day[]) => number; usual: number; offline: boolean; onClose: () => void; onChanged: () => Promise<void> }): JSX.Element;
  ```
- Copy (artboards 05, 06, 09):
  - `cardCopy.breakfast`: null with no breakfast basic that has a main. Otherwise `dayRange(days)` + " · " + the picked breakfasts through `lowerFirst`, joined ", ". Example: "Mon to Fri · oatmeal with berries, eggs, toast and bacon, cereal and milk".
  - `boxHead`: null with no lunch basic. "No lunchboxes this week" when lunch basics exist but `lunchboxCount` is 0. Else "{n} lunchboxes" ("1 lunchbox").
  - `boxSub`: "No school all week" when n is 0 and some lunch basic has days; else "{personLabel} {count}" for each child whose plan is not empty, joined " · ". Example: "Son 3 · Daughter (6) 3 · Daughter (4) 1".
  - `schoolLine`: no days off among `schoolDays` → "School " + `dayRange(schoolDays)`; else "No school " + `dayRange(daysOff ∩ schoolDays)`.
  - `addsLine`: "Breakfasts and lunchboxes add about {formatMoney(cents)} to this week’s list."; null for 0. Always "about": many of these rows are estimates.
  - `schoolSummary`: `now === usual` → "{n} lunchboxes this week." ("1 lunchbox this week."); otherwise "{now} lunchboxes this week, down from {usual}. Next week is back to normal."
  - Sheet: title `SCHOOL_TITLE` "School days this week"; sub `schoolSub(weekStart)` = "{formatWeekRange(weekStart)}. Mark the days with no school. Lunchboxes skip them."; one row per school day in week order: `dayName(d)` and `<Segmented label={dayName(d)} options={[{id:'school',label:'School'},{id:'off',label:'No school'}]} />`; then `schoolSummary` (`aria-live="polite"`); then `Button variant="main"` "Done", which closes.
- **Card**: renders nothing when `breakfast` and `boxHead` are both null, so a household with nothing set up sees today's week. A `section` with `aria-label="Breakfasts and lunchboxes"`, `rounded-md border border-line bg-surface`, with no heading of its own. Rows: `Soup` + "Breakfasts" + the line, and under it `<PickFlagLines lines={basicAllergyLines(breakfast, people, people)} />`; `Backpack` + `boxHead` + `boxSub`, and under it, for each child with a lunchbox, `<PickFlagLines lines={basicAllergyLines(theirBasic, [child], people)} />`; then `LABELS_LINE` once (`text-small text-ink-soft`) when `showsLabelsLine` holds for anyone with a planned basic; then `addsLine(addsCents)` (`text-small text-ink-soft`) when not null, so the family can see why the budget moved; and, only with a lunch basic, `CalendarDays` + `schoolLine` + `Button variant="ghost"` "Change" (≥ 44 px). It has no accent. In h1 the week card is the one place on the week where the allergy line stays in view (ruling on the no-confirm-sheet item).
- **Days off** belong to the week and to every child (owner answer 4A). A tap on the sheet calls `setDayOff` at once, then `onChanged()`. While a tap is out, that row's control is disabled. A failure puts the row back and shows `SAVE_FAILED` (`role="alert"`) in place of the summary. Offline, the controls are disabled and `OFFLINE` shows. Breakfasts don't change on a day off.
- **`useWeekData`:** `listBasics` is read **beside** the week's `Promise.all`, caught on its own: a failure gives `basics: []` and never blanks the week (the card is simply absent; the list has its own strict read in Task 3). `daysOff` is `cleanDays(week.days_off)`. The subscription list gains `"basics"`.
- **`WeekScreen`:** `const basics = useMemo(() => data ? weekBasics(data.basics, data.people, days, { daysOff: data.daysOff, breakfastPlanned: [] }, …) : null, […])`. `<BasicsCard>` goes directly after the Dinners `</section>`, inside the same `<div>`, with `bk-gutter mt-3`. `<SchoolDaysSheet>` goes directly after the `BusyNightsSheet` block, opened by a `schoolOpen` state. `countFor(off)` recomputes `lunchboxCount(weekBasics(…{ daysOff: off }).planned)`. `usual` is that count with `[]`. `addsCents` is `list.raw ? extraCost(list.raw) : null` in a `useMemo` on `list.raw`. The budget at the bottom already includes the usuals, through `useWeekList` (Task 3).

- [ ] **Step 1: Write the failing tests.**
  - `basics-copy.test.ts`: `cardCopy` for the artboard's week (breakfasts oatmeal, eggs, cereal Mon–Fri; Son and Daughter (6) Mon–Fri; Daughter (4) Tue+Thu; Thu and Fri off) → { "Mon to Fri · oatmeal with berries, eggs, toast and bacon, cereal and milk", "7 lunchboxes", "Son 3 · Daughter (6) 3 · Daughter (4) 1" }. Nothing set up → all null. Every school day off → "No lunchboxes this week" / "No school all week". One box → "1 lunchbox". `schoolLine`: three cases ("School Mon to Fri", "No school Thu and Fri", "No school Mon to Fri"). `schoolSummary`: "5 lunchboxes this week.", "1 lunchbox this week.", "7 lunchboxes this week, down from 12. Next week is back to normal." `addsLine(6412)` → "Breakfasts and lunchboxes add about $64.12 to this week’s list." (in `formatMoney`'s own form); `addsLine(0)` → null.
  - `basics-card.test.tsx`: no card with nothing set up. With Daughter (4) allergic to tree nuts and Trail mix in her box, the card shows "Tree nut allergy: Daughter (4)" under the lunchbox line, and "Packaged foods vary. Check every label." once. With `addsCents` 6412 it shows the adds line. "Change" calls `onSchoolDays`. The sheet: tapping Thursday's "No school" calls `setDayOff(sb, weekId, 'thu', true)` and then `onChanged`. A rejected call puts Thursday back to "School" and shows "That didn’t save. Try again." Offline disables both choices.
- [ ] **Step 2: Run `npx vitest run tests/unit/basics-copy.test.ts tests/unit/basics-card.test.tsx`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/busy-nights.spec.ts`.** Expected: green (nothing set up means no card, so the existing week specs are unchanged).
- [ ] **Step 5: Commit** `feat: breakfasts and lunchboxes on the week, with school days week by week`.

---

### Task 7: h1 end to end, docs, version — review tier: **full**

**Files:**
- Create: `e2e/basics.spec.ts`, `e2e/helpers/basics.ts` (`openBasic(page, rowName)`, `pick(page, group, name)`, `listAmount(page, food)` reading a row as `e2e/list.spec.ts` does)
- Modify: `e2e/a11y.spec.ts` (the section, the editor open, the card and the school-days sheet, in both looks, through its existing audit), `docs/superpowers/specs/` (copy `design.md` → `2026-12-02-family-phase-h-design.md` and `questions.md` → `2026-12-02-family-phase-h-questions.md`), `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `docs/superpowers/plans/2026-11-26-premium-pass.md` (rollout list: the section, editor, card and sheet, checked in Butter and Cast Iron), `package.json` (the next minor after `main` at this point: 0.8.0 if phase (g) has not shipped, else the one after g's)

**Interfaces:**
- Consumes: everything above; `createHousehold`, `FAMILY`, `setFoods`, `joinAsPartner` (`e2e/helpers/household.ts`); `weekBudget` (`e2e/helpers/flows-a.ts`); `clientFor` (`e2e/helpers/db.ts`); `pinToday` (`e2e/helpers/clock.ts`).

- [ ] **Step 1: Write `e2e/basics.spec.ts`** (header as `e2e/fits-this-week.spec.ts`; each test makes its own household with `FAMILY`, never picks a store and never sends a cart). One test per bullet:
  - A new household: `/week` has no `basics-card`. `/household`'s `basics-section` shows "Weekday breakfasts" and three lunchbox rows, all "Not set up yet", including "Daughter (6)’s lunchbox" and "Daughter (4)’s lunchbox".
  - Son's lunchbox: Mon–Fri pressed; "Pick at least one main to start."; tap Turkey sandwich, Cheese quesadilla, Apple, Granola bar → "This week: 5 lunchboxes." → Save → the row reads "Turkey sandwich, cheese quesadilla and 2 more · Mon to Fri". Reload: unchanged.
  - `/list` has rows for sandwich bread (6 oz), sliced turkey (6 oz), flour tortillas (2), apples (5) and granola bars (5). `/week`'s card reads "5 lunchboxes", "Son 5" and "School Mon to Fri", shows "Breakfasts and lunchboxes add about $", and the budget total is higher than before setup.
  - "Change" → Thursday and Friday "No school" → "3 lunchboxes this week, down from 5. Next week is back to normal." → Done → the card reads "3 lunchboxes" and "No school Thu and Fri"; `/list`: apples 3, sandwich bread 4 oz. Through `clientFor`: this week's `days_off` is `{thu,fri}`.
  - Weekday breakfasts: Oatmeal with berries + Eggs, toast and bacon → "This week: oatmeal Mon, Wed and Fri, eggs Tue and Thu." and "Mom skips the bacon. Kids get smaller helpings." → Save. `/list` has rolled oats, eggs and bacon, and the `/week` total went up.
  - Your own: under Snacks, "+ Your own" → empty → "Give it a name."; "Seaweed snacks", 1, unit "each" → "Add to snacks" → pressed → Save → `/list` has a seaweed snacks row.
  - Allergy (Daughter (4) given `allergies: ['peanuts', 'tree nuts']` with `setFoods`): her editor shows "Packaged foods vary. Check every label." before anything is picked and marks Trail mix and Granola bar. Picking Trail mix shows "Tree nut allergy: Daughter (4)" and "Peanut allergy: Daughter (4)", each with "Check labels.", and no "recipe". After Save, her Household row and the `/week` card show "Tree nut allergy". The page text never matches `/\bsafe\b|nut-free|allergen-free|free of/i`. Son's editor has no mark on Trail mix and no standing line.
  - Daughter (4) on Tue and Thu only: un-press Mon, Wed, Fri → "This week: 2 lunchboxes." → her row ends "Tue and Thu".
  - Deleting a child (phase (a)'s two taps) removes their lunchbox row, and their foods leave `/list`.
  - Two phones (`joinAsPartner`): one saves a lunchbox; the other's `/week` card shows the count within 5 s with no reload. A day off marked on one shows on the other's card within 5 s.
  - Offline (`context.setOffline(true)` after load): `/list` keeps the lunchbox rows; the editor's Save is disabled with "You’re offline. Connect to change this."
  - A failed read never shows a cheaper week: in a fresh context with Son's lunchbox saved, `page.route('**/rest/v1/basics*', (r) => r.abort())` → `/list` shows its "couldn’t load" state and no rows. In a context that loaded `/list` once, the same abort on reload keeps the cached rows, the apples row included.
  - Slots already filter in h1: a `week_meals` row with `slot = 'breakfast'` seeded through `clientFor` (with `slots` still `{dinner}`) adds none of its meal's foods to `/list`.
  - Day buttons, chips, the unit choice, the "Change" button, the radios and the rows are at least 44 × 44. There is no sideways scroll at 360 px with the editor open, with a pick name of 60 characters. The `android-small` project covers 360 px.
- [ ] **Step 2: Run `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/basics.spec.ts e2e/list.spec.ts e2e/a11y.spec.ts`.** Expected: PASS in all three projects.
- [ ] **Step 3: Docs and version.** Backlog gains: "Per-child numbers of sides and snacks (phase h question 3 B)", "Day off for one child (phase h question 4 B)", "A lunchbox for an adult", "Leftovers into a lunchbox (Cook double for lunch)", "A confirm sheet before picking an allergen lunchbox food, as for dinners". `package.json` and the lockfile get the version.
- [ ] **Step 4: Run the four checks and the full e2e (`flock /tmp/basket-e2e.lock scripts/e2e-local.sh`).** Expected: green.
- [ ] **Step 5: Commit** `test: breakfasts and lunchboxes end to end; docs; <version>`.
- [ ] **Step 6 (controller):** whole-branch review by the advisor model against Review Focus 1–5 and the allergy wording rule. Tag `h1-ready`.

## Release h1 (controller only)

Releases follow the owner's standing approval. **The owner's actions are:** one tap to approve the 0025 migration, and the phone check. Every other production step is a read or a deploy by fast-forward. If an MCP write asks for a confirmation that is cancelled or refused, stop, say so, and wait. Never route around it.

0. **Gates.**
   - CI is green on `family-h` at `h1-ready`, including `e2e/basics.spec.ts` in all three projects.
   - `git merge origin/main` into `family-h` (never rebase). This brings in 0.7.1 (`family-polish`) and, if it has shipped, phase (g). Resolve the shared files as in the table above. Run the four checks and the full e2e, push, and wait for green.
   - If g's `0024_*` came in, check that it touches neither `basics` nor `weeks.days_off`, and that `rls_test.sql`'s `plan(N)` equals the number of tests.
1. **Read-only checks on production** (Supabase `execute_sql`):
   - `select count(*) from public.households where slots[1] is distinct from 'dinner';` must be 0. Otherwise stop and tell the owner: h2 relies on dinner being first.
   - `select count(*) from public.people where household_id is null;` must be 0, so the new unique key builds.
2. **Apply 0025, before the deploy, with one tap.**
   - `list_migrations` shows 0023 (and 0024 if g shipped) and not 0025.
   - `apply_migration` (name `breakfasts_lunchboxes`) with the body of `0025_breakfasts_lunchboxes.sql`, plus one line not in the repo file: `insert into supabase_migrations.schema_migrations (version, name) values ('0025', 'breakfasts_lunchboxes') on conflict do nothing;`.
   - **The owner taps the confirmation.** If the 5 s lock timeout fires, nothing was applied, so try again later.
   - Read-only checks: `relrowsecurity` is true on `basics`; `select count(*) from public.basics` is 0; `basics` is in `supabase_realtime`; `select column_default from information_schema.columns where table_name = 'weeks' and column_name = 'days_off'` is `'{}'::text[]`; `get_advisors` (security) lists nothing new for `basics`. Anything new: stop.
   - If 0025 lands before 0024: the history is out of number order, which the by-hand apply tolerates. Whoever lands second re-runs the advisor check and re-counts `plan(N)`. Nobody runs `supabase db push` until both are in. Tell g's controller.
3. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-h && git push origin main`.
4. **Verify the deploy.** READY, and `get_runtime_errors` shows nothing new for 15 minutes. Signed in, `/week`, `/list` and `/household` load. A household with nothing set up sees no card. Never read or print env values.
5. **Tell the owner it is live, and the phone check** (about five minutes, on both phones):
   1. Household → Breakfasts and lunches → Son's lunchbox → pick a main, two sides and a snack → Save.
   2. Open the list: the lunchbox foods are there, in their aisles.
   3. This week → under the dinners → Change → mark one day "No school" → the count drops, and the other phone shows it within a few seconds.
   4. Pick an allergen food for the child who has that allergy: the warning line shows and stays, on Household and on the week card.
   5. The next day, the list's "not priced" count has gone down (the controller also reads it once from the app after 24 hours).
   - **The budget.** Five breakfasts for five and fifteen lunchboxes can add roughly $60–90 a week, and the $200 budget was set around dinners. The meter may go over, and Plan my week will have less room for dinners. The card says what the usuals add ("Breakfasts and lunchboxes add about …"). Suggest looking at the weekly budget in Household after the first week.
   - **Use it up** covers a whole row: "apples" on Use it up marks all the week's apples, lunchbox apples included, as "I have it", as it does for dinners.
   - **The first week** many new foods are unpriced until Fred Meyer lookups land (25–40 foods, through the usual daily cap); the total shows its usual "not priced" count meanwhile.
   - **What departs from the drawn design:** the allergy line uses Basket's usual dinner wording ("Trail mix often has tree nuts. Check labels."), one line per allergy, plus a standing "Packaged foods vary. Check every label." for a child with any allergy; there is no confirm sheet before picking an allergen food (the line stays on Household and the week card instead); built-in amounts are in ounces, and "Your own" offers each, oz or cup; the card sits under the dinner pinboard, below the busy, use-it-up and sales lines; and everything is drawn in both looks.

**Stop.** h1 can be turned off without a migration by reverting the merge on `main`. The `basics` table and `days_off` stay, unused and harmless. (Reverting h1 also removes its slot filter, so revert h2 first if it is live, and reset `slots` as h2's Stop note says.)

---

# Release h2 — day by day

h2 starts from `family-h` after h1 is live (merge `origin/main` first). No migration.

### Task 8: Turning breakfast and lunch on — review tier: **full**

**Files:**
- Create: `tests/unit/slots.test.ts`
- Modify: `lib/db/queries/basics.ts` (`setSlots`), `lib/week/basics-copy.ts` (`Slot`, `shownSlots`, `slotWords`, `PLAN_BREAKFASTS`, `PLAN_LUNCHES`), `components/basics/BasicsSection.tsx` (the two switches), `lib/useWeekList.ts` (`breakfastPlanned`), `components/useWeekData.ts` (`slots` read fresh; `WeekData.slots: string[]`), `components/ui/Switch.tsx` (only if g's `disabled` is not on main yet; see the shared-files table), `tests/unit/basics-queries.test.ts`, `tests/unit/build-list.test.ts`, `tests/unit/basics-section.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–7; `plannedDays`, the slot filter and `readSlots` (Tasks 2, 3, already in h1); `updateHousehold` (`lib/db/queries/household.ts`; `slots` is already in `HouseholdPatch`).
- Produces:
  ```ts
  export type Slot = 'dinner' | 'breakfast' | 'lunch';
  export function shownSlots(slots: readonly string[] | null | undefined, hasLunchboxes: boolean): Slot[];
    // 'dinner' first, then 'breakfast' when on, then 'lunch' when on OR when any lunchbox is set up; known ones only; always has 'dinner'
  export function slotWords(slot: string): { one: string; title: string };          // dinner → { 'dinner', 'Dinners' }; unknown → dinner's
  export async function setSlots(sb: Sb, householdId: string, on: { breakfast: boolean; lunch: boolean }): Promise<string[]>;
  ```
- Rules and copy (artboard 01):
  - **Step 0 (controller), before this task starts:** ask the owner the review's S4 question, in plain words: "Show the Lunches view whenever a lunchbox is set up, so you can read each day's boxes at 7 am without turning on 'Plan other lunches'? The switch would then only add lunches at home." The plan builds **yes** (`hasLunchboxes` counts). If the owner says no, `shownSlots` ignores `hasLunchboxes` (pass `false` everywhere) and Task 10's matching e2e bullet is dropped; nothing else changes.
  - `setSlots` writes `['dinner', …]`, adding `'breakfast'` and then `'lunch'` when on, through `updateHousehold`. Dinner is always first, because eight readers take `slots[0]` as the dinner slot.
  - `BasicsSection` gains a second bordered list under the rows: `PLAN_BREAKFASTS` "Plan other breakfasts" / "Pick one for any day, like pancakes on Saturday." and `PLAN_LUNCHES` "Plan other lunches" / "Pick a lunch at home for any day.", each with `Switch` (`label` = the title, `describedBy` = the line's id). They are off by default. A change calls `setSlots` at once. A failure puts it back and shows `SAVE_FAILED`. Offline, the switches are disabled, with `OFFLINE`. The section holds the slots in state (seeded from `household.slots`, refreshed by `readSlots` on a `households` subscription), so the switches follow the other phone.
  - `useWeekList`'s load (which already reads `slots` fresh and filters by them since Task 3) now passes `breakfastPlanned: slots.includes('breakfast') ? plannedDays(weekMeals, 'breakfast') : []` to `weekBasics`. A picked breakfast in a slot later turned off buys nothing, and the usual breakfast it replaced is bought again. Turning it back on brings both back.
  - `useWeekData` adds `slots` to its existing `households` select (`busy_days, slots`) and exposes `slots`.

- [ ] **Step 1: Write the failing tests.**
  - `slots.test.ts`: `shownSlots(['dinner'], false)` → `['dinner']`; `(['lunch','dinner','brunch'], false)` → `['dinner','lunch']`; `([], false)` and `(null, false)` → `['dinner']`; `(['dinner'], true)` → `['dinner','lunch']`; `(['dinner','breakfast'], true)` → `['dinner','breakfast','lunch']`. `slotWords('breakfast')` → `{ one: 'breakfast', title: 'Breakfasts' }`; `slotWords('brunch')` equals `slotWords('dinner')`.
  - `basics-queries.test.ts`: `setSlots({ breakfast: false, lunch: true })` writes `['dinner','lunch']`; `{ true, true }` writes `['dinner','breakfast','lunch']`; `{ false, false }` writes `['dinner']`.
  - `build-list.test.ts`: with the breakfast basic on Mon–Fri and `breakfastPlanned: ['mon']`, the `extra` built by `weekBasics` has four days of oats, not five.
  - `basics-section.test.tsx` (added): toggling "Plan other breakfasts" calls `setSlots` with `{ breakfast: true, lunch: false }`; a rejection puts the switch back and shows "That didn’t save. Try again."; offline disables both switches.
- [ ] **Step 2: Run `npx vitest run tests/unit/slots.test.ts tests/unit/basics-queries.test.ts tests/unit/build-list.test.ts tests/unit/basics-section.test.tsx`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the four checks.** Expected: green.
- [ ] **Step 5: Commit** `feat: turn breakfast and lunch on for the week`.

---

### Task 9a: The tabs and the day lists — review tier: **full**

**Files:**
- Create: `components/basics/SlotTabs.tsx`, `components/basics/SlotDays.tsx`, `components/basics/UsualRow.tsx`, `components/basics/LunchboxRow.tsx`, `tests/unit/slot-days.test.tsx`
- Modify: `lib/week/basics-copy.ts` (`usualNote`, `boxLines`, `slotHelp`, `addLabel`, `NO_LUNCHBOXES`), `tests/unit/basics-copy.test.ts`, `components/WeekScreen.tsx`, `components/week/OpenDay.tsx`

**Interfaces:**
- Consumes: Tasks 1–8; `pickAllergyLines`, `whoFor`, `showsLabelsLine`, `schoolLine`, `schoolDaysOf` (Tasks 4, 6); `PickFlagLines` (5a); `SchoolDaysSheet` (6); `MealTile`; `Segmented`.
- Produces:
  ```ts
  export function usualNote(pick: Pick, people: Person[]): string;                 // "The usual" | "The usual · Mom skips the bacon"
  export function boxLines(planned: PlannedBasic[], day: Day, people: Person[]): { personId: string; who: string; what: string; lines: PickLine[] }[];
  export function slotHelp(slot: 'breakfast' | 'lunch', canAdd: boolean): string;
  export function addLabel(slot: string, busy: boolean): string;                   // "Add dinner" | "Add a quick dinner" | "Add breakfast" | "Add lunch"
  export const NO_LUNCHBOXES = 'No lunchboxes';
  export function SlotTabs(props: { slots: Slot[]; value: Slot; onChange: (s: Slot) => void }): JSX.Element | null;   // null with one slot
  export function SlotDays(props: { slot: 'breakfast' | 'lunch'; canAdd: boolean; days: Day[]; today: Day | null; weekMeals: WeekMeal[]; meals: Map<string, MealRow>;
    photos: Record<string, string | null>; planned: PlannedBasic[]; daysOff: Day[]; people: Person[]; onOpen: (d: Day) => void; onSchoolDays: () => void }): JSX.Element;
  export function UsualRow(props: { day: Day; today: boolean; name: string; note: string }): JSX.Element;   // a link to /week/add?day=…&slot=breakfast
  export function LunchboxRow(props: { day: Day; today: boolean; lines: ReturnType<typeof boxLines>; addHref: string | null }): JSX.Element;
  // OpenDay gains: slot-aware words and stamp
  ```
- Rules and copy (artboards 07, 08, adapted to the shipped week):
  - `WeekScreen`: `const [view, setView] = useState<Slot>('dinner')`. It is never stored, so the week always opens on Dinners. `SlotTabs` (`Segmented` with `label="Which meal"`, labels from `slotWords(...).title`) renders directly above the Dinners `<section>` when `shownSlots(data.slots, data.basics.some(b => b.slot === 'lunch' && b.picks.length > 0)).length > 1`. If the shown view's tab goes away, it falls back to Dinners. The existing `slot` constant stays the dinner slot. On Dinners everything is as today: hero, pinboard, `BusyLine`, `UseUpLine`, `SalesLine`, `BasicsCard`. On Breakfasts or Lunches, the hero, pinboard, those lines and the card are not rendered, and `<SlotDays>` renders in a `<section aria-label={slotWords(view).title}>`. Things above the tabs (the verdict card, and phase (g)'s prep card) stay on every view. The pinboard's reveal and flip code is untouched. `canAdd` is `data.slots.includes(view)`.
  - `SlotDays`, top to bottom:
    1. `slotHelp`, `text-small text-ink-soft`, shown only when that kind of basic has a plan this week. Breakfast → "Your usual breakfasts fill in by themselves. Tap a day to pick something else."; lunch with `canAdd` → "Lunchboxes fill in by themselves. Add a lunch at home on any day."; lunch without → "Lunchboxes fill in by themselves."
    2. **Lunches only:** the school line and its "Change" (`CalendarDays` + `schoolLine` + `Button variant="ghost"` "Change", which calls `onSchoolDays` to open the same `SchoolDaysSheet` as the card), and `LABELS_LINE` once when `showsLabelsLine` holds for any child with a lunchbox.
    3. One row per day in week order, one column, `gap-2`, each `data-testid="slot-row-{day}"`. Today's row is marked with a stamp "Today · {dayShort}" (`text-label bk-caps text-ink font-semibold`; not the accent, which stays for dinner's "Tonight"); other rows have `dayShort`.
    - **Breakfasts:** a picked breakfast (a `week_meals` row with `slot = 'breakfast'`) → a full-width `MealTile` (photo and note as a dinner) that opens `MealSheet` through `onOpen`. Else, when the breakfast plan has that day → `UsualRow` with the pick's name and `usualNote`. Else → `OpenDay` with `slot="breakfast"`.
    - **Lunches:** a picked lunch → `MealTile` first. Then, when any child's plan has that day → `LunchboxRow`: head "{n} lunchbox{es}", then per child "{who}: {what}" (`who` = `personLabel`, `what` = that day's pick names through `lowerFirst`, joined ", "), and under a child's line `<PickFlagLines lines={allergy lines of that day's picks for that child} />`. With `canAdd`, at its right is an `IconButton` `Plus` link (`label` "Add a lunch at home for {dayName}") to `/week/add?day={d}&slot=lunch`, absent when a lunch is already picked that day. With neither a picked lunch nor lunchboxes: with `canAdd`, `OpenDay` with `slot="lunch"`; without, a plain row with the stamp and `NO_LUNCHBOXES`. Either way, "No school" (`text-small text-ink-soft`, at the row's right) replaces `NO_LUNCHBOXES` / sits beside "Add lunch" when the day is a school day marked off this week.
    - `UsualRow` and `LunchboxRow` use `bg-ground border border-line rounded-md`, so a usual reads quieter than something picked. Neither has a photo. Both are ≥ 44 px tall.
  - `usualNote`: "The usual", plus " · {namesLabel} skips the {food}" for the first meat or fish food of the pick that someone does not eat.
  - `OpenDay`: its words come from `addLabel(slot, busy)`; `busy` is passed only on Dinners (busy nights stay dinner-only). Its "Tonight · {day}" stamp (accent) stays for dinner; for another slot it reads "Today · {day}" in ink.

- [ ] **Step 1: Write the failing tests.**
  - `basics-copy.test.ts`: `usualNote` for oatmeal → "The usual"; for eggs, toast and bacon with `familyOfFive` → "The usual · Mom skips the bacon". `boxLines` on Monday for Son (turkey sandwich, apple, baby carrots, granola bar) → `{ who: 'Son', what: 'turkey sandwich, apple, baby carrots, granola bar', lines: [] }`; for Daughter (4) with tree nut and peanut allergies and trail mix, two allergy lines, neither containing "recipe". A day off → `[]`. `slotHelp` for the three cases. `addLabel('dinner', true)` → "Add a quick dinner"; `addLabel('lunch', true)` → "Add lunch".
  - `slot-days.test.tsx`: Breakfasts with a usual on Monday shows "Oatmeal with berries" / "The usual"; a picked breakfast on Saturday shows its tile; a day with neither shows "Add breakfast"; today's row reads "Today · Mon". Lunches with Thursday off shows "Add lunch" and "No school" on Thursday; Monday's "+" has the label "Add a lunch at home for Monday", and is absent when a lunch is picked Monday. With `canAdd` false, there is no "+" and no "Add lunch", and an empty Saturday reads "No lunchboxes". The school line's "Change" calls `onSchoolDays`. The allergy lines show under Daughter (4)'s line only, and "Packaged foods vary. Check every label." shows once.
- [ ] **Step 2: Run `npx vitest run tests/unit/basics-copy.test.ts tests/unit/slot-days.test.tsx`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.** No existing e2e turns a slot on or sets up a lunchbox, so no existing assertion changes.
- [ ] **Step 4: Run the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/basics.spec.ts`.** Expected: green.
- [ ] **Step 5: Commit** `feat: breakfasts and lunches day by day on the week`.

---

### Task 9b: The add screen's words, dinner-only parts, Repeat — review tier: **full**

**Files:**
- Modify: `components/add-meal/AddMealScreen.tsx`, `components/add-meal/SearchTab.tsx`, `app/(app)/week/add/page.tsx` (the title), `components/MealSheet.tsx`, `components/WeekScreen.tsx` (Repeat words and slots; `lastWeek` count), `components/useWeekData.ts` (`lastWeek.count` counts shown slots), `lib/db/queries/weeks.ts` (`copyWeek` takes the slots to copy), `lib/week/basics-copy.ts` (`repeatWords`), `tests/unit/basics-copy.test.ts`, `tests/unit/meal-sheet-regular.test.tsx`, `tests/unit/weeks-queries.test.ts`

**Interfaces:**
- Consumes: Tasks 8, 9a.
- Produces:
  ```ts
  export function repeatWords(slotCount: number): { question: string; action: string };
  export async function copyWeek(sb: Sb, fromWeekId: string, toWeekId: string, slots?: readonly string[]): Promise<void>;  // only rows in `slots` when given
  // SearchTab gains `what?: string` (default "dinner")
  ```
- Rules:
  - `AddMealScreen`: the heading is "{dayName} {slotWords(slot).one}" ("Saturday breakfast"). `SearchTab`'s label reads "What’s for {what}?". Phase (b)'s busy banner shows only when `slot === 'dinner'`. The page's title stays "Add a dinner" for the dinner slot and is "Add a meal" otherwise, through `generateMetadata` (check `node_modules/next/dist/docs/` first). A breakfast or lunch added this way is scaled for the whole household by the existing `scaleMeal` (design). A breakfast added on a usual day replaces that day's usual breakfast (Task 8's `breakfastPlanned`). A lunch at home never replaces lunchboxes.
  - `MealSheet`: `CookDoubleRow` and its take-off note render only when `weekMeal.slot === 'dinner'`. If phase (g)'s `AheadLine` is present, it too renders only for dinner (g never reminds about other slots). Cook mode's button stays for every slot.
  - Repeat: `copyWeek` gets `data.slots` (the slots that are on), so a slot that is off is never carried into this week, and `lastWeek.count` counts only rows in those slots (the button is disabled when last week had none). With one slot on, the sheet's words are unchanged. With more, `repeatWords(n)` gives "Copy last week’s meals into this week? This replaces what’s planned." and "Copy meals". `copyWeek` never copies `days_off`.
  - Verdicts ("How was dinner?"), busy nights, Plan my week and use-it-up's "next open night" keep reading `slots[0]`, which is dinner. Nothing changes there.

- [ ] **Step 1: Write the failing tests.**
  - `basics-copy.test.ts`: `repeatWords(1)` → the existing dinner words ("Copy last week’s dinners into this week? This replaces what’s planned.", "Copy dinners"); `repeatWords(2)` → the meals words.
  - `meal-sheet-regular.test.tsx` (added case): a breakfast `weekMeal` shows no "Cook double".
  - `weeks-queries.test.ts` (added): `copyWeek(sb, from, to, ['dinner'])` with a dinner row and a breakfast row upserts only the dinner row; with `slots` omitted, both (today's behaviour).
- [ ] **Step 2: Run `npx vitest run tests/unit/basics-copy.test.ts tests/unit/meal-sheet-regular.test.tsx tests/unit/weeks-queries.test.ts`.** Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/leftovers.spec.ts e2e/busy-nights.spec.ts e2e/verdicts.spec.ts e2e/plan-week.spec.ts`.** Expected: green.
- [ ] **Step 5: Commit** `feat: the slot's words on Add a meal; dinner-only parts stay dinner-only; Repeat copies only slots that are on`.

---

### Task 10: h2 end to end, docs, version — review tier: **full**

**Files:**
- Create: `e2e/slots.spec.ts`
- Modify: `e2e/a11y.spec.ts` (the tabs and both day lists, both looks), `docs/superpowers/plans/2026-11-26-premium-pass.md` (rollout list: the two switches, the tabs, the usual row, the lunchbox row with its allergy lines, the school line on Lunches, "No school" on an empty lunch row), `docs/superpowers/specs/2026-11-26-basket-design.md` (one dated line where it says only the dinner slot is used, pointing to the phase (h) spec), `package.json` (the next minor after `main`)

- [ ] **Step 1: Write `e2e/slots.spec.ts`.** One test per bullet:
  - A new household: `/week` has no "Which meal" radio group. Household → "Plan other breakfasts" on → `/week` shows "Dinners" and "Breakfasts" (no "Lunches"), with Dinners chosen. Reload: still Dinners.
  - Lunchboxes alone show Lunches (if the owner said yes to Task 8's Step 0): with Son's lunchbox set up and both switches off, `/week` shows "Dinners" and "Lunches"; Lunches lists Monday's box; there is no "+" and no "Add lunch".
  - Breakfasts with nothing set up: seven "Add breakfast" rows. Mark Saturday busy first; tap Saturday's row → the screen reads "Saturday breakfast" and "What’s for breakfast?", with no busy banner; add Chicken tacos → `/week` opens on Dinners, Saturday's dinner is still empty, and Breakfasts shows the tacos on Saturday. Their sheet has no "Cook double".
  - `/list` has the tacos' foods. Turn "Plan other breakfasts" off → `/list` no longer has them, and `/week` has no radio group. Turn it on → they are back, and Saturday's breakfast is still there.
  - With weekday breakfasts (oatmeal, eggs): Breakfasts shows "Oatmeal with berries" / "The usual" on Monday and "Eggs, toast and bacon" / "The usual · Mom skips the bacon" on Tuesday. Note the rolled oats amount on `/list`; add a picked breakfast on Monday → Monday shows it, and the rolled oats amount drops.
  - Lunches with both switches on, Son and Daughter (6) set up and Thursday off: Monday reads "2 lunchboxes" with a line starting "Son:" and one starting "Daughter (6):"; Thursday reads "Add lunch" and "No school"; Monday's "+" opens "Monday lunch"; after adding, Monday shows the picked lunch above the lunchbox row and the "+" is gone; the lunchbox foods on `/list` are unchanged by it.
  - "Change" at the top of Lunches opens "School days this week"; marking Wednesday off updates Wednesday's row to "No school".
  - The allergy lines show under Daughter (4) on a day her box has trail mix, and under nobody else.
  - Repeat with more than one slot: seed last week with a dinner and a breakfast through `clientFor`; the sheet reads "Copy last week’s meals into this week? This replaces what’s planned."; "Copy meals" brings both. With breakfasts turned off, Repeat copies only the dinner.
  - Phases (a) and (b) still hold with slots on: a breakfast eaten yesterday (seeded) raises no `verdict-card`; Favorites "+" adds to the first empty **dinner**; Plan my week counts only open dinners.
  - Two phones: turning "Plan other lunches" on one shows the "Lunches" tab's "+" links on the other's `/week` within 5 s with no reload, and turning it off takes the picked lunches off the other's `/list`.
  - The radio group, the "+" links, "Change" and the usual rows are ≥ 44 × 44. There is no sideways scroll at 360 px on Lunches.
- [ ] **Step 2: Run `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/slots.spec.ts e2e/basics.spec.ts e2e/a11y.spec.ts`.** Expected: PASS in all three projects.
- [ ] **Step 3: Docs and version.**
- [ ] **Step 4: Run the four checks and the full e2e.** Expected: green.
- [ ] **Step 5: Commit** `test: breakfasts and lunches day by day end to end; docs; <version>`.
- [ ] **Step 6 (controller):** whole-branch review by the advisor model against Review Focus 2 and 4 and the shared-files table. Tag `h2-ready`.

## Release h2 (controller only)

No migration, so no database tap. **The owner's only actions are the answer to Task 8's Step 0 (asked before building) and the phone check.**

0. **Gates.** h1 is live. `git merge origin/main` into `family-h` (never rebase), re-run the four checks and the full e2e, push, and wait for CI to go green. If phase (g) came in since h1, check the `MealSheet` gate on `AheadLine` and that g's `PrepCard` sits above the tabs.
1. **Read-only check:** `select count(*) from public.households where slots[1] is distinct from 'dinner';` is 0. Otherwise stop and tell the owner.
2. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-h && git push origin main`.
3. **Verify the deploy.** READY, and `get_runtime_errors` shows nothing new for 15 minutes. Signed in, `/week` with no slot on and no lunchbox looks as before.
4. **Tell the owner what is new and the phone check:** This week → Lunches → read tomorrow's lunchboxes. Household → turn on "Plan other breakfasts" → This week → Breakfasts → Saturday → add pancakes. Turning a switch off hides those days and takes their picked meals off the list; turning it back on brings them back.
   - **What departs from the drawn design:** breakfasts and lunches show as a one-column list of days beside the dinner pinboard (the drawn week had rows); the Lunches view shows whenever a lunchbox is set up (if the owner said yes); the school line sits at the top of Lunches too; allergy lines use the dinner wording.

**Stop.** Revert the h2 merge on `main`; the week returns to dinners only. h1's slot filter (Task 3) stays, so with `slots` reset to `{dinner}` picked breakfasts and lunches stop counting on the list. Reset it with the owner's go-ahead only: `update public.households set slots = '{dinner}' where slots <> '{dinner}'`. Their rows stay in `week_meals`, unseen and uncounted, and come back if h2 returns.

---

## Not doing

- Picking which day gets which lunchbox food, and weekly counts per child (owner answer 2A). The rotation starts over each week.
- Per-child numbers of mains, sides and snacks (owner answer 3A).
- A day off for one child only (owner answer 4A). Each child's usual school days are set in their lunchbox.
- A lunchbox for an adult.
- Leftovers into a lunch, or Cook double for breakfast or lunch. "Dinner leftovers" as a main buys nothing and is not linked to a dinner.
- A confirm sheet before picking an allergen food, as dinners have (`AllergyWarning`). Ruled out by review on condition that the line shows on the h1 week card and the standing "Check every label." line is added (both are in this plan). Kept on the backlog.
- A free-text unit for "Your own" food (each, oz or cup only).
- Changing the package maths itself (`lib/domain/packages.ts`). Built-in amounts and item weights are fitted to it instead.
- Turning a staple off for the household. It is pointed out, never changed.
- Any prompt to set this up outside Household.
- AI anything, and any new paid call.
- Prep reminders, verdicts, busy nights, Plan my week or use-it-up's "next night" for breakfast or lunch.
- Dislikes changing breakfast amounts (only the diet rule applies, as the design says).
- Editing a built-in pick's foods or amounts in the app (only "Your own" sets an amount).
- Restyling the dinner pinboard, or a new row-style dinner view.
- A 0026 migration. h2 needs none.
