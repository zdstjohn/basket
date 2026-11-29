# Audit 2 — the craft layer (2026-11-29)

The 2026-11-28 premium pass (live 2026-11-29 09:00) already delivers: Butter Pinboard (light) and Cast Iron Supper (dark) with Light / Dark / Match my phone; the week as a two-column pinboard with tonight's hero photo; Gloock (editorial serif) + Figtree (sans) on a fixed type scale; 8 pt spacing tokens; 44 px targets; safe-area insets; photo morph from tile to dinner sheet and recipe page; strike-through check-off with haptic where supported; staggered week reveal; palette-tinted skeletons; blur-up photos with 636 px Spoonacular previews; styled letter fallback for missing photos; reduced motion everywhere; AA contrast measured in both looks.

What the owner's brief asks for that is **not** there yet — the ten changes with the most impact, in order:

1. **Paper and iron grounds.** Light: a faint paper grain on the page ground (tiny tiled noise, ≤3% contrast, one image, cached). Dark: a warm cast-iron mottling, not a lighter grey. Text never sits on the texture directly at lower contrast.
2. **Printed photos on the week board.** Tiles read as printed snapshots tucked onto the board: a thin paper border in light, a soft layered shadow (two shadows, ambient + contact), never on the hero (the hero stays full-bleed).
3. **Pinned and taped accents (restraint).** One washi-tape strip on tonight's hero, and a pin or tape on the "planned" tiles only — not on every element. Deterministic per day, so it doesn't jump between loads. Decorative: `aria-hidden`, no layout shift.
4. **Tabular numbers.** Prices, quantities, totals, the budget sentence and rolling digits use tabular figures so columns line up and nothing jitters while rolling.
5. **Hand-drawn dividers.** A single SVG pen-line (slightly uneven) replaces the hairlines between list sections, recipe sections and Household groups.
6. **Recipe-card corners.** The dinner sheet and recipe page read as an index card: rounded paper corners, a faint ruled header line, the title in the serif.
7. **Charming empty states.** Small line illustrations in the icon stroke (1.75 px, round caps) for: an empty day ("Nothing planned yet"), an empty list, no favorites, offline, search with no results. Short warm copy; the action stays a real button.
8. **Section icons in the same stroke.** Small food icons for the list's sections (meat, beans and tofu, produce, dairy and eggs, bakery, frozen, pantry) drawn to Lucide's grid and stroke so they sit with the existing icons.
9. **Skeletons that match the grounds.** Skeleton blocks pick up the paper/iron tone and the printed-photo border, so loading looks like the board, not grey bars.
10. **A measured speed check.** Lighthouse (mobile, throttled) and the JS/CSS bundle sizes before and after; textures must add < 10 KB and no layout shift.

Not in scope: cook mode (the app has no cook mode screen; adding one would be a feature change). No new features, no data changes, no animation library.
