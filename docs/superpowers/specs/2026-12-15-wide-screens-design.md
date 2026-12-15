# Basket on iPad and laptop

Approved by the owner Dec 14, 22:35 PT, from the canvas "Basket on iPad and desktop" (https://claude.ai/artifact/65GD1PF9C9Tcwbk7Sc81A6).

## Why
The family will use Basket on bigger screens: planning on a laptop, an iPad in the kitchen for Cook mode, an iPad on the couch, and the list on a tablet at the store. Today every screen is one 448 px phone column (31% of a laptop, 38% of an iPad in landscape). An audit of every screen at 820×1180, 1180×820 and 1440×900 in Chromium and WebKit found nothing broken: no sideways scroll, no small targets, contrast fine. This work is about using the space, not fixing faults.

## Goals
- Phones stay exactly as they are today (below 768 px wide nothing changes).
- iPad portrait (768–1023): wider content (up to 720 px), list in two columns, sheets become centred dialogs, bottom tab bar kept.
- iPad landscape and laptop (1024 and up): a side menu replaces the bottom tab bar; content uses the width (up to 1200 px).
- Mouse and keyboard: hover states on every control, visible focus rings, Esc closes dialogs.

## Non-goals
- No new features. Move, Edit meal and Night off appear on the canvas because they come in the offline stages; this work only lays out what exists when it ships.
- No desktop-only screens.

## Approaches
1. **CSS breakpoints in the existing components (chosen).** Tailwind `md:` (768) and `lg:` (1024) classes on the shell, sheet, week grid, list and cook screens. One codebase, phones untouched, tests at more widths.
2. Separate desktop components: duplicated logic, two things to keep right. Rejected.
3. Just widen the column to 720 px: cheap, but cook mode and the week still waste a laptop. Owner chose real wide layouts.

## Screen by screen (as on the canvas)
- **Shell** (`app/(app)/layout.tsx`, `components/BottomNav.tsx`): `lg:` a 232 px side menu (wordmark, the four tabs, the offline-saved line at the bottom), content beside it up to 1200 px. Below `lg` the bottom bar as today; `md` widens the column to 720 px. Full-screen pages (Add, Plan, Use it up, Sales, Cook) keep their own close/back and no menu.
- **This week**: `lg:` the seven nights in one row of seven columns (tonight outlined); under them three cards: Prep ahead, This week's nights (busy / no school / use it up), and the budget with Build shopping list. `md`: today's two-column grid, wider.
- **List**: `md:` store tabs as large pills, aisles in two columns, rows at least 56 px tall, total and send button pinned at the bottom.
- **Cook**: `lg:` ingredients to tick on the left (340 px), the step large (about 34 px type) on the right, timers as large pills, Back and Next at least 72 px tall. `md` portrait: one column, step text larger than on a phone.
- **Sheets** (`components/Sheet.tsx`): `md:` a centred dialog up to 600 px wide, dimmed page behind, Esc and a click outside close it, focus stays inside. Phones keep the bottom sheet.
- **Hover and focus**: under `@media (hover: hover)` every button, row and link gets a hover tint; every control shows the existing focus outline.

## Constraints
- Tap targets stay at least 44 px; contrast 4.5:1; no sideways scroll at any width from 360 to 1920.
- Design tokens only (`--bk-*`); the design guard test must pass.
- Allergy lines show at every width wherever they show on a phone.

## Tests
- `e2e/layout.spec.ts`: add 820×1180, 1180×820 and 1440×900 variants of the existing audit (every screen fits, 44 px taps, contrast), plus: the side menu shows at 1024+, the bottom bar below; a sheet is a centred dialog at 768+; This week shows seven columns at 1024+.
- Screenshots of the four canvas screens at their sizes in Chromium and WebKit for the owner.

## Left to the builder
Exact spacing within the canvas's look; where the offline-saved line sits on phones (unchanged).
