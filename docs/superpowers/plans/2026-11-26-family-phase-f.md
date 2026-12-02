# Family Features Phase (f) Implementation Plan — Cook mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a dinner's sheet, **Start cooking** opens a full-screen cook view: a Get ready screen, then one step per screen in large type with only that step's ingredients in the family's amounts and Mom's swap called out, the screen held on, timers found in the step text that keep running across steps and ring while the screen is open, all of it working with no signal once opened, and a no-steps screen (link, amounts, timers, "Add the steps yourself") when a recipe has none.

**Architecture:**
- **No migration.** Steps, minutes and method are already on `meals` (0009). "Add the steps yourself" and "Change the steps" write `meals.steps` on the household's own row under the existing member policies, compare-and-set.
- **One rule for amounts.** The cook list is the live `scaleMeal` output (the shopping list's amounts before package rounding), called at the recipe's own size when that is within 10% of the family's. It is annotated (who each line is for, which lines are swaps) by a walk over the same live helpers (`eatersOf`, `liveChanges`, `meatSkippers`, `hasChange`). A pinning test keeps the two in step.
- **Plain logic in `lib/cook/`**, table-tested: the cook list and step matching (`lines.ts`), times in text and timer arithmetic (`timers.ts`), what the phone keeps (`store.ts`), loading (`load.ts`), pasted steps (`paste.ts`), the wake-lock check (`screen-on.ts`) and the beep (`ring.ts`). Components only render what these return.
- **Offline once opened.** The live service worker keeps a second page, `/cook`, saved only from the precache message (the plain `/cook` render, the same for every meal). Navigations to `/cook?…` race the network against that copy exactly as `/list` does. The opened recipe, the place and the timers live in `localStorage` under `cook…` keys, removed at sign-out and after 7 days.
- **No AI, no paid call, no new dependency.** The only server call besides Supabase is the existing `/api/meals/facts` backfill, which never fetches spoonacular.com.

**Tech Stack:** Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Supabase (user session, RLS), Vitest, Playwright. Browser APIs: Screen Wake Lock, Web Audio, Vibration, Cache Storage (existing worker), `navigator.audioSession` where present.

**Spec:**
- `docs/superpowers/specs/2026-11-26-family-phase-f-design.md` and `docs/superpowers/specs/2026-11-26-family-phase-f-questions.md` (copies of the designers' files). Every recommended answer applies: Q1 = A (timers ring only while Cook mode is on screen; no push), Q2 = A ("Add the steps yourself" is built), Q3 = A (the way in is the dinner's sheet only).
- The artboards, by absolute path: `/home/claude/basket-redesign/family/f/f-mockups.png` and `/home/claude/basket-redesign/family/f/canvas/project/01-Sheet-Start-Cooking.dc.html` … `12-Cook-Leave.dc.html`. Their **layout and copy bind**; their **colours, radii and pixel sizes do not** (see "Artboard → live design system"). Recipe text, names and amounts in them are samples.
- `docs/superpowers/specs/2026-11-26-family-decisions.md` (owner, 2026-11-26): all phase (f) screens approved as drawn; recommended answers apply; Spoonacular's own data is never stored.
- `docs/superpowers/specs/2026-11-26-family-phases.md`: (f) has no migration; matching ingredients to steps is word matching, no AI.
- The plan review `.superpowers/sdd/plan-review-f.md` (P1–P25) and the controller's rulings on it: P8 accepted (the cut-steps warning and a "Change the steps" link, compare-and-set); P12 accepted (each screen task runs its own e2e; Task 5's review is full); P13 (release, then the owner's phone check on Android Chrome, then the pause); P6 accepted (`leading-8`, 18 px rows, `min-h-16` buttons).

The design and the decisions bind. Where this plan and the design disagree, the design wins, except where the design conflicts with the live code or the controller ruled; those cases are under "Changes from the designers' plan". An executor who finds a disagreement not ruled there stops and tells the controller.

**Base and branch:**
- Work in `/home/claude/basket-ff` on branch `family-f`, cut from live `main` at `4a089b9`. Phases (a), (b), (c) and (e) are live on it. Phase (d) is on another branch and is **not** in this base: reference nothing from it.
- `node_modules` is a symlink: never reinstall.
- Merges from `main` are controller-only, never a rebase.
- `.superpowers/` is git-ignored. Never commit it.

**Migration:** none. If a task seems to need one, stop and tell the controller (the next free number would be 0024).

**Spoonacular:** this phase stores and fetches nothing from Spoonacular. A meal saved from a Spoonacular search has `steps` null by the live save rule (`optionFacts` in `lib/ai/recipes.ts`), so it opens as the no-steps screen with its source link, amounts and timers. The one fill-in Cook mode may start is the live `fillFacts` → `/api/meals/facts`, which reads only the recipe's own page and never spoonacular.com (`readableLink` in `app/api/meals/facts/route.ts`). "Open the recipe on …" is the person's own navigation, like the live "Open the full recipe".

**Env:** none new.

## Global Constraints

- Read `AGENTS.md` first: this Next.js differs from older versions. Read `node_modules/next/dist/docs/` before writing the page or anything that reads the URL.
- No Supabase service-role key. Every database call uses the signed-in user's session and row-level security.
  - **Never open `.env*` files.** Never run `supabase db reset`, `supabase stop` or `migration repair`.
  - If any step is refused by a permission check, stop and report to the controller. Do not work around it.
- **No paid call anywhere in this phase** (no AI, Spoonacular, Brave or Kroger). Opening Cook mode, cooking, setting timers and adding steps make no request to `/api/recipes/search`, `/api/meals/draft`, `/api/estimates`, `/api/kroger/*` or any `spoonacular.com` host.
- **Steps come only from `meals.steps`.** Never logged, never put anywhere shared. The phone's own copy (`localStorage`, `cook:<mealId>`) is the signed-in household's device, removed at sign-out and after 7 days. The kept `/cook` page holds no household data: the page passes `CookScreen` only `{ id, time_zone }`.
- **Never claim offline when it isn't.** "No signal. This recipe is saved on this phone." shows only for a recipe read from the phone; `data-offline-ready="on"` only when both the `/cook` page and this recipe are kept.
- **Purity.** `lib/domain/*` is unchanged. `lib/cook/lines.ts`, `timers.ts`, `paste.ts` and `screen-on.ts` are pure: they may import `lib/domain`, `lib/week`, `lib/text`, never `lib/db`, React or Next. `store.ts` uses `lib/drafts.ts`; `load.ts` uses `lib/db/queries`; `ring.ts` touches browser audio.
- **Allergy wording.** Cook mode adds no allergy copy of its own. It shows the dinner's allergy flags for the people at the table with the live `AllergyBox` (`mealFlags(meal, people)`), word for word as on the meal sheet, on Get ready, on the no-steps screen and in the Ingredients sheet. `lib/cook/*` and `components/cook/*` join the strict list in `tests/unit/allergy-wording.test.ts`: no "safe" (not even in a comment or in `--bk-safe-…`), "nut-free", "allergen-free", "no allergens" or "free of" in those files. Insets there come from `lib/ui.ts` (`screenTop`, `barBottom`, `screenEndOutside`).
- **Design system (live):**
  - Use only `components/ui` (`Button`, `IconButton`, `TextField`, `TextAreaField`, `ErrorBanner`, `Loading`, `SkeletonLines`, `Icon`, `Qty`), `Sheet`, `AllergyBox`, the `--bk-*` tokens through their utilities, and `lib/ui.ts` (`mainAction`, `ghostButton`, `dangerGhost`, `quietLink`, `barBottom`, `screenEndOutside`, and the new `screenTop`, `cookAction`, `cookBack`).
  - `tests/unit/design-guard.test.ts` stays green: no hex, no `rem`, no `env()`, no arbitrary text sizes, no `rounded-full` (pills are `rounded-md`), spacing on the scale, `min-h-*` (never a fixed `h-`/`size-` 9–13 on a control), curly quotes in JSX text.
  - Both looks (Butter and Cast Iron) from tokens only, no `dark:` overrides.
  - **Accent only on the one filled main action per screen:** "Start cooking" on the meal sheet (it has none today), "Start with step 1", "Next step" / "Done cooking", the no-steps screen's "Done cooking", and each sheet's own primary ("Start {n} min timer", "Save steps", "Keep cooking"). Everything else is ink: timer buttons and "Back" are ghost, links are `quietLink`.
  - Reduced motion: only the existing `bk-press`, `bk-fade-in`, `bk-skeleton`. No new keyframes. A finished timer is shown in words, never by colour or sound alone.
  - Lucide icons only: `X`, `ChevronLeft`, `ChevronRight`, `Timer`, `ExternalLink`.
- **Large type and targets** (controller ruling P6). Step text `text-title leading-8` (24/32 px). Ingredient rows `text-heading` (18 px), amount `font-semibold`, name `font-normal`. Back and Next `min-h-16` (64 px) through `cookBack` / `cookAction` in `lib/ui.ts`; Next takes the wider share of the bar. Every other control at least 44 × 44 px. Inputs and the steps box 16 px (`TextField`/`TextAreaField`). Nothing scrolls sideways at 360 px. The top bar and the done banner stick to the top; the timer pills scroll with the page; the Back/Next bar sticks to the bottom.
- **Copy is fixed where quoted**, curly apostrophes as written. Phase-wide sentences live in `COOK_COPY` (`lib/cook/lines.ts`) or beside the function that builds them.
- **Old shapes keep working.** A stored snapshot, place or timer list that fails to parse (an older build, a bad write) is dropped, never thrown on.
- Existing tests keep passing. An existing assertion may change only where a task says so; list each changed assertion in the commit body.
- Every task ends with `npm run lint && npm run typecheck && npm test && npm run build` green ("the four checks") and **one** commit ending with the two trailer lines below.
- **e2e runs only as `flock /tmp/basket-e2e.lock scripts/e2e-local.sh <spec>`.** Never `npx playwright test` or `npm run test:e2e` by hand. If the local stack cannot start, leave the run to CI (the controller pushes) and say so in the commit body. **Shard-safe:** every test makes its own household with `createHousehold`; no test depends on another, on order, or on shared rows. Never pick a Fred Meyer store; never send a cart.
- Steps marked **controller** are not the implementer's.
- **Review tier** is on every task: `full` = its own review; `batched` = reviewed with the task named beside it.

**Commit trailers.** Every commit ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ
```

### Artboard → live design system

| Artboard | Where | Live |
|---|---|---|
| `#17201B`, `#4A544F`, `#5B6560` | text, secondary text | `text-ink`, `text-ink-soft` |
| `#FFF`, `#F7F8F5` | screen, rows | `bg-ground` (screen), `bg-surface` (boxes, pills) |
| `#1F7A4D` filled | the bar's main button | `cookAction` (accent) |
| `#1F7A4D` text / outline, `#134D31` | "Ingredients", "Start 8 min timer", links | `ghostButton` / `quietLink` (ink, never accent) |
| `#E6F2EB` + `#134D31` | Mom's swap box, running-timer row, timer pills | `bg-sunk text-ink` |
| `#EDF0EC`, `#EEF0ED` | a person's change box | `bg-surface border border-line text-ink` |
| dark banner | "Simmer is done" | `bg-ink text-ground`; its two buttons bordered `border-ground text-ground` |
| `#E3E7E2`, `#F0F2EF`, `#DDE3DD`, `#D5DBD5` | hairlines, input borders | `divide-line` / `border-line`, `border-line-strong` (`TextField`) |
| `#C9D1C9` | opening bars | `SkeletonLines` |
| `#A6261B` | "That didn’t save. Try again." | `ErrorBanner` (`text-error`) |
| radius 24–30 px pills and buttons | | `rounded-md` |
| 26/35 px step text; 17 px rows; 56–60 px buttons | | `text-title leading-8`; `text-heading`; `min-h-16` |

## Review Focus

1. **A timer ends on a phone that was locked, switched away or reloaded.** Time left always comes from the saved end time; a timer that ended while away shows as done at once; it beeps once the screen is visible and sound is allowed, which after a reload means the next tap (sound is unlocked on `click`, never `pointerdown`); a reload never beeps it twice; a timer from another recipe still rings. → Task 2 (`toRing`, `parseTimers`), Task 5 (`cook-ring` owed-ring cases, e2e reload and back-then-reopen).
2. **The cook list and the shopping list disagree.** Mom's beans, a child's leave-out, a person's own swap, a doubled night, a recipe for 8: every amount on screen is `scaleMeal`'s for the same servings, with only kitchen rounding on top, and none on a line shown as the recipe wrote it. → Task 1 pinning loop (no fallback taken), Task 4 e2e doubled night.
3. **A step that names the meat badly, or not at all.** "Add the chicken" with chicken thighs and broth; "brown the meat", "add the fish"; italian sausage, flank steak; a recipe whose steps never name the meat. Mom's swap must still be shown somewhere in the steps. → the `stepLines` and `notesFor` tables in Task 1.
4. **Half-working Wi-Fi at the stove.** A reload mid-step opens from the kept page after 4 s, and a recipe already on the phone with a place saved today shows at once instead of waiting on the network or the fill-in. → Task 3 (`cookNavigation` cases), Task 4 (`loadCook` cases), Task 7 offline mid-cook.
5. **Pasted steps that are cut, wrong, or overwritten.** One long paragraph, more than 60 steps, the ingredient list pasted on top, the other phone saving first. The sheet warns before Save; "Change the steps" fixes a bad paste; a write that lost the race shows the other phone's steps and says so. → Task 6 (`paste` and `meal-steps` tests, e2e).

---

## File Structure

```
lib/cook/lines.ts                 NEW  COOK_COPY, CookLine, StepNote, cookFactor, cookLinesWith, cookLines, kitchenQty, stepLines, usedInSeveralSteps, notesFor, scaleLine
lib/cook/timers.ts                NEW  FoundTime, findTimes, timerName, durationWords, Timer, MAX_TIMERS, startTimer, stopTimer, addTime, secondsLeft, isDone, toRing, markRung, clock, moreLabel, parseTimers
lib/cook/store.ts                 NEW  CookSnapshot, COOK_KEY_PATTERN, saveCook, loadCook, savePlace, loadPlace, clearPlace, saveTimers, loadTimers
public/sw-nav.js                  (mod) savedPage, cookNavigation
public/sw.js                      (mod) precache accepts /list and /cook only; /cook navigation through cookNavigation
components/useOfflineShell.ts     (mod) optional page parameter
lib/signout.ts                    (mod) OWN_KEYS gains COOK_KEY_PATTERN
lib/cook/load.ts                  NEW  CookState, readCookParams, fetchCookSnapshot, loadCook
lib/ui.ts                         (mod) screenTop, cookAction, cookBack
app/(app)/cook/page.tsx           NEW  the same output for every meal
components/cook/CookScreen.tsx, useCookData.ts, CookTopBar.tsx, GetReady.tsx, CookStep.tsx,
                IngredientList.tsx, NoteBoxes.tsx, IngredientsSheet.tsx, StartCooking.tsx, goWeek.ts   NEW (Task 4)
components/MealSheet.tsx          (mod) one line: <StartCooking …/> before "Open the full recipe"
components/BottomNav.tsx          (mod) hidden on /cook
lib/cook/screen-on.ts, lib/cook/ring.ts                                                         NEW (Task 5)
components/cook/useTimers.ts, useScreenOn.ts, TimerButton.tsx, TimerStrip.tsx, TimerDone.tsx,
                SetTimerSheet.tsx, LeaveSheet.tsx                                               NEW (Task 5)
lib/cook/paste.ts                 NEW  splitPastedSteps, pasteCheck (Task 6)
lib/db/queries/meals.ts           (mod) setMealSteps, appended
components/cook/NoSteps.tsx, AddStepsSheet.tsx                                                  NEW (Task 6)
tests/unit/allergy-wording.test.ts (mod) lib/cook (Task 1) and components/cook (Task 4) are strict
e2e/cook.spec.ts                  NEW (Task 4), grown in Tasks 5, 6, 7
e2e/helpers/db.ts                 (mod, Task 4) seedFavorites takes steps and sourceUrl; planMeal
docs/…, package.json              (mod) Task 8
```

**Live names this plan relies on (checked against `4a089b9`):**
- Scaling and notes: `scaleMeal(meal, people, servingsOverride?) → ScaledLine { canonical, qty: Quantity, role, sources }`, `eatersOf`, `liveChanges`, `meatSkippers`, `hasChange`, `swapCovers(meal, person, people)` (`lib/domain/scaling.ts`); `householdServings` (`lib/domain/portions.ts`); `changeNotes`, `joinNames` (`lib/week/note.ts`); `personLabel`, `mealFlags` (`lib/domain/flags.ts`); `matchFood` (`lib/domain/families.ts`); `normFood` (`lib/domain/list.ts`); `words`, `rawWords` (`lib/domain/words.ts`); `isVague`, `quantityOrCount` (`lib/domain/units.ts`); `quantityParts`, `servingsText` (`lib/text/typography.ts`); `formatMinutes`, `isDay` (`lib/week/format.ts`); `todayIn` (`lib/domain/weeks.ts`); `cleanSteps`, `MAX_STEPS`, `MAX_STEP_CHARS`, `MAX_STEPS_CHARS` (`lib/domain/method.ts`).
- Meals: `getMeals(sb, ids)` (select `*`, includes `steps`), `toMeal(row)`, `toFacts(row)` (`lib/db/queries/meals.ts`); `listPeople(sb, householdId)` (`lib/db/queries/household.ts`); `week_meals` has `id`, `meal_id`, `servings_override`; `setWeekMeal(sb, weekId, day, slot, mealId, servingsOverride?)`, `getOrCreateWeek` (`lib/db/queries/weeks.ts`). `meals` has no `updated_at`. Every Supabase read in the browser has a 12-second timeout (`lib/db/client.ts`).
- Facts fill-in: `mealsNeedingFacts(rows)`, `fillFacts(ids)` (never rejects, no timeout; the server caps a read at 20 s) (`lib/list/facts-client.ts`).
- Source name: `siteName(url)` (`lib/recipes/sites.ts`): "Budget Bytes", else the host, else null.
- UI: `MealSheet` (`components/MealSheet.tsx`) renders "Open the full recipe" at line 284 as a plain `<a>` when `meal.source_url`; it has no filled main action; it receives `meal: MealRow`, `weekMeal: WeekMeal`, `day`. `BottomNav` returns null for `/week/add`, `/week/plan`, `/week/use-up` (line 18). `Qty({ q })` renders `quantityParts`. `Sheet({ label, title, onClose, children })`. `useOffline()` (`components/verdicts/useDinnerToAsk.ts`). `AllergyBox({ flags, people, className })`.
- Offline: `public/sw.js` keeps `/list` in cache `basket-offline-v1`; its `/list` branch is `raceSaved(network, saved, SLOW_MS = 4000, sleep, early)` with `early` = `savedForUser(hit, signedInUsers(cookieStore))`; any other page with no network gets `offlineStart` (redirect to `/list` when kept); the `precache` message trusts any `data.page` starting with "/". `public/sw-nav.js` exports its helpers for tests (`tests/unit/sw-nav.test.ts`, `createRequire`). `useOfflineShell(enabled)` posts `{ type: "precache", page: "/list", assets }` and returns true on `precached`; `ListScreen` exposes it as `data-offline-ready="on"`. `clearDeviceData` removes `OWN_KEYS` from `localStorage` and deletes `basket-offline-v1`. `saveDraft`/`loadDraft`/`clearDraft` (`lib/drafts.ts`) keep values 7 days.
- Pages: `app/(app)/week/use-up/page.tsx` is the model (`getMyHouseholdOnce`, redirect to `/onboarding`, render one client screen).
- Tests: `tests/helpers/sb-stub.ts` `stub(answer) → { sb, ops }` (filters recorded as `[name, ...args]`); fixtures `tacos` (`lib/fixtures/tacos.ts`: 1 lb boneless chicken thighs, base 4, swap 0.25 can black beans per serving), `soup` (`lib/fixtures/soup.ts`: cremini mushrooms, white beans, yellow onion), `familyOfFive` (`lib/fixtures/household.ts`; Mom vegetarian; two "Daughter"s, 6 and 4; 3.8 servings).
- e2e helpers: `createHousehold(page, label, people)`, `FAMILY`, `PersonInput` with `allergies` (`e2e/helpers/household.ts`); `clientFor`, `seedFavorites` (`e2e/helpers/db.ts`); `addFromSearch` (`e2e/helpers/flows-a.ts`); `pinToday`, `noonLosAngeles` (`e2e/helpers/clock.ts`); `setLook` (`e2e/helpers/look.ts`); `routeFoodImages` (`e2e/helpers/fixtures.ts`); `audit(page)` (`e2e/helpers/audit.ts`). The fake search's "Chicken tacos" (`lib/recipes/search/fake.ts`) keeps two steps with no times. "Sign out" is a button on Household (`e2e/list.spec.ts:356`).

**Order.** Tasks 1 and 2 are independent. Task 3 needs 2. Task 4 needs 1 and 3. Task 5 needs 2–4. Task 6 needs 1, 2, 4 and 5. Then 7, then 8. **Run them one after another** in this one checkout (each build uses the same `.next`).

---

### Task 1: The cook list (pure) — review tier: **full** (it re-derives who eats what)

**Files:**
- Create: `lib/cook/lines.ts`
- Modify: `tests/unit/allergy-wording.test.ts` (add `...sourceFiles('lib/cook')` to `strict`)
- Test: `tests/unit/cook-lines.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const COOK_COPY: {
    readonly readyAsWritten: (base: number) => string; // "What you need · makes 4 servings, right for your family" (servingsText)
    readonly readyScaled: string;                      // "What you need · for your family"
    readonly stepLines: string;                        // "For this step"
    readonly stepLinesScaled: string;                  // "For this step · for your family"
    readonly inAll: string;                            // "in all"
    readonly noSwap: string;                           // "no swap yet"
  };
  export interface CookLine {
    canonical: string;          // scaleMeal's canonical (normFood)
    qty: Quantity;              // scaleMeal's quantity, unrounded
    role: Role;
    kind: 'recipe' | 'person_swap' | 'veg_swap';
    /** Who it is for when that is not everyone: "4 of you", "Daughter (4)", "Mom". Rendered as "for …". */
    forWhom: string | null;
    /** person_swap: the food it replaces (the change's `food`); otherwise null. */
    replaces: string | null;
    /** The recipe's own amount, for everyone, at a factor of 1: shown with no kitchen rounding. */
    asWritten: boolean;
    note?: string;              // the recipe line's note ("diced", "15 oz each")
  }
  export type StepNote =
    | { tone: 'swap'; who: string; line: CookLine; instead: string }   // "Mom: ¼ can black beans instead of the chicken."
    | { tone: 'change'; who: string; text: string };                  // "Daughter (4): no mushrooms"
  export function cookFactor(target: number, base: number): number;    // target ÷ base; exactly 1 when within 0.9–1.1 inclusive, or base ≤ 0
  export function cookLinesWith(meal: Meal, people: Person[], servingsOverride: number | null): { lines: CookLine[]; fellBack: boolean };
  export function cookLines(meal: Meal, people: Person[], servingsOverride: number | null): CookLine[];   // cookLinesWith(…).lines
  export function kitchenQty(q: Quantity): Quantity;
  export function stepLines(step: string, lines: CookLine[]): CookLine[];
  export function usedInSeveralSteps(steps: string[], lines: CookLine[]): Set<string>;
  /** at null = Get ready (every note); else the step at `index` of `steps`. */
  export function notesFor(at: { steps: string[]; index: number } | null, meal: Meal, people: Person[], lines: CookLine[]): StepNote[];
  export function scaleLine(meal: Meal, people: Person[], servingsOverride: number | null): string | null;
  ```
- Rules:
  - **`cookLinesWith`.** `target = servingsOverride ?? householdServings(people)`; `f = cookFactor(target, meal.baseServings)`; amounts are `scaleMeal(meal, people, meal.baseServings × f)`, line for line. The labels come from one walk in `scaleMeal`'s order:
    1. each ingredient, skipped when it is meat or fish and `meal.everyoneVegetarian`, or when `eatersOf(meal, ing, people)` is empty; `forWhom` is null when every person eats it, the eater's `personLabel` when one does, else `` `${n} of you` ``; `kind 'recipe'`; `note` from the ingredient; `asWritten` = `f === 1 && forWhom === null`;
    2. each `liveChanges(meal, people)` change with `action 'swap'` and a `swap`, whose person exists: `kind 'person_swap'`, `forWhom` = `personLabel(person, people)`, `replaces` = `c.food`;
    3. the vegetarian swap, when `meal.vegSwap`, not `everyoneVegetarian`, the meal has a meat or fish line, and `recipients = meatSkippers(meal, people).filter((p) => !hasChange(meal, p, vegSwap.canonical))` is not empty: `kind 'veg_swap'`, `forWhom` = `joinNames(recipients)`.

    If the walk's length or any `normFood` canonical differs from `scaleMeal`'s, return `scaleMeal`'s lines as `kind 'recipe'`, `forWhom`/`replaces` null, `asWritten` false, and `fellBack: true` (right amounts, no labels). Never throw.
  - **`kitchenQty`** rounds for the kitchen; `Qty` then prints it with real fractions. A vague count (`isVague`) and a non-finite or ≤ 0 amount come back unchanged.
    - mass: ≥ 1 lb (453.59 g) → nearest ¼ lb; else ounces: under 4 oz → nearest ½ oz (at least ½); else nearest whole oz.
    - volume: ≥ ¼ cup (59.15 ml) → cups, nearest of whole + {0, ¼, ⅓, ½, ⅔, ¾}; ≥ 1 tbsp (14.79 ml) → nearest ½ tbsp; else teaspoons, nearest ¼ tsp, at least ⅛ tsp.
    - count: under 1 → nearest ¼, at least ¼; from 1 → nearest ½.
  - **`stepLines`** (word matching, no AI). Step words = `words(step)`. Descriptor words, set aside from a line's name: yellow, red, white, green, black, brown, fresh, dried, ground, boneless, skinless, large, small, medium, baby, whole, extra, virgin, low, sodium, unsalted, salted, canned, frozen, chopped, sliced, diced, minced, shredded, crusty, ripe, raw, cooked, italian, flank. A line's **head** is the last word of `words(canonical)` left after that (its last word when all are descriptors).
    1. A `recipe` line matches when its head is in the step.
    2. Otherwise, for each other non-descriptor word of the line that is in the step: if no other `recipe` line has that word, it matches; if several do, only those with role `meat` or `fish` match.
    3. The step words "meat", "protein" and "poultry" match every `meat` line; "fish" and "seafood" match every `fish` line.
    4. A `person_swap` line is included when the head of its `replaces` is in the step.
    5. The `veg_swap` line is included when a matched `recipe` line is `meat` or `fish`.

    Result in list order.
  - **`usedInSeveralSteps`**: canonicals of `recipe` lines that `stepLines` matches in two or more steps.
  - **`notesFor`.** `matched` = the `recipe` lines of `stepLines(steps[index], lines)` (all `recipe` lines when `at` is null); `meat` = the first matched line with role `meat` or `fish`. The swap line is the `veg_swap` line, or, when labels fell back, the line whose canonical is `normFood(meal.vegSwap.canonical)`; its `who` is `joinNames` of the recipients worked out as in the walk (never read from `forWhom`).
    - When `meat` and a swap line exist: `{ tone: 'swap', who, line, instead }`. `instead` is the step's own word that made `meat` match, as written in the step (`rawWords` at the same position: "chicken", "meat", "sausage", "steak"); on Get ready it is `meat.canonical` without its descriptor words ("chicken thighs").
    - When no step of `steps` matches a meat or fish line but the meal has one and a swap line exists, the swap note goes on step 1 (`index` 0), with `instead` from Get ready's rule.
    - When `meat` exists (or on step 1 under the rule above): for each `meatSkippers` person with `!swapCovers(meal, p, people)`: `{ tone: 'change', who: personLabel(p, people), text: COOK_COPY.noSwap }`.
    - Then `changeNotes({ ...meal, personChanges: kept }, people)` where `kept` = `liveChanges` whose `food` `matchFood`es a matched line (all when `at` is null), each split at its first ": " into `who` and `text`.
  - **`scaleLine`**: null when the factor is 1; else `` `The recipe makes ${base} servings. This list is ${f < 1 ? 'cut' : 'raised'} to your ${target}, so go by it and not by numbers in the step.` `` (numbers to one decimal, ".0" dropped).

- [ ] **Step 1: Write the failing tests** (`cook-lines.test.ts`; `show = (q) => { const p = quantityParts(kitchenQty(q)); return p.lead + (p.built ?? '') + p.rest; }`; `at = (steps, index) => ({ steps, index })`):

```ts
it.each([[3.8, 4, 1], [4.4, 4, 1], [3.6, 4, 1], [3.5, 4, 0.875], [3.8, 8, 0.475], [7.6, 4, 1.9], [3.8, 0, 1]])(
  'cookFactor(%s, %s) = %s', (t, b, want) => expect(cookFactor(t, b)).toBeCloseTo(want, 5));

it.each([
  [0.737, 'lb', '12 oz'], [3.3, 'oz', '3½ oz'], [1.6, 'lb', '1½ lb'], [1.9, 'cup', '2 cups'], [0.3, 'cup', '⅓ cup'],
  [3.8, 'cup', '3¾ cups'], [2.66, 'tbsp', '2½ tbsp'], [1.4, 'tsp', '1½ tsp'], [0.1, 'tsp', '1/8 tsp'],
  [0.263, 'can', '¼ can'], [1.9, 'each', '2'], [2.2, 'clove', '2 cloves'], [0.7, 'each', '¾'],
])('kitchenQty(%s %s) shows %s', (a, u, want) => expect(show(quantityOrCount(a, u))).toBe(want));
it('leaves "to taste" alone', () => expect(kitchenQty(quantityOrCount(1, 'to taste'))).toEqual(quantityOrCount(1, 'to taste')));

it('leaves a recipe that is about our size as written, and cuts the meat to who eats it', () => {
  const lines = cookLines(tacos, familyOfFive, null);                 // base 4, family 3.8 → factor 1
  expect(lines.map((l) => l.kind)).toEqual(['recipe', 'recipe', 'recipe', 'veg_swap']);
  expect(lines[0].qty.amount).toBeCloseTo(453.59237 * (2.8 / 3.8), 3);
  expect(lines[0]).toMatchObject({ forWhom: '4 of you', asWritten: false });
  expect(lines[1]).toMatchObject({ asWritten: true });
  expect(lines[1].qty.amount).toBe(12);
  expect(lines[3]).toMatchObject({ canonical: 'black beans', forWhom: 'Mom', asWritten: false });
  expect(lines[3].qty.amount).toBeCloseTo(0.25 * 4 * (1 / 3.8), 5);
});
it('never drifts from the shopping list, and never falls back on a fixture', () => {
  // Loop over: tacos; soup; soup with Daughter (4) leaving out mushrooms; soup with Son swapping mushrooms for zucchini
  // (role produce); tacos at override 7.6; tacos with baseServings 8; tacos where Mom swaps the black beans for tofu.
  // For each, with s = meal.baseServings * cookFactor(override ?? 3.8, meal.baseServings):
  //   const r = cookLinesWith(m, familyOfFive, o);
  //   expect(r.fellBack).toBe(false);
  //   expect(r.lines.map((l) => [l.canonical, l.qty])).toEqual(scaleMeal(m, familyOfFive, s).map((l) => [l.canonical, l.qty]));
  // and the kinds and labels the walk should give: the leave-out case has mushrooms forWhom '4 of you'; the Son case ends
  // with a person_swap, forWhom 'Son', replaces 'mushrooms'; the tofu case has a person_swap for Mom and no veg_swap.
});
it('drops a change for someone who has left the household', () => { /* a change with personId 'gone' → same lines as with none */ });

const L = (canonical: string, role: Role = 'pantry', kind: CookLine['kind'] = 'recipe'): CookLine =>
  ({ canonical, qty: quantityOrCount(1, 'each'), role, kind, forWhom: null, replaces: null, asWritten: true });
it.each([
  ['Add the chicken and brown it.', [L('boneless chicken thighs', 'meat'), L('chicken broth')], ['boneless chicken thighs']],
  ['Pour in the broth.', [L('boneless chicken thighs', 'meat'), L('chicken broth')], ['chicken broth']],
  ['Stir in the beans.', [L('white beans'), L('black beans')], ['white beans', 'black beans']],
  ['Heat the oil in a pot.', [L('olive oil'), L('yellow onion')], ['olive oil']],
  ['Add the onions and carrots.', [L('yellow onion'), L('carrots')], ['yellow onion', 'carrots']],
  ['Season with pepper.', [L('red bell pepper'), L('black pepper')], ['red bell pepper', 'black pepper']],
  ['Season to taste and serve.', [L('salt'), L('olive oil')], []],
  ['Fold in the baby spinach leaves.', [L('baby spinach')], ['baby spinach']],
  ['Brown the meat.', [L('ground beef', 'meat'), L('yellow onion')], ['ground beef']],
  ['Add the fish.', [L('cod', 'fish'), L('lemon')], ['cod']],
  ['Sear the sausage.', [L('italian sausage', 'meat')], ['italian sausage']],
  ['Grill the steak.', [L('flank steak', 'meat')], ['flank steak']],
  ['Brown the chicken.', [L('chicken thighs', 'meat'), L('black beans', 'veg_protein', 'veg_swap')], ['chicken thighs', 'black beans']],
])('stepLines: %s', (step, lines, want) => expect(stepLines(step, lines).map((l) => l.canonical)).toEqual(want));

it('says when a food is used in several steps', () =>
  expect([...usedInSeveralSteps(['Add half the broth.', 'Add the rest of the broth.', 'Add the thyme.'], [L('vegetable broth'), L('dried thyme')])]).toEqual(['vegetable broth']));

it('calls out Mom’s swap on the step that names the meat, in the step’s own word', () => {
  const lines = cookLines(tacos, familyOfFive, null);
  const steps = ['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.'];
  const [note] = notesFor(at(steps, 0), tacos, familyOfFive, lines);
  expect(note).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken' });
  expect(show((note as { line: CookLine }).line.qty)).toBe('¼ can');
  expect(notesFor(at(steps, 1), tacos, familyOfFive, lines)).toEqual([]);
  expect(notesFor(null, tacos, familyOfFive, lines)[0]).toMatchObject({ tone: 'swap', instead: 'chicken thighs' });
  expect(notesFor(at(['Brown the meat.'], 0), tacos, familyOfFive, lines)[0]).toMatchObject({ instead: 'meat' });
});
it('puts the swap on step 1 when no step names the meat', () => {
  const lines = cookLines(tacos, familyOfFive, null);
  const steps = ['Warm the tortillas.', 'Fill and serve.'];
  expect(notesFor(at(steps, 0), tacos, familyOfFive, lines)[0]).toMatchObject({ tone: 'swap', who: 'Mom' });
  expect(notesFor(at(steps, 1), tacos, familyOfFive, lines)).toEqual([]);
});
it('still names Mom’s swap when the labels fell back', () => { /* lines = cookLines(...) with kind/forWhom stripped → the same swap note */ });
it('says when a meat skipper has no swap', () => {
  const m = { ...tacos, vegSwap: null };
  expect(notesFor(null, m, familyOfFive, cookLines(m, familyOfFive, null))).toEqual([{ tone: 'change', who: 'Mom', text: 'no swap yet' }]);
});
it('repeats a person’s change on the steps that name the food', () => {
  const m = { ...soup, personChanges: [{ personId: 'daughter-4', food: 'mushrooms', action: 'leave_out' as const }] };
  const lines = cookLines(m, familyOfFive, null);
  const steps = ['Add the mushrooms and garlic.', 'Stir in the beans.'];
  expect(notesFor(at(steps, 0), m, familyOfFive, lines)).toEqual([{ tone: 'change', who: 'Daughter (4)', text: 'no mushrooms' }]);
  expect(notesFor(at(steps, 1), m, familyOfFive, lines)).toEqual([]);
  expect(notesFor(null, m, familyOfFive, lines)).toHaveLength(1);
});
it('explains the scaling in one line, or not at all', () => {
  expect(scaleLine(soup, familyOfFive, null)).toBeNull();
  expect(scaleLine({ ...tacos, baseServings: 8 }, familyOfFive, null)).toBe('The recipe makes 8 servings. This list is cut to your 3.8, so go by it and not by numbers in the step.');
  expect(scaleLine(tacos, familyOfFive, 7.6)).toBe('The recipe makes 4 servings. This list is raised to your 7.6, so go by it and not by numbers in the step.');
});
```

  The "never drifts" case is a real loop with `expect` on every fixture; write it out.
- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-lines.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/cook/lines.ts`, and add `lib/cook` to the strict wording list.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/lines.ts tests/unit/cook-lines.test.ts tests/unit/allergy-wording.test.ts
git commit -m "feat: the cook list, in the shopping list's amounts, step by step" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 2: Times in the text, and timer arithmetic (pure) — review tier: **batched** (with Task 5)

**Files:**
- Create: `lib/cook/timers.ts`
- Test: `tests/unit/cook-timers.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface FoundTime { seconds: number; label: string; at: number }   // label "8 min", "1 hr 15 min", "30 sec"; at = character offset where the time starts
  export function findTimes(step: string): FoundTime[];           // in order, no repeats, at most 3
  export function timerName(step: string, at: number, stepIndex: number): string;
  export function durationWords(seconds: number): string;         // "20 minutes", "1 minute", "30 seconds", "1 hour 15 minutes"
  export interface Timer {
    id: string; mealId: string; mealName: string; name: string;
    stepIndex: number | null; seconds: number; endsAt: number; rang: boolean;
  }
  export const MAX_TIMERS = 6;
  export function startTimer(list: Timer[], t: Omit<Timer, 'endsAt' | 'rang'>, now: number): Timer[] | 'full';
  export function stopTimer(list: Timer[], id: string): Timer[];
  export function addTime(list: Timer[], id: string, now: number): Timer[];
  export function secondsLeft(t: Timer, now: number): number;     // Math.ceil, never below 0
  export function isDone(t: Timer, now: number): boolean;         // now >= endsAt
  export function toRing(list: Timer[], now: number): Timer[];    // done and not rang
  export function markRung(list: Timer[], ids: string[]): Timer[];
  export function clock(seconds: number): string;                 // "0:42", "12:40", "1:02:05"
  export function moreLabel(t: Timer): '1 more minute' | '5 more minutes';  // by t.seconds < 600
  export function parseTimers(raw: unknown, now: number): Timer[];
  ```
- Rules:
  - `findTimes`: a number is digits, a decimal, a fraction character (¼ ½ ¾ ⅓ ⅔), "1 1/2", "1½", or "a"/"an"/"one"/"half an" before minute or hour. Units: second(s)/sec(s), minute(s)/min(s), hour(s)/hr(s). "1 hour 15 minutes", "1 hour and 15 minutes" and "an hour and a half" are one time. A range ("2 to 3", "2-3", "2–3", "2 or 3") takes the lower number. Anything outside 5 seconds–12 hours is ignored. A number followed by "°", "degrees", "-quart", "-inch" or by no unit is not a time. Label: `formatMinutes` for whole minutes, "N sec" under a minute.
  - `timerName`: the nearest of these words before offset `at`, first letter upper case: simmer, boil, bake, roast, broil, grill, sauté, saute, fry, cook, brown, toast, steam, rest, chill, marinate, soak, rise, cool, reduce, heat, warm, melt, microwave, stir, knead. A form ending "ing", "ed" or "d" ("simmering", "baked", "cooked") counts and is named by the listed word. None → `` `Step ${stepIndex + 1}` ``.
  - `startTimer`: `'full'` when the list already holds `MAX_TIMERS`; the same `id` again replaces the old one. `endsAt = now + seconds × 1000`, `rang: false`.
  - `addTime`: +60 s when `t.seconds < 600`, else +300 s, counted from `max(now, endsAt)`; `seconds` grows by the same; `rang` back to false.
  - `parseTimers`: drops anything that is not a well-formed `Timer` (a missing `rang` reads as false), and any timer that ended more than an hour before `now`; `[]` for junk.
- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  ['Cook until soft, about 8 minutes.', [[480, '8 min']]],
  ['Simmer for 20 min.', [[1200, '20 min']]],
  ['Bake for 1 hour 15 minutes.', [[4500, '1 hr 15 min']]],
  ['Bake 1 hour and 15 minutes.', [[4500, '1 hr 15 min']]],
  ['Let it rise 1½ hours.', [[5400, '1 hr 30 min']]],
  ['Rest for 1 1/2 hours.', [[5400, '1 hr 30 min']]],
  ['Chill for an hour.', [[3600, '1 hr']]],
  ['Chill for an hour and a half.', [[5400, '1 hr 30 min']]],
  ['Stir for a minute.', [[60, '1 min']]],
  ['Toast until golden, 2 to 3 minutes.', [[120, '2 min']]],
  ['Broil 2–3 min per side.', [[120, '2 min']]],
  ['Blanch for 30 seconds.', [[30, '30 sec']]],
  ['Roast at 425°F for 12 minutes.', [[720, '12 min']]],
  ['Heat the oven to 350 degrees.', []],
  ['Use a 5-quart pot. Serves 4 to 6.', []],
  ['Soak the beans overnight.', []],
  ['Marinate for 24 hours.', []],
  ['Sear 3 minutes, flip, and cook 3 minutes more.', [[180, '3 min']]],
  ['Cook 5 minutes, add garlic, cook 1 minute, then simmer 20 minutes and rest 10 minutes.', [[300, '5 min'], [60, '1 min'], [1200, '20 min']]],
])('findTimes(%s)', (step, want) => expect(findTimes(step).map((t) => [t.seconds, t.label])).toEqual(want));

it('says where each time starts', () => expect(findTimes('Simmer for 20 min.')[0].at).toBe(11));
it('names a timer from the cooking word before it', () => {
  const s = 'Bring to a boil, then lower the heat and simmer for 20 minutes.';
  expect(timerName(s, findTimes(s)[0].at, 2)).toBe('Simmer');
  expect(timerName('Leave for 10 minutes.', findTimes('Leave for 10 minutes.')[0].at, 4)).toBe('Step 5');
  const b = 'Keep it simmering for 10 minutes.';
  expect(timerName(b, findTimes(b)[0].at, 0)).toBe('Simmer');
});
it.each([[1200, '20 minutes'], [60, '1 minute'], [30, '30 seconds'], [4500, '1 hour 15 minutes']])('durationWords(%s)', (s, w) => expect(durationWords(s)).toBe(w));
const T = (id: string, seconds: number, stepIndex: number | null = 0) => ({ id, mealId: 'm', mealName: 'Soup', name: 'Cook', stepIndex, seconds });
it('keeps at most six', () => {
  let list: Timer[] = [];
  for (let i = 0; i < 6; i++) list = startTimer(list, T(`t${i}`, 60, i), 1000) as Timer[];
  expect(startTimer(list, T('t6', 60, 6), 1000)).toBe('full');
});
it('counts from the saved end time, whatever happened in between', () => {
  const [t] = startTimer([], T('a', 1200, 2), 1_000_000) as Timer[];
  expect(secondsLeft(t, 1_440_000)).toBe(760);
  expect(clock(760)).toBe('12:40');
  expect(secondsLeft(t, 99_000_000)).toBe(0);
  expect(isDone(t, 2_200_000)).toBe(true);
  expect(clock(3725)).toBe('1:02:05');
  expect(clock(42)).toBe('0:42');
});
it('rings a finished timer once, even across a reload', () => {
  const [t] = startTimer([], T('a', 60), 0) as Timer[];
  expect(toRing([t], 30_000)).toEqual([]);
  expect(toRing([t], 61_000).map((x) => x.id)).toEqual(['a']);
  const rung = markRung([t], ['a']);
  expect(toRing(parseTimers(JSON.parse(JSON.stringify(rung)), 70_000), 70_000)).toEqual([]);
});
it('adds a minute to short timers and five to long ones, from now if it already rang', () => {
  const [short] = startTimer([], T('a', 120), 0) as Timer[];
  expect(moreLabel(short)).toBe('1 more minute');
  expect(addTime([short], 'a', 500_000)[0]).toMatchObject({ endsAt: 560_000, rang: false });
  const [long] = startTimer([], T('b', 1200), 0) as Timer[];
  expect(moreLabel(long)).toBe('5 more minutes');
  expect(addTime([long], 'b', 600_000)[0].endsAt).toBe(1_500_000);
});
it('throws away a broken or stale saved list', () => {
  const ok = { ...T('b', 60, null), endsAt: 5000 };
  expect(parseTimers('nope', 0)).toEqual([]);
  expect(parseTimers([{ id: 'a' }, ok], 6000)).toHaveLength(1);
  expect(parseTimers([{ ...ok, rang: true }], 5000 + 3_600_001)).toEqual([]);
});
```

- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-timers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/cook/timers.ts`.
- [ ] **Step 4: Run** the four checks. Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/timers.ts tests/unit/cook-timers.test.ts
git commit -m "feat: find cooking times in a step and keep timers by their end time" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 3: What the phone keeps: the recipe, the place, the timers and the `/cook` page — review tier: **full** (it changes the worker every screen depends on, and sign-out)

**Files:**
- Create: `lib/cook/store.ts`
- Modify: `public/sw-nav.js`, `public/sw.js`, `components/useOfflineShell.ts`, `lib/signout.ts`
- Test: `tests/unit/cook-store.test.ts` (`// @vitest-environment jsdom`), `tests/unit/sw-nav.test.ts` (cases added), `tests/unit/signout.test.ts` (one case added)

**Interfaces:**
- Consumes: `Timer`, `parseTimers` (Task 2); `saveDraft`, `loadDraft`, `clearDraft` (`lib/drafts.ts`).
- Produces:
  ```ts
  // lib/cook/store.ts — every key goes through saveDraft, so all of them expire after 7 days
  export interface CookSnapshot {
    v: 1; mealId: string; meal: Meal; steps: string[] | null; totalMinutes: number | null;
    sourceUrl: string | null; sourceName: string | null; people: Person[]; servingsOverride: number | null;
    /** A link, never read, no steps: phase (a)'s fill-in may still find them. */
    needsFacts: boolean;
  }
  export const COOK_KEY_PATTERN = /^cook[:-]/;
  export function saveCook(s: CookSnapshot): boolean;               // key cook:<mealId>; true only when it was written and reads back
  export function loadCook(mealId: string): CookSnapshot | null;    // null unless v === 1, mealId matches and meal/people have their shape
  export function savePlace(mealId: string, step: number, today: string): void;  // key cook-place:<mealId>, { day, step }
  export function loadPlace(mealId: string, today: string): number | null;      // null when saved on another day or malformed
  export function clearPlace(mealId: string): void;
  export function saveTimers(list: Timer[]): void;                  // key cook-timers: one list for the phone, every recipe
  export function loadTimers(now: number): Timer[];                 // through parseTimers
  ```
  ```js
  // public/sw-nav.js (attached to self and exported, like the others)
  function savedPage(pathname) { /* "/list" or "/cook" when pathname is exactly that, else null */ }
  /** The /cook navigation: raceSaved(network, saved, ms, sleep, early); when that rejects, fallback(). Never caches. */
  function cookNavigation(network, saved, ms, sleep, early, fallback) { … }
  ```
  ```ts
  // components/useOfflineShell.ts
  export function useOfflineShell(enabled: boolean, page: "/list" | "/cook" = "/list"): boolean;
  ```
- `public/sw.js` changes, and nothing else in that file:
  1. The `precache` message keeps a page only when `self.savedPage(data.page)` is not null (today any path starting with "/"); assets keep today's filter.
  2. A new branch **before** the generic `req.mode === "navigate"` one: when `url.pathname === "/cook"`, `event.respondWith(self.cookNavigation(fetch(req), () => caches.match("/cook"), SLOW_MS, sleep, early, fallback))`, where `early` is the list's (`savedForUser` for the people signed in now) and `fallback` is the generic branch's `offlineStart(…)` then `Response.error()`; `event.waitUntil(network.catch(() => {}))`. **It never puts the network's answer in the cache:** the only `/cook` copy is the one the precache message saves (the plain `/cook` render).
  3. The `/list` branch, `trimStatic`, the cache name `basket-offline-v1` and the `clear` message are unchanged, so `SW_CACHE` in `lib/signout.ts` stays right and sign-out removes the kept `/cook` too.
- `lib/signout.ts`: `OWN_KEYS` gains `COOK_KEY_PATTERN` (imported from `lib/cook/store.ts`).

- [ ] **Step 1: Write the failing tests**

```ts
// sw-nav.test.ts — add savedPage and cookNavigation to the createRequire list
it.each([['/list', '/list'], ['/cook', '/cook'], ['/cook/', null], ['/cooking', null], ['/week', null], ['', null]])(
  'savedPage(%s)', (p, want) => expect(savedPage(p)).toBe(want));
// cookNavigation, with a controllable sleep:
//  - network answers first → the network's answer; fallback not called.
//  - network still out when the timer fires and early finds the kept copy → the kept copy.
//  - network still out, early finds nothing (another person signed in) → keeps waiting, then the network's answer.
//  - network fails, a kept copy → the kept copy; network fails, none → fallback's answer.

// cook-store.test.ts (jsdom localStorage)
it('round-trips a snapshot and refuses another meal’s or another version’s', () => {
  expect(saveCook(snap)).toBe(true); expect(loadCook(snap.mealId)).toEqual(snap); expect(loadCook('other')).toBeNull();
  localStorage.setItem('cook:x', JSON.stringify({ savedAt: Date.now(), value: { v: 0, mealId: 'x' } }));
  expect(loadCook('x')).toBeNull();
});
it('says when the recipe could not be kept', () => { /* Storage.prototype.setItem throws → saveCook returns false */ });
it('forgets the place the next day', () => {
  savePlace('m', 3, '2026-12-01'); expect(loadPlace('m', '2026-12-01')).toBe(3); expect(loadPlace('m', '2026-12-02')).toBeNull();
  clearPlace('m'); expect(loadPlace('m', '2026-12-01')).toBeNull();
});
it('keeps one timer list for every recipe and drops junk', () => {
  saveTimers([t1, t2]); expect(loadTimers(t1.endsAt - 1000)).toEqual([t1, t2]);
  localStorage.setItem('cook-timers', '{bad'); expect(loadTimers(0)).toEqual([]);
});
it('never throws when storage is unavailable', () => { /* setItem and getItem throw: every function returns false, undefined, null or [] */ });

// signout.test.ts — add
it('removes the kept recipes, places, timers and typed steps, and leaves look-alikes', async () => {
  const s = storage(['cook:abc', 'cook-place:abc', 'cook-timers', 'cook-steps:abc', 'cookie-notice', 'basket:look']);
  await clearDeviceData({ storage: s, cacheStorage: null, worker: null });
  expect([...s.data.keys()]).toEqual(['cookie-notice', 'basket:look']);
});
```

- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-store.test.ts tests/unit/sw-nav.test.ts tests/unit/signout.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `sw-trim.test.ts` and the existing `sw-nav.test.ts` cases stay green with no change; `ListScreen`'s call to `useOfflineShell` is unchanged.
- [ ] **Step 4: Run** the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/pwa.spec.ts e2e/list.spec.ts` (the list's offline behaviour must be unchanged). Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/store.ts public/sw-nav.js public/sw.js components/useOfflineShell.ts lib/signout.ts tests/unit/cook-store.test.ts tests/unit/sw-nav.test.ts tests/unit/signout.test.ts
git commit -m "feat: keep the cook page and an opened recipe on the phone" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 4: The cook screen — the way in, Get ready, one step per screen — review tier: **full**

**Files:**
- Create: `lib/cook/load.ts`, `app/(app)/cook/page.tsx`, `components/cook/CookScreen.tsx`, `useCookData.ts`, `CookTopBar.tsx`, `GetReady.tsx`, `CookStep.tsx`, `IngredientList.tsx`, `NoteBoxes.tsx`, `IngredientsSheet.tsx`, `StartCooking.tsx`, `goWeek.ts`, `e2e/cook.spec.ts`
- Modify:
  - `components/MealSheet.tsx`: one line, `<StartCooking mealId={meal.id} nightId={weekMeal.id} />`, immediately before the `{meal.source_url && (…Open the full recipe…)}` block. Nothing else moves.
  - `components/BottomNav.tsx`: `|| pathname === "/cook"` added to the hide condition, and the comment names Cook mode.
  - `lib/ui.ts`: `screenTop = "pt-[var(--bk-safe-top)]"`; `cookAction` (as `mainAction`, but `min-h-16` and `text-heading`); `cookBack` (as `ghostButton`, but `min-h-16` and `text-heading`). One comment line each.
  - `tests/unit/allergy-wording.test.ts`: `...sourceFiles('components/cook')` joins `strict`.
  - `e2e/helpers/db.ts`: `seedFavorites` entries take optional `steps?: string[] | null` and `sourceUrl?: string | null` (written as `steps` and `source_url`; the defaults keep today's rows exactly); new `planMeal(email: string, mealId: string, day: Day, servingsOverride: number | null = null): Promise<void>` (`getOrCreateWeek` for this week, then `setWeekMeal(…, "dinner", mealId, servingsOverride)`).
- Test: `tests/unit/cook-load.test.ts`; `e2e/cook.spec.ts` (tests A and B)

**Interfaces:**
- Consumes: Tasks 1–3; `getMeals`, `toMeal`, `toFacts`, `listPeople`, `mealsNeedingFacts`, `fillFacts`, `siteName`, `mealFlags`, `todayIn`, `useOffline`, `createBrowserClient` (`lib/db/client`).
- Produces:
  ```ts
  // lib/cook/load.ts
  export type CookState =
    | { kind: 'loading'; gettingSteps: boolean }
    | { kind: 'ready'; snap: CookSnapshot; fromPhone: boolean; kept: boolean }
    | { kind: 'offline_missing' }
    | { kind: 'error' };
  /** meal: a uuid (required); night: a uuid or null. Anything else → null. */
  export function readCookParams(search: string): { mealId: string; nightId: string | null } | null;
  /** Its reads run together (Promise.all). The meal (null when this household has no such meal), the people, and the night's servings_override when that week_meals row is this meal's. */
  export async function fetchCookSnapshot(sb: Sb, householdId: string, mealId: string, nightId: string | null): Promise<CookSnapshot | null>;
  export const FILL_WAIT_MS = 6000;
  export async function loadCook(deps: {
    mealId: string;
    fetch: () => Promise<CookSnapshot | null>;
    cached: () => CookSnapshot | null;
    placeToday: boolean;                          // a place is saved for this meal today: she is mid-cook
    save: (s: CookSnapshot) => boolean;
    fill: (mealId: string) => Promise<unknown>;
    wait: (ms: number) => Promise<void>;
    online: () => boolean;
    onGettingSteps: () => void;
    onFresh: (s: CookSnapshot, kept: boolean) => void;   // a background refresh landed
  }): Promise<CookState>;
  // components/cook/StartCooking.tsx — a plain <a href>, not next/link, so the worker sees the navigation
  export function StartCooking(props: { mealId: string; nightId: string }): ReactElement; // "Start cooking", class mainAction, href `/cook?meal=${mealId}&night=${nightId}`
  // components/cook/useCookData.ts
  export function useCookData(household: { id: string; time_zone: string }, params: { mealId: string; nightId: string | null } | null): { state: CookState; reload: () => void; setSnap: (s: CookSnapshot) => void };
  // components/cook/goWeek.ts
  export async function goWeek(): Promise<"left" | "offline">;  // online → location.assign("/week"); offline → "/list" when caches has it, else "offline" and stays
  ```
- **`loadCook`:**
  1. `cached()` and `placeToday` → return `{ ready, snap: cached, fromPhone: true, kept: true }` at once, and refresh in the background: `fetch` → `save` → `onFresh(fresh, kept)`. A background failure is ignored.
  2. Otherwise `fetch`: a snapshot → if `needsFacts`: `onGettingSteps()`, then `Promise.race([fill(mealId), wait(FILL_WAIT_MS)])`, then `fetch` once more (a failure there keeps the first snapshot). Then `kept = save(snap)`; `{ ready, fromPhone: false, kept }`.
  3. `fetch` resolves null → `error`. `fetch` throws → `cached()` ? `{ ready, fromPhone: true, kept: true }` : `online()` ? `error` : `offline_missing`.
- `useCookData`: `onFresh` replaces the screen's snapshot only while the place is Get ready (−1); otherwise it is saved for next time.
- **The page.** `app/(app)/cook/page.tsx` follows `app/(app)/week/use-up/page.tsx` (`metadata = { title: "Cook" }`) and renders `<CookScreen household={{ id: household.id, time_zone: household.time_zone }} />`. **It never reads `searchParams`** and passes nothing else about the household, so the kept page holds no household data. `CookScreen` reads the address with `useSyncExternalStore(() => () => {}, () => window.location.search, () => null)`; while that is null (server and hydration) it renders the skeleton. `readCookParams` null → `error`. It calls `useOfflineShell(state.kind === "ready", "/cook")` and sets `data-testid="cook"` and `data-offline-ready="on"` on its root only when that returns true **and** `state.kept`.
- **Place.** `step` is −1 for Get ready, else 0…N−1. On first `ready`, `loadPlace(mealId, todayIn(household.time_zone))`, used only when it is within the steps that exist, else −1. Every change ≥ 0 calls `savePlace`. "Done cooking" calls `clearPlace`, then leaves.
- **Leaving** is one function, `leave()`: `goWeek()`; on `"offline"` the screen stays and shows "You’re offline. This week opens when you’re back." Task 5 puts the leave sheet in front of it.
- **Layout and copy** (artboards 02, 03, 06, 10, 11):
  - `CookTopBar` (sticky top, `bg-ground`, `screenTop`): `IconButton` `X` labelled "Stop cooking" → `leave()`; a line "Get ready" or "Step {n} of {N}" (`text-small font-semibold`) over the meal name on one line with an ellipsis (`truncate`); on step screens a ghost "Ingredients" button.
  - `GetReady`: `h1` the name (wraps fully, `font-display text-title`); "{N} steps · {formatMinutes} · from {source}" with unknown parts left out and the source a link to `sourceUrl` (`target="_blank" rel="noopener noreferrer"`); `AllergyBox` (`mealFlags(meal, people)`, `className=""`); `NoteBoxes` with `notesFor(null, …)`; the heading `COOK_COPY.readyAsWritten(base)` when the factor is 1, else `COOK_COPY.readyScaled` followed by `scaleLine`; `IngredientList` of every line; "No signal. This recipe is saved on this phone." when `fromPhone` and `useOffline()`; the screen-on line (Task 5; nothing until then); the bar's `cookAction` "Start with step 1".
  - `CookStep`: the step text (`text-title leading-8 text-ink`, `data-testid="cook-step"`); the timer buttons (Task 5); `NoteBoxes` with `notesFor({ steps, index }, …)`; when `stepLines` is not empty, `COOK_COPY.stepLines` (or `stepLinesScaled` when the factor is not 1) and `IngredientList` of those lines with `inAll` = `usedInSeveralSteps(steps, lines)`; no block when the step names nothing. Footer (`barBottom`): `cookBack` "Back" (`aria-label="Back one step"`, absent on step 1) and `cookAction` "Next step", or "Done cooking" on the last step; Next takes two thirds of the bar.
  - `IngredientList`: one row per line (`min-h-11`, `divide-line`, `text-heading`): the amount (`font-semibold`; `isVague` → the unit alone; `asWritten` → `<Qty q={line.qty} />`; else `<Qty q={kitchenQty(line.qty)} />`) and the name (`font-normal`); a small line under the name with, joined by " · ", the note, "for {forWhom}", and `COOK_COPY.inAll` when the canonical is in `inAll`.
  - `NoteBoxes`: a swap note in `bg-sunk` (`data-testid="swap-note"`): "**{who}:** <Qty/> {line.canonical} instead of the {instead}."; a change note bordered on `bg-surface` (`data-testid="change-note"`): "**{who}:** {text}".
  - `IngredientsSheet`: `Sheet` with label and title "Ingredients": `AllergyBox`, the Get ready heading and list (a resumed cook never sees Get ready); a ghost "Set a timer" (wired in Task 5); the screen-on line (Task 5); a quiet link "Change the steps" (Task 6).
  - States (artboard 10): `loading` → `SkeletonLines lines={3} size="body"` with `Loading label="Opening the recipe"`, plus a visible `role="status"` "Getting this recipe’s steps…" only while `gettingSteps`; `offline_missing` → `h1` "You’re offline, and this recipe isn’t on this phone yet" / "Open it once with signal and it will work without it after that." / a quiet button "Back to this week" (`goWeek`); `error` → `ErrorBanner` "We couldn’t open this recipe." with "Try again" (`reload`) and the same "Back to this week".
  - `snap.steps` null or empty → a one-line placeholder that Task 6 replaces with `NoSteps`.
- **e2e** (`e2e/cook.spec.ts`; header as Task 7 describes it: `serviceWorkers: "block"`, `routeFoodImages`, `pinToday(page, "sun")`, dinners on **Monday** so tonight's hero never stands in for the row, `android-small` only for the 360 px test; local helper `openCook(page, name)`: tap the meal on `day-row-mon`, then the dialog's link "Start cooking"; `paid` records requests whose URL contains `/api/recipes/search`, `/api/meals/draft`, `/api/estimates`, `/api/kroger/` or `spoonacular` from the moment `openCook` starts):
  - **A. Steps, amounts and the swap.** `addFromSearch(page, { day: "mon", query: "tacos", pick: "Chicken tacos" })`; `openCook` → the URL matches `/cook?meal=…&night=…`; no `navigation` named "Main"; "Get ready" and "2 steps"; the list has "boneless chicken thighs" with "for 4 of you" and a line "for Mom"; "Start with step 1" → "Step 1 of 2", `cook-step` reads "Cook the chicken in a skillet over medium heat.", `swap-note` contains "Mom:" and "instead of the chicken"; "Next step" → "Step 2 of 2", no `swap-note`; reload → still "Step 2 of 2"; "Done cooking" → `/week`. `paid` is empty.
  - **B. A doubled night.** `seedFavorites` the `tacos` fixture with its two steps, `planMeal(email, id, "mon", 7.6)`; open → "What you need · for your family", "The recipe makes 4 servings. This list is raised to your 7.6, so go by it and not by numbers in the step.", and a line "for Mom".
- [ ] **Step 1: Write the failing tests** (`cook-load.test.ts`, with `stub` and plain fakes):
  - `readCookParams('?meal=<uuid>&night=<uuid>')` → both; `'?meal=<uuid>'` → `nightId` null; `'?meal=nope'`, `''`, `'?night=<uuid>'` → null; `'?meal=<uuid>&night=x'` → `nightId` null.
  - `loadCook`: fetch ok → `ready`, `fromPhone` false, `kept` = what `save` returned, `fill` not called; `needsFacts` → `onGettingSteps`, `fill('m')`, a second fetch whose steps are returned; `fill` never settles → after `wait(6000)` resolves, the second fetch still runs and the state is `ready`; second fetch throws → the first snapshot, still `ready`; fetch null → `error`, no save; throws with a cache → `ready`, `fromPhone` true; throws, no cache, `online()` false → `offline_missing`; throws, no cache, online → `error`; **cached and `placeToday`** → `ready` from the cache before `fetch` settles (a never-settling `fetch` still returns), and when `fetch` later resolves, `save` and `onFresh` are called.
  - `fetchCookSnapshot` (stub): a night row for this meal with `servings_override` 7.6 → 7.6; a night row for another `meal_id` → null; no `nightId` → no `week_meals` op; no meal row → null; a `people` error → rejects; a row with `source_url`, `facts_checked_at` null and `steps` null → `needsFacts` true and `sourceName` from `siteName`.
- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-load.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read `node_modules/next/dist/docs/01-app/` on pages and `useSearchParams` first, to confirm the page stays the same for every address.
- [ ] **Step 4: Run** the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/cook.spec.ts e2e/week.spec.ts e2e/meal-facts.spec.ts`. Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/load.ts "app/(app)/cook" components/cook components/MealSheet.tsx components/BottomNav.tsx lib/ui.ts tests/unit/cook-load.test.ts tests/unit/allergy-wording.test.ts e2e/cook.spec.ts e2e/helpers/db.ts
git commit -m "feat: cook mode, one step per screen in the family's amounts" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 5: Timers on screen, the ring, and the screen held on — review tier: **full** (with Task 2)

**Files:**
- Create: `lib/cook/screen-on.ts`, `lib/cook/ring.ts`, `components/cook/useTimers.ts`, `useScreenOn.ts`, `TimerButton.tsx`, `TimerStrip.tsx`, `TimerDone.tsx`, `SetTimerSheet.tsx`, `LeaveSheet.tsx`
- Modify: `components/cook/CookScreen.tsx`, `CookStep.tsx`, `GetReady.tsx`, `IngredientsSheet.tsx`, `e2e/cook.spec.ts`
- Test: `tests/unit/cook-screen-on.test.ts`, `tests/unit/cook-ring.test.ts`; e2e tests C and D

**Interfaces:**
- Produces:
  ```ts
  // lib/cook/screen-on.ts — WebKit bug 254545: the lock did nothing in Home Screen apps from iOS 16.4 to 18.3
  export function wakeLockWorks(ua: string, standalone: boolean, hasApi: boolean): boolean;
  // lib/cook/ring.ts
  export function unlockSound(): void;  // inside a tap: create or resume one AudioContext; starts an owed ring; never throws
  export function ring(): boolean;      // false (and the ring is owed) when sound cannot start now
  export function stopRing(): void;     // stops the beeps, clears an owed ring, puts audioSession.type back to "auto"; safe twice
  // components/cook/useScreenOn.ts
  export function useScreenOn(active: boolean): "on" | "cant";
  // components/cook/useTimers.ts
  export function useTimers(): {
    timers: Timer[]; now: number;
    start(t: Omit<Timer, "endsAt" | "rang">): "ok" | "full";
    stop(id: string): void; more(id: string): void; stopAll(): void;
    done: Timer[];   // finished, oldest end first
  };
  ```
- **Sound on a touch screen.** A page may start sound only inside `click`, `pointerup` or `touchend`, never `pointerdown`. `CookScreen` calls `unlockSound()` from a `click` listener in the capture phase on its root, and the handlers of "Start … timer", "Start with step 1" and "Next step" call it directly. Write that reason in a comment beside the listener so nobody moves it to `pointerdown`.
- `ring()`: when the context exists and is `running` after `resume()`, it beeps (200 ms, 880 Hz) and calls `navigator.vibrate?.(200)` once a second for at most 60 s, calling `resume()` before each beep (iOS suspends it after a lock or an app switch), and sets `navigator.audioSession.type = "playback"` inside try/catch when that exists; returns true. Otherwise it sets the module's `owed` flag and returns false. `unlockSound()` starts the ring when `owed` is set. `stopRing()` clears `owed`.
- `wakeLockWorks`: false without the API. A UA with "iPhone OS X_Y" or "CPU OS X_Y" (iPad) **and** `standalone`: true only when X.Y ≥ 18.4. True otherwise. No UA library.
- `useScreenOn(active)`: while active, `navigator.wakeLock.request("screen")` on mount, on every `visibilitychange` to visible and on `pageshow` (a page restored by back/forward); release on `pagehide`, on hidden and on unmount. `"cant"` when `wakeLockWorks(navigator.userAgent, standalone, "wakeLock" in navigator)` is false or a request rejects, until a later request succeeds. `standalone` = `matchMedia("(display-mode: standalone)").matches || navigator.standalone === true`. Never throws.
- `useTimers()`: one list for the phone, from `loadTimers(Date.now())`; every change goes through Task 2's functions and `saveTimers`. One 500 ms interval updates `now` while any timer exists (none otherwise); `visibilitychange` to visible and `pageshow` refresh `now` at once. While the page is visible and `toRing(timers, now)` is not empty: `ring()` once, then `markRung` and save (an owed ring still sounds on the next tap). `stop`, `more` and `stopAll` call `stopRing()` when no other timer is done. `stopAll` clears the list.
- **Layout and copy** (artboards 03, 04, 05, 09, 11, 12):
  - `TimerButton`, one per `findTimes(step)` result, id `` `${mealId}:step-${index}-${t.at}` ``, name `timerName(step, t.at, index)`: "Start {label} timer" (ghost, `min-h-11`, `Timer` icon) → while running, a `bg-sunk` row "{name} {clock} left" with a ghost "Stop" (`aria-label="Stop {name} timer"`); `"full"` → `role="alert"` "Six timers are already running."
  - `TimerStrip`, under the top bar on Get ready, every step and the no-steps screen, scrolling with the page: one `rounded-md bg-sunk` pill per timer, "{name} {clock}" (`aria-label="{name} timer, {clock} left"`), "{name} done" once done; a pill from another recipe reads "{name} · {mealName}". Tapping goes to its step (its `stepIndex` only when within this recipe's steps), or for another recipe to `/cook?meal={mealId}`. It wraps; it never scrolls sideways.
  - `TimerDone` (`role="alert"`, `bg-ink text-ground`, sticky under the top bar), for the oldest done timer: "**{name} is done**" / "From step {stepIndex + 1} · {durationWords(seconds)}" ("From {mealName}, step …" for another recipe; just `durationWords` for a hand-set timer) / "Stop" / `moreLabel`. It stays until Stop or more time.
  - Under a step's lines, when the step has a time: "Timers ring while this screen is open, on any step."
  - `SetTimerSheet` (from `IngredientsSheet` and, in Task 6, the no-steps screen): `Sheet` "Set a timer"; six `aria-pressed` ghost buttons in a wrapping grid, 5, 10, 15, 20, 30 and 45 min; `TextField` "Or type the minutes" (`inputMode="numeric"`, whole minutes 1–720; anything else leaves the main button disabled); `TextField` "What’s it for? (optional)" (`maxLength={20}`); main "Start {n} min timer"; `"full"` → `role="alert"` "Six timers are already running." The name is what was typed, trimmed, or "{n} min"; id `` `${mealId}:hand-${Date.now()}` ``, `stepIndex` null.
  - The screen-on line, on Get ready and in `IngredientsSheet`: `"on"` → "The screen stays on while you cook."; `"cant"` → "This phone may dim the screen while you cook. Tap it now and then to keep it awake."
  - `LeaveSheet`, opened by ✕ and "Done cooking" when any timer exists (any recipe's): "A timer is still running" / "{name} has {clock} left. Timers only ring while this screen is open." (two or more: "{n} timers are still running. Timers only ring while this screen is open."; a done one reads "{name} is done." in place of "has … left") / main "Keep cooking" / `dangerGhost` "Leave and stop the timer" ("…the timers"), which calls `stopAll()` then `leave()`. With no timers, ✕ leaves at once. The browser's own back is not intercepted: the timers stay saved and show again in Cook mode.
- **e2e** (`page.clock.install({ time: noonLosAngeles(<this week's Sunday>) })` in place of `pinToday`):
  - **C. A timer runs across steps, rings once, and survives a reload and a back.** Seed "Simmered beans" (`{ ...soup, name: "Simmered beans" }`) with steps `["Simmer the beans for 1 minute.", "Stir in the spinach."]`, `planMeal` Monday. Open → "Start with step 1" → "Start 1 min timer" → a row with "Simmer" and "left", and "Stop". "Next step" → the pill `Simmer timer, … left`. `page.clock.fastForward("01:01")` → `role=alert` "Simmer is done" with "From step 1 · 1 minute" and "1 more minute"; tap it → the alert goes and the pill shows time left. Reload → still "Step 2 of 2" and the pill (never more than 1:00 left). Fast-forward 1:01 → the alert; reload → the alert at once (done) with no page error. "Stop" → no pill. Back to step 1, start it again, `page.goBack()` (to `/week`), open Cook mode again → step 1 and the pill. ✕ → "A timer is still running" → "Leave and stop the timer" → `/week`; open again → no pill.
  - **D. The screen held on.** With `page.addInitScript` replacing `navigator.wakeLock.request` by a counter that resolves to `{ release() {}, addEventListener() {} }`: open → the count is 1 and "The screen stays on while you cook." shows; dispatch `visibilitychange` → 2. With a stub that rejects: "This phone may dim the screen while you cook. Tap it now and then to keep it awake."
- [ ] **Step 1: Write the failing tests**

```ts
// cook-screen-on.test.ts
const iphone = (v: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;
it.each([
  [iphone('18_3_1'), true, true, false], [iphone('18_4'), true, true, true], [iphone('17_5'), true, true, false],
  [iphone('17_5'), false, true, true], [iphone('26_1'), true, true, true], [iphone('16_3'), true, false, false],
  ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36', true, true, true],
  ['Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15', true, true, false],
])('wakeLockWorks(%s, %s, %s)', (ua, standalone, api, want) => expect(wakeLockWorks(ua, standalone, api)).toBe(want));
// cook-ring.test.ts — a fake AudioContext (its state settable), fake timers, fake navigator.vibrate and navigator.audioSession:
//  - ring() without unlockSound() returns false, starts no oscillator and does not throw.
//  - unlockSound(); ring() → true; an oscillator starts and vibrate(200) is called; resume() before each beep; one per second; none after 60 s.
//  - owed: the context stays "suspended" → ring() returns false; then unlockSound() with the context "running" starts the beeps.
//  - stopRing() clears an owed ring: a later unlockSound() starts nothing.
//  - ring() sets audioSession.type to "playback"; stopRing() sets it to "auto"; a setter that throws is caught; stopRing() twice does not throw.
//  - with no navigator.audioSession and no navigator.vibrate, unlockSound(), ring() and stopRing() do not throw.
```

- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-screen-on.test.ts tests/unit/cook-ring.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/cook.spec.ts`. Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/screen-on.ts lib/cook/ring.ts components/cook tests/unit/cook-screen-on.test.ts tests/unit/cook-ring.test.ts e2e/cook.spec.ts
git commit -m "feat: cooking timers that follow you across steps, and a screen that stays on" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 6: No steps — the fallback, adding them, and changing them — review tier: **full** (it writes `meals.steps` for the household)

**Files:**
- Create: `lib/cook/paste.ts`, `components/cook/NoSteps.tsx`, `components/cook/AddStepsSheet.tsx`
- Modify: `lib/db/queries/meals.ts` (append `setMealSteps`), `components/cook/CookScreen.tsx` (replace Task 4's placeholder), `components/cook/IngredientsSheet.tsx` ("Change the steps"), `e2e/cook.spec.ts`
- Test: `tests/unit/cook-paste.test.ts`, `tests/unit/meal-steps.test.ts`; e2e tests E and F

**Interfaces:**
- Consumes: `findTimes` (Task 2); `saveCook`, `CookSnapshot` (Task 3); `useCookData().setSnap` (Task 4); `SetTimerSheet`, `TimerStrip`, `TimerDone`, `LeaveSheet`, `useScreenOn`, `useTimers` (Task 5); `cleanSteps`, `MAX_STEPS`, `MAX_STEP_CHARS`, `MAX_STEPS_CHARS`.
- Produces:
  ```ts
  // lib/cook/paste.ts
  export function splitPastedSteps(text: string): string[];  // one per non-blank line; a leading "1." "2)" "-" "•" "*" "Step 3:" goes
  export function pasteCheck(text: string): {
    steps: string[];        // what Save sends (the first 60)
    line: string;           // "4 steps · 3 timers found", "1 step · 1 timer found", "2 steps"; "" for none
    warning: string | null; // see below
    ok: boolean;            // false at 0 steps or with a step over 1,000 characters
  };
  // lib/db/queries/meals.ts
  /**
   * Saves steps the family typed or pasted. `was` is what the screen showed: null or [] adds them only where the meal has
   * none; otherwise it changes them only while the meal still has those steps. Returns the steps the meal has now.
   */
  export async function setMealSteps(sb: Sb, mealId: string, steps: string[], was: string[] | null): Promise<string[]>;
  ```
- `pasteCheck` warnings, first that applies: "Step {n} is longer than 1,000 characters. Put a line break where the next step starts." (`ok` false); "Only the first 60 steps are kept." (`ok` true). Timers count the sum of `findTimes(step).length` over `steps`.
- `setMealSteps`: `cleanSteps(steps)` null → `throw new Error("no_steps")` with no request. `update({ steps: cleaned }).eq("id", mealId)` plus the compare filter: `was` null or empty → `.is("steps->>0", null)` (null steps or an empty array); else the same count, first and last step: `.eq("steps->>0", was[0]).eq(`steps->>${was.length - 1}`, was[was.length - 1]).is(`steps->>${was.length}`, null)` (a full-equality filter would put up to 30,000 characters in the request's address). An error → throw. Then `select("steps").eq("id", mealId).single()` → `cleanSteps(data.steps)`, or `throw new Error("That didn’t save.")` when that is null. It writes nothing else (not `facts_checked_at`, not `method`).
- **Layout and copy** (artboards 07, 08, 09):
  - `NoSteps`: `CookTopBar` with "Cooking" over the name (no "Ingredients"); `TimerStrip` and `TimerDone` as on a step. With a `sourceUrl`: `h1` "We don’t have the steps for this one" / "Follow them on {sourceName}. Your amounts and timers stay here, and the screen stays on." (ends "…and timers stay here." when `useScreenOn` is `"cant"`) / a ghost link "Open the recipe on {sourceName}" (`ExternalLink` icon, `target="_blank" rel="noopener noreferrer"`) / under it "Timers only ring while Basket is on screen. Come back here before one ends." (`font-semibold` while any timer is running). Without one: `h1` "This one has no steps yet" / "Your amounts and timers are here, and the screen stays on." (same "cant" ending), and no link or line. Then a ghost "Set a timer"; `AllergyBox`, `NoteBoxes` with `notesFor(null, …)`, the Get ready heading and `IngredientList`; a ghost "Add the steps yourself" with "Paste them in once and they’ll show one at a time." under it; footer (`barBottom`) `cookAction` "Done cooking" (through the leave sheet when a timer exists).
  - `AddStepsSheet({ mealId, was })`: `Sheet` "Add the steps" (or "Change the steps" when `was` has steps, starting with them joined by line breaks); "Paste or type them, one step on each line. Only your household sees them."; `TextAreaField` labelled "Steps" (`maxLength={MAX_STEPS_CHARS}`); an `aria-live="polite"` line with `pasteCheck(text).line` and, under it, its `warning`; main "Save steps", disabled when `!ok`, while saving, and while `useOffline()` (then the line reads "You’re offline. Your steps will keep here until you’re back."); a failure shows `ErrorBanner` "That didn’t save. Try again." and the text stays. Success: the snapshot gets the returned steps (`saveCook`, `setSnap`), the draft is cleared, the sheet closes and step 1 shows. When the returned steps differ from what was sent (the other phone saved first), the sheet stays open with those steps in the box and "These steps were changed on the other phone. Here they are now."
  - "Change the steps" (quiet link at the foot of `IngredientsSheet`, only when the recipe has steps; disabled offline) opens `AddStepsSheet` with `was` = the snapshot's steps.
  - What is typed survives a reload: `saveDraft("cook-steps:" + mealId, text)` on change, `clearDraft` on save (the key matches `COOK_KEY_PATTERN`).
- **e2e:**
  - **E. No steps, with a link, then add and change them.** Seed "Broccolini quinoa pilaf" with `sourceUrl: "https://www.budgetbytes.com/fake-pilaf"` and no steps; `planMeal` Monday. Open → "We don’t have the steps for this one"; the link "Open the recipe on Budget Bytes" has that `href` and `target="_blank"`; "Timers only ring while Basket is on screen. Come back here before one ends." shows. "Set a timer" → "15 min" → "Start 15 min timer" → the pill `15 min timer, 15:00 left`. "Add the steps yourself" → fill "Steps" with a 1,100-character line → the warning about step 1 and "Save steps" disabled; fill `"1. Simmer the quinoa for 1 minute.\n2. Fluff and serve."` → "2 steps · 1 timer found" → "Save steps" → "Step 1 of 2" with "Start 1 min timer". Through `clientFor`, `steps` equal `["Simmer the quinoa for 1 minute.", "Fluff and serve."]`. "Ingredients" → "Change the steps" → the box holds both steps; replace with `"Rinse the quinoa.\nFluff and serve."` → Save → `cook-step` reads "Rinse the quinoa.", and the database agrees. `paid` is empty.
  - **F. Typed by hand.** Seed "Leftover fried rice" with no link and no steps → "This one has no steps yet", no link starting "Open the recipe", no "Timers only ring while Basket is on screen" line.
- [ ] **Step 1: Write the failing tests**
  - `cook-paste.test.ts`: `splitPastedSteps('1. Rinse the quinoa.\n\n2) Roast at 425°F.\n- Toast the almonds\n• Toss.\nStep 5: Serve.\n   ')` → `['Rinse the quinoa.', 'Roast at 425°F.', 'Toast the almonds', 'Toss.', 'Serve.']`; `''` → `[]`. `pasteCheck` of the artboard 08 text → line "4 steps · 3 timers found", `ok` true, no warning; `'Simmer for 1 minute.'` → "1 step · 1 timer found"; `'Fluff.\nServe.'` → "2 steps"; `''` → line "", `ok` false; a 1,001-character second line → the "Step 2 is longer…" warning and `ok` false; 61 lines → "Only the first 60 steps are kept.", `ok` true, 60 `steps`.
  - `meal-steps.test.ts` (stub, the style of `meals-save.test.ts`): `(['<b>Rinse</b> the quinoa.', ''], null)` → one update whose payload is exactly `{ steps: ['Rinse the quinoa.'] }`, filters include `['eq', 'id', 'm1']` and `['is', 'steps->>0', null]`; `was` `['A', 'B', 'C']` → filters `['eq', 'steps->>0', 'A']`, `['eq', 'steps->>2', 'C']`, `['is', 'steps->>3', null]`; the read-back answering other steps → those are returned; `[]` → rejects `no_steps` and `ops` is empty; 61 lines → the payload has 60; the update answering an error → rejects; the read-back answering `steps: null` → rejects "That didn’t save.".
- [ ] **Step 2: Run to see them fail.** `npx vitest run tests/unit/cook-paste.test.ts tests/unit/meal-steps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the four checks, then `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/cook.spec.ts`. Expected: green.
- [ ] **Step 5: Commit**

```bash
git add lib/cook/paste.ts components/cook lib/db/queries/meals.ts tests/unit/cook-paste.test.ts tests/unit/meal-steps.test.ts e2e/cook.spec.ts
git commit -m "feat: cook without saved steps, and add or change them yourself" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 7: End to end: allergy, offline mid-cook, sign-out, both looks — review tier: **full**

**Files:**
- Modify: `e2e/cook.spec.ts`

**Header** (set up in Task 4; repeated here as the whole file's rules):
- `test.use({ serviceWorkers: "block" })` for the file; the offline `describe` sets `serviceWorkers: "allow"` and skips every browser but Chromium (as `pwa.spec.ts`).
- `android-small` runs only the 360 px test (the `test.skip` line from `use-it-up.spec.ts`).
- `beforeEach`: `routeFoodImages(page)`; `pinToday(page, "sun")` except in the timer tests (C, and I below), which use `page.clock.install`.
- Every test makes its own household with `createHousehold`; meals are seeded with `seedFavorites` and planned on Monday with `planMeal` (never through the add screen, which stops at the allergy warning).

**Tests:**
- **G. Allergy flags at the table, and a resumed cook.** `createHousehold` with `FAMILY` where Daughter (4) has `allergies: ["chicken"]`; seed the `tacos` fixture with its two fake steps; open → `allergy-box` on Get ready; go to step 2, reload → step 2, and "Ingredients" shows `allergy-box`. No text on the screen matches `/safe|nut-free|free of|no allergens/i`.
- **H. No signal mid-cook, then sign-out** (Chromium, workers allowed). Seed and open "Simmered beans" (Task 5's steps); wait for `[data-testid="cook"][data-offline-ready="on"]`; go to step 2 and start a 1-minute timer from the Ingredients sheet ("Set a timer" → type 1); `context.setOffline(true)`; reload → "Step 2 of 2" and the pill; "Back" → step 1; ✕ → the leave sheet → "Keep cooking". `page.goto("/cook?meal=00000000-0000-4000-8000-000000000000")` → "You’re offline, and this recipe isn’t on this phone yet". `context.setOffline(false)`; Household → "Sign out" → on `/login`, `localStorage` has no key matching `/^cook[:-]/` and `caches.open("basket-offline-v1")` has no `/cook` entry.
- **I. Both looks, 360 px.** `page.clock.install`; at 360 × 780, for `light` and `dark` (`setLook`), with a 70-character meal name, a 900-character step and six running timers (the sixth from "Set a timer"): on Get ready, the long step, the done banner (after `fastForward`), the no-steps screen, and with each of "Ingredients", "Set a timer", "Add the steps" and the leave sheet open: `audit(page)` finds nothing; Back and Next are at least 64 px tall; screenshots to `e2e/screenshots/{project}/cook-{screen}-{look}.png`.
- [ ] **Step 1:** Write tests G, H and I.
- [ ] **Step 2:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/cook.spec.ts`. Expected: PASS on every project.
- [ ] **Step 3:** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/week.spec.ts e2e/meal-facts.spec.ts e2e/pwa.spec.ts e2e/list.spec.ts e2e/use-it-up.spec.ts e2e/layout.spec.ts` (the meal sheet, the worker, the list offline, and the seed helper's other callers). Expected: PASS.
- [ ] **Step 4: Commit**

```bash
git add e2e/cook.spec.ts
git commit -m "test: cook mode end to end: allergy flags, offline mid-cook, sign-out, both looks at 360 px" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

---

### Task 8: Docs and version — review tier: **batched** (docs only); controller steps as marked

**Files:**
- Modify: `docs/superpowers/plans/2026-11-26-premium-pass.md`, `docs/superpowers/specs/2026-11-26-basket-design.md`, `docs/superpowers/specs/2026-11-26-post-launch-backlog.md`, `package.json`

- [ ] **Step 1: Doc edits.**
  - **`premium-pass.md`.** After the "Phase (e) rollout list", add "**Phase (f) rollout list** (added by family phase (f) Task 8). Each of these is shot and checked in Butter and in Cast Iron:" — the "Start cooking" button on the dinner's sheet; Get ready; a step with notes and lines; the timer button, pills and done banner; the no-steps screen in both forms; the Ingredients, Set a timer, Add the steps and leave sheets; the opening, offline and error states. Add: "Cook mode stays high-contrast and still in both looks: no photo, no motion beyond `bk-fade-in`."
  - **`basket-design.md`.** In the search bullet (line 88), after "Cooking steps stay on the source site, linked from the meal.", add: "Since 2026-12 (family phase f), steps saved from the recipe's own page or added by the family are shown one at a time in Cook mode; timers there ring only while it is open. See docs/superpowers/specs/2026-11-26-family-phase-f-design.md."
  - **`post-launch-backlog.md`.** Under "Deferred minors to do later": "Cook mode (phase f): ring a finished timer on a locked phone (needs phase g's push); a Cook button on tonight's row; intercept the browser's back with the leave sheet; the offline file cache (150 files) is shared by the list and Cook mode, so raise it if deploys become frequent."
  - **`package.json`.** The next minor after `main`'s version at the time of this task: `"0.5.0"` while `main` is at 0.4.0. If phase (d) has shipped a higher one, the controller corrects it at release.
- [ ] **Step 2:** Run the four checks, then commit:

```bash
git add docs/superpowers package.json
git commit -m "docs: Cook mode in the redesign rollout list and the design; version 0.5.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01Hf29AdVWKYk2WSmcXdZKkQ"
```

- [ ] **Step 3 (controller): whole-branch review** on the advisor model, against the Review Focus list, with `cookLinesWith`, `stepLines`, `ring.ts` and the `sw.js` diff read line by line. The gates:
  - By reading: Cook mode writes to the database only through `setMealSteps`; it starts no request but Supabase and `/api/meals/facts`; `sw.js` never caches a `/cook?…` response; nothing calls `unlockSound` from `pointerdown`.
  - `git diff 4a089b9 -- '*.ts' '*.tsx' | grep '^+' | grep -E '#[0-9a-fA-F]{3,8}\b|[0-9.]rem\b|env\('` finds nothing outside tests.
  - `git ls-files .superpowers` is empty.
  - The full suite once: `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`.
  - `family-f` pushed; CI green. Then tag `f-ready`.

---

## Release (controller only)

The owner has standing approval for this release. No question is asked before each step. There is no migration and no preview deployment step.

1. **Bring main in.**
   - If `origin/main` moved past `4a089b9` (phase (d) may have shipped), `git merge origin/main` into `family-f`. **Never rebase.**
   - Conflicts are most likely in `components/MealSheet.tsx`, `components/BottomNav.tsx`, `public/sw.js`, `lib/ui.ts`, `e2e/helpers/db.ts` and `package.json`: keep both sides; the version becomes the next minor after `main`'s.
   - Run the four checks and `flock /tmp/basket-e2e.lock scripts/e2e-local.sh`, push, and wait for CI to go green.
2. **Fast-forward main.** `git checkout main && git pull --ff-only && git merge --ff-only family-f && git push origin main`. If `--ff-only` refuses, go back to step 1.
3. **Verify the deploy.**
   - The Vercel production deployment for the pushed commit reaches READY (`list_deployments` / `get_deployment`).
   - `get_runtime_errors` shows nothing new for 15 minutes.
   - `/cook` answers 307 to `/login` when signed out (the route exists).
   - `/sw.js` on production contains `"/cook"` and `/sw-nav.js` contains `cookNavigation` (the new worker is served).
4. **Tell the owner it is live, and ask for the five-minute phone check** in the same message, check first:
   - **On the Android phone, in Chrome or the installed Basket app** (have the newest version open once with signal first):
     1. This week → tap a planned dinner → **Start cooking**. Get ready should say "The screen stays on while you cook." Put the phone down untouched for three minutes (longer than its screen timeout): the screen must stay lit.
     2. **Start with step 1** → "Ingredients" → "Set a timer" → type 1 → start it. With the volume up, at zero it should beep and buzz, and a dark bar should say "… is done". Tap **Stop**.
     3. Start another 1-minute timer, lock the phone for two minutes, then unlock and go back to Basket: the timer shows as done straight away; if it does not beep, tap the screen once and it should.
     4. Turn on airplane mode and pull down to reload: the same step should come back, with "No signal. This recipe is saved on this phone." on Get ready. Turn airplane mode off.
   - **If the household also has an iPhone** (iOS 18.4 or later, Settings → General → About): the same four steps from the Home Screen icon, plus whether it beeps with the side switch on silent and whether music in another app pauses while it rings. Either answer is fine; the screen always shows it.
   - Then, in plain words: what to tap from now on (This week → the dinner → **Start cooking**); timers ring only while Cook mode is on screen, and leaving with one running asks first; each phone opens a recipe once with signal before relying on it without.
   - What departs from the approved design: one large step-text size (not a smaller one for long steps); Back and Next a little taller than drawn; amounts rounded to kitchen measures ("12 oz", "¼ can"); "Change the steps" added at the foot of the Ingredients sheet; on the no-steps screen, a line under the recipe link saying timers ring only while Basket is on screen; the browser's back button leaves without the "A timer is still running" question (the timers come back when Cook mode is reopened); the look follows Butter and Cast Iron.
5. **The pause** starts once the owner answers the check or says to skip it. Anything the check finds is written to the backlog with a proposed fix and reported to the owner.

---

## Changes from the designers' plan

1. **Base, branch and order.** Built on `family-f`, cut from live `main` at `4a089b9`, which has (a), (b), (c) and (e). The old Stream 3 base checks (`a2-ready`, cart W2, `todayIn` uncommitted) and the between-task merges are gone. Tasks run one after another. *Why:* those phases are live.
2. **No migration**, as the phases doc says. `setMealSteps` writes only `steps`, compare-and-set, then reads the row back; it never touches `facts_checked_at` or `method`, so the existing fill-in can still add time and rating. *Why:* fewest writes; the other phone's steps win a race and are shown.
3. **"Change the steps" (controller ruling P8)**, one quiet link at the foot of the Ingredients sheet, beyond the approved artboards. It reopens the steps sheet with the current steps and writes only while the meal still has the steps it loaded (same count, first and last step), then reads back. The sheet also warns before Save when a step is over 1,000 characters (Save off) or past 60 steps. *Why:* `cleanSteps` cut silently, and a bad paste could never be fixed. The owner is told.
4. **Design system.** The old plan's inline-hex allowance and "light only" are removed. Everything uses live tokens, `components/ui` and `lib/ui.ts` in both looks; every artboard colour is mapped above. Pills and buttons are `rounded-md`. *Why:* the redesign shipped, and the design guard fails hex, `rem`, `env()` and arbitrary sizes.
5. **Type and button sizes (controller ruling P6).** Step text `text-title leading-8` (24/32 px) on every step, where the design has 26 px and 23 px for long steps; ingredient rows 18 px; Back and Next `min-h-16` (64 px) through `cookAction`/`cookBack`. The page scrolls under a sticky top bar and footer, so the buttons never move. *Why:* arbitrary text sizes are banned and the scale has no 26 or 23; the line height and button height are kept.
6. **Amounts come from `scaleMeal` itself.** `cookLinesWith` calls the live `scaleMeal`; only the labels come from a walk over the same live helpers, and if the walk ever disagrees the labels go and the amounts stay (`fellBack`, asserted false for every fixture). *Why:* the cook list and the shopping list cannot drift.
7. **One amount printer.** `kitchenQty` (rounding on the `Quantity`) and the live `Qty`, except on lines shown as the recipe wrote them (`asWritten`), which are not rounded. Counts under one go to the nearest ¼ (Mom's "¼ can"). *Why:* `scaleMeal` returns grams and millilitres; the old "at least ½" contradicted its own "¼ can" test.
8. **Matching the meat.** "meat", "protein", "poultry", "fish" and "seafood" in a step match those lines; "italian" and "flank" are descriptors; `instead` is the step's own word; when no step names the meat, Mom's swap goes on step 1. `swapCovers` gives "{Mom}: no swap yet". `mealLines` is not used (it answers a Use it up question). *Why:* Mom's swap must never vanish.
9. **The address is `/cook?meal=<id>&night=<week_meals id>`**, not `&day=`. Servings come from that row when it is still this meal's; otherwise the household's. *Why:* one read, right for a doubled night and a dinner taken off on the other phone.
10. **The worker.** No new `sw-pages.js` and no `proxy.ts` matcher change: `savedPage` and `cookNavigation` join `sw-nav.js`. The kept `/cook` copy is saved only by the precache message; navigations to `/cook?…` race the network against it after 4 s, as `/list` does; the `/list` branch is untouched. The page gets only `{ id, time_zone }`. *Why:* smallest change; a copy saved from one meal's address is never served for another; weak Wi-Fi never leaves a blank page.
11. **Loading.** The reads run together; a recipe already on the phone with a place saved today opens at once and refreshes behind; the fill-in wait is capped at 6 s. `data-offline-ready` and "No signal. This recipe is saved on this phone." appear only when the recipe really is kept. *Why:* the cook is mid-recipe; never claim offline that isn't.
12. **Timers.** One list for the phone (`cook-timers`), each timer carrying its recipe, so tonight's timer still rings while another recipe is open; a saved `rang` flag so a reload never rings twice; dropped an hour after they end. Sound is unlocked on `click` (never `pointerdown`) and on the main buttons; a ring that could not sound is owed to the next tap; `resume()` before each beep; `audioSession.type = "playback"` only while ringing, inside try/catch. The wake lock and the clock refresh also on `pageshow`. *Why:* touch-screen sound rules and back/forward restores.
13. **Leaving.** The leave sheet opens from ✕ and "Done cooking". The browser's own back is not intercepted; the timers stay saved and show again in Cook mode. Leaving with no signal goes to the kept list, or says "You’re offline. This week opens when you’re back." *Why:* trapping back is fragile; `/week` has no offline copy.
14. **No-steps screen.** Adds "Timers only ring while Basket is on screen. Come back here before one ends." under the recipe link. *Why:* the recipe's site in front hides Basket, which stops the timers and the screen lock. The owner is told.
15. **Allergy wording.** `lib/cook` and `components/cook` join the strict wording list; `AllergyBox` comes from `mealFlags` and also shows in the Ingredients sheet, since a resumed cook skips Get ready. `screenTop` in `lib/ui.ts` carries the top inset so no strict file spells the inset's name.
16. **e2e (controller ruling P12).** Each screen task runs its own e2e (A–B in Task 4, C–D in Task 5, E–F in Task 6); Task 7 adds allergy with a resumed cook, offline mid-cook, sign-out and both looks at 360 px with six timers. One household per test; meals are seeded and planned through the database (`planMeal`), never through the add screen's allergy warning. Task 5's review is full.
17. **Spoonacular.** Nothing from Spoonacular is stored or fetched. A Spoonacular-found meal opens as the no-steps screen unless the existing fill-in finds steps on the recipe's own page.
18. **Release (controller ruling P13).** Production release under standing approval, no preview step; right after, the owner's five-minute check on Android Chrome (screen stays on, beep and buzz, a timer across a phone lock, airplane mode), iPhone steps only if the household has one; the pause starts once the check is answered or skipped. Version: the next minor at release (0.5.0 while `main` is 0.4.0).
