# Prefer Organic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A household "Prefer organic" switch that makes Fred Meyer product picks favour organic for produce, dairy and eggs, meat, fish, and beans and tofu.

**Architecture:** A `prefer_organic` column on households (migration 0018). The match route searches "organic <food>" first for applicable foods when it is on (plain search only on a miss). `recommend()` ranks organic first when asked. List rows and cart review show an "Organic" tag.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4 (`--bk-*` tokens, components/ui), Supabase (RLS, pgTAP), Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-11-29-prefer-organic-design.md

## Global Constraints
- Off by default; with it off, behaviour and Fred Meyer lookups are exactly today's.
- Applies only to roles `produce`, `dairy`, `meat`, `fish`, `veg_protein`.
- `item_product_choice.upc` (chosen product) and `.search_term` (own wording) always win.
- Organic = name or brand matches `/\borganic\b/i`.
- Switch label "Prefer organic"; note "Produce, dairy and eggs, meat, and beans and tofu. Organic costs more; your total shows it."; tag text "Organic".
- Lookups still go through `kroger_spend` (400/household/day); a miss costs at most one extra lookup per food.
- Bracket tokens without spaces; no rem, no env(); --bk-* tokens; accessible names match visible labels; 44 px targets; both looks.
- Migration 0018 is additive and idempotent (`add column if not exists`), safe on the live DB; members get `grant update (prefer_organic)`.

## Review Focus
1. Switch on, food has no organic at Fred Meyer → cheapest conventional is picked, and only one extra lookup was spent.
2. Switch on, organic exists but is out of stock → an in-stock product wins (in-stock beats organic).
3. Switch toggled off after being on → picks return to cheapest; cached "organic …" rows are not used for the plain term.
4. Item with a chosen product or own search wording → unchanged by the switch.
5. Near the daily lookup cap → the organic-first search must not blow the 400 cap (charge before searching, as today).

---

### Task 1: Setting — migration, query, Household switch
**Files:** Create `supabase/migrations/0018_prefer_organic.sql`, pgTAP in `supabase/tests/` (follow the existing rls test file and update its plan count); modify `lib/db/types.ts` (regenerate or hand-add `prefer_organic`), `lib/db/queries/household.ts` (patch type), `app/(app)/household/HouseholdScreen.tsx` (+ its stores section component), e2e `e2e/household*.spec.ts` or the nearest existing spec.
- [ ] pgTAP: column exists, default false, a member can update it, a non-member cannot; run it and see it fail, then write 0018 and see it pass.
- [ ] e2e: toggle "Prefer organic" in Household; reload; it stays on; the note text is shown; the switch's accessible name is "Prefer organic".
- [ ] Implement with the existing Switch component and save path (optimistic, revert with an error on failure like the other Household settings).
- [ ] lint, typecheck, `npm test`; commit.

### Task 2: Organic-first search in the match route
**Files:** `lib/kroger/matches.ts`, `app/api/kroger/match/route.ts`, the client caller of `/api/kroger/match` (find it in lib/useWeekList.ts or lib/list/), `lib/domain/organic.ts` (new: `ORGANIC_ROLES`, `isOrganic(c: Candidate): boolean`, `organicTerm(name: string): string`), unit tests.
**Interfaces:** Produces `isOrganic`, `ORGANIC_ROLES: ReadonlySet<Role>`, `organicTerm`. `getMatches(canonicals, ctx)` gains `ctx.organicFor?: Set<string>` (canonicals to search organic-first). The route accepts an optional `organic: string[]` (canonicals, max 60, subset of `canonicals`) and passes it only when `household.prefer_organic` is true.
- [ ] Unit tests: `isOrganic` (name "Simple Truth Organic Black Beans" true; brand "Organic Valley" true; "Inorganic" false); `organicTerm("black beans")` = "organic black beans".
- [ ] Unit tests for getMatches with a stubbed `searchProducts`: (a) organicFor + organic hit → one search, term "organic <food>"; (b) organic search returns no relevant organic → second plain search, stored term is the plain one, two lookups charged; (c) own search_term → used as is, no organic wording; (d) not in organicFor → today's behaviour; (e) cap: charges cover the second search before it runs, and a refused charge leaves the plain search out (row marked limited like today).
- [ ] Implement: the term for a food is own search_term ?? (organicFor.has(food) ? organicTerm(food) : food); the stale check compares with that term; on an organic-term search with no relevant organic candidate, charge one more lookup (kroger_spend) and search the plain term.
- [ ] Client sends `organic` = canonicals of items whose role is in ORGANIC_ROLES (only when the household setting is on — the client already has the household).
- [ ] lint, typecheck, tests; commit.

### Task 3: Rank organic first, and show it
**Files:** `lib/domain/packages.ts` (`recommend` opts `preferOrganic?: boolean`), `lib/useWeekList.ts` (pass it for applicable roles), list row product line (`components/list/ListRow.tsx` or where the pick's name renders), cart review line (`components/ReviewLine.tsx` / ReviewScreen), unit + e2e tests.
- [ ] Unit: with preferOrganic, an in-stock organic offer beats a cheaper in-stock conventional one; an out-of-stock organic loses to an in-stock conventional; chosenUpc still wins; without preferOrganic the order is unchanged (existing tests stay green).
- [ ] e2e (fake Kroger fixtures): Prefer organic on → the list row for a produce item shows the organic product with an "Organic" tag and the budget total reflects its price; a pantry item is unchanged; switch off → back to the cheaper product.
- [ ] The tag: small, text "Organic", ink-soft styling consistent with the other product-line meta (not accent); readable in both looks.
- [ ] lint, typecheck, tests; commit; push; CI green.
