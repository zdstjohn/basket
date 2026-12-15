# Basket on iPad and laptop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use the space on iPads and laptops as the approved canvas shows, with phones unchanged.

**Architecture:** Tailwind breakpoints in the existing components: `md` (768 px) widens the column, makes sheets centred dialogs and puts the list in two columns; `lg` (1024 px) swaps the bottom bar for a side menu, lays This week out as seven columns and splits Cook mode into two panes. Small pure helpers carry the logic that tests can pin (week order, sheet motion).

**Tech Stack:** Next.js 16, React 19, Tailwind v4 (`--bk-*` tokens), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-wide-screens-design.md`. Canvas: https://claude.ai/artifact/65GD1PF9C9Tcwbk7Sc81A6

**Branch:** `wide-1` from `offline-0` (it touches `BottomNav.tsx` and the Household line). Ships as 0.11.0.

## Global Constraints
- Below 768 px wide nothing changes: the existing phone layout tests and screenshots stay green unchanged.
- `md` = 768 px, `lg` = 1024 px (Tailwind defaults). Content max width: 720 px at `md`, 1200 px at `lg` beside a 232 px side menu.
- Tap targets ≥ 44 px, contrast ≥ 4.5:1, no sideways scroll from 360 to 1920 px.
- Tokens only; the design guard test passes. Allergy lines show wherever they show on a phone.
- Hover styles only inside `@media (hover: hover)`; every control keeps a visible focus outline.
- e2e only through `flock /tmp/basket-e2e.lock scripts/e2e-local.sh …`; screenshots in Chromium and WebKit together.

## Review Focus
1. A phone rotated to landscape (e.g. 874×402): below `lg` height-wise it must not get the side menu if its width is ≥1024 only on large phones — the side menu needs width ≥1024 **and** height ≥600 (`lg` plus a `min-height` media guard). → Task 1 e2e.
2. A sheet opened at 820 px then the window resized to 400 px: it stays usable (switches to the bottom sheet on the next open; no stuck transform). → Task 2 unit (keyframes chosen at open time).
3. A week starting mid-week (tonight is Wednesday): the seven-column row keeps calendar order Sun→Sat with tonight outlined, not tonight first. → Task 3 unit.
4. Keyboard only on a laptop: Tab reaches the side menu, every week tile, and the dialog's controls; Esc closes the dialog and returns focus to the tile that opened it. → Task 2 and Task 6 e2e.
5. Long names (70 characters) in a 150 px week column: wrap, never overflow sideways. → Task 3 e2e with the existing long-name fixture.

---

### Task 1: Shell and side menu
**Files:** Modify `app/(app)/layout.tsx`, `components/BottomNav.tsx`; Create `components/SideNav.tsx`; Test `e2e/layout.spec.ts`.
**Interfaces:** Produces `NAV_ITEMS` (exported from `BottomNav.tsx`, the four tabs), `SideNav()` (hidden below `lg`), `BottomNav` hidden at `lg` (`lg:hidden`), the same "own screen" exclusions for both.
- [ ] Failing e2e: at 1440×900 `nav[aria-label="Main"]` is a vertical menu left of `main` (its box `x === 0`, width 232) and the bottom bar is not visible; at 820×1180 the bottom bar shows and `main` is ≤720 wide and centred; at 874×402 no side menu.
- [ ] Run: `flock … scripts/e2e-local.sh e2e/layout.spec.ts -g "shell"` → FAIL.
- [ ] Implement: shell `md:max-w-3xl`, `lg:max-w-none lg:flex-row` with `SideNav` then a content column `lg:max-w-[1200px]`; the side menu shows the wordmark "Basket", the four tabs (same icons, 44 px rows, `aria-current`), and `OfflineSavedLine` at its foot. Height guard: `@media (min-width:1024px) and (min-height:600px)` as a custom variant `wide:` in globals.css, used instead of `lg:` for the menu swap.
- [ ] Run → PASS; phone layout variants unchanged.
- [ ] Commit `feat(wide): side menu on iPad landscape and laptops`.

### Task 2: Sheets become centred dialogs from 768 px
**Files:** Modify `components/Sheet.tsx`; Create `lib/motion/sheet-motion.ts`; Test `tests/unit/sheet-motion.test.ts`, `e2e/layout.spec.ts`.
**Interfaces:** Produces `sheetMotion(wide: boolean, reduced: boolean): { enter: Keyframe[]; exit: Keyframe[] }` (wide: fade + 0.98→1 scale; narrow: today's slide; reduced: fade only), read with `matchMedia("(min-width: 768px)")` at open time.
- [ ] Failing unit: the three cases return the stated keyframes; narrow equals today's keyframes exactly.
- [ ] Failing e2e: at 820×1180 the meal sheet is centred (`|left − (vw − width)/2| < 2`), width ≤ 600, rounded on all corners, no drag handle visible; Esc closes and focus returns to the tile; a click on the dim area closes.
- [ ] Implement: `md:items-center md:justify-center` on the dialog, panel `md:max-w-[600px] md:rounded-lg md:max-h-[85dvh] md:pb-0`, drag handle `md:hidden`, drag gesture ignored when wide.
- [ ] Run unit + `-g "dialog"` → PASS; existing sheet tests unchanged.
- [ ] Commit `feat(wide): sheets open as centred dialogs on bigger screens`.

### Task 3: This week in seven columns
**Files:** Modify `components/WeekScreen.tsx`; Create `lib/week/board-order.ts`; Test `tests/unit/board-order.test.ts`, `e2e/layout.spec.ts`.
**Interfaces:** Produces `boardOrder(days: Day[], tonight: Day | null, wide: boolean): { day: Day; wide: boolean; tonight: boolean }[]` — narrow: today's order (tonight first, full width); wide: calendar order, none full width, tonight flagged.
- [ ] Failing unit: narrow matches today's order for a Sun-start and a Wed-tonight week; wide keeps Sun→Sat with `tonight` on Wednesday.
- [ ] Failing e2e (1440×900): seven `day-row-*` tiles share one row (same `y`, increasing `x`); the long-name fixture wraps with no sideways scroll; the tile with tonight has the outline class.
- [ ] Implement: `wide:grid-cols-7` on the board, the order from `boardOrder` with `useMediaQuery` (new tiny hook in `lib/useMediaQuery.ts`, server default narrow); under the board at `wide` three cards (Prep ahead, This week's nights, budget + Build shopping list) reusing today's components in a `wide:grid-cols-3` grid; on narrow they stay where they are.
- [ ] Run → PASS.
- [ ] Commit `feat(wide): This week shows the whole week in one row`.

### Task 4: The list in two columns
**Files:** Modify `components/ListScreen.tsx` (and the store tab and row components it renders); Test `e2e/layout.spec.ts`.
- [ ] Failing e2e (820×1180): aisle groups sit in two columns (two groups share a `y`); rows ≥ 56 px tall; the total and send button stay visible at the bottom while scrolling; at 402 px unchanged (one column).
- [ ] Implement: `md:grid md:grid-cols-2 md:gap-4` on the groups wrapper with each group a `bg-surface rounded-lg` card at `md`; rows `md:min-h-14`; store tabs `md:` pill style per the canvas.
- [ ] Run → PASS. Commit `feat(wide): the list in two columns on tablets`.

### Task 5: Cook mode for a propped iPad
**Files:** Modify `components/cook/CookScreen.tsx` and its step/ingredients parts; Test `e2e/cook.spec.ts`.
- [ ] Failing e2e (1180×820): ingredients panel left (≈340 px) and the step right, both visible without scrolling; step text ≥ 30 px; Back and Next ≥ 72 px tall; the allergy box shows in the ingredients panel. At 402 px unchanged.
- [ ] Implement per the canvas with `wide:` classes; `md` portrait: step text one size up.
- [ ] Run → PASS. Commit `feat(wide): cook mode with ingredients beside the step`.

### Task 6: Hover, focus, screenshots, version
**Files:** Modify `components/ui/Button.tsx`, `components/ui/Row.tsx` (or where rows live), `app/globals.css`, `package.json`; Test `e2e/layout.spec.ts`.
- [ ] Failing e2e (1440×900, mouse): hovering a Button changes its background; Tab from the page top reaches the side menu then the week tiles in order, each with a visible outline.
- [ ] Implement hover tints under `@media (hover: hover)` with existing tokens.
- [ ] Add the three wide sizes to the layout audit `VARIANTS` (light) so every screen is checked at 820×1180, 1180×820 and 1440×900.
- [ ] Run `flock … scripts/e2e-local.sh e2e/layout.spec.ts e2e/cook.spec.ts e2e/week.spec.ts e2e/list.spec.ts e2e/sheet.spec.ts` → all pass; full unit, lint, typecheck green.
- [ ] Screenshots of This week, List, Cook and an open dialog at the canvas sizes in both browsers, sent to the owner.
- [ ] Version 0.11.0. Commit `test(wide): audit every screen at tablet and laptop sizes; 0.11.0`.
- [ ] CI: 5 full runs, first-attempt failures counted against the known-flake list.
