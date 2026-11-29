# Basket design values, round 3: the craft layer

The tokens audit 2 (`docs/design/audit-2.md`) needs, added to `app/globals.css` beside the round-2 set (`design-values.md`).
Nothing was renamed or removed: every round-2 `--bk-*` name keeps its value. Look-dependent values are set in `:root`
(Butter, light), `[data-look="dark"]` and the `auto` dark media block (Cast Iron), and the two dark blocks stay identical
(`tests/unit/tokens.test.ts`). `tests/unit/craft-tokens.test.ts` checks everything below that can be checked.

The direction: a favorite cookbook crossed with a well-kept kitchen. Photos stay the star; the craft is in the ground,
the paper edge and one or two small things that hold a print to the board. Restraint over gimmicks.

## Color (additions)

| Token | Butter | Cast Iron | Use |
|---|---|---|---|
| `tape` | `rgb(255 249 232 / .74)` rice paper | `rgb(222 206 172 / .50)` muslin | washi tape body (translucent: the photo shows through) |
| `tape-stripe` | `rgb(196 118 86 / .26)` terracotta | `rgb(176 104 70 / .38)` | the tape's diagonal print |
| `pin` | `#B04A33` | `#A5503A` | push-pin head |
| `pin-shine` | `#EDA48C` | `#D99580` | the pin's highlight |
| `pin-shade` | `#7A2E1F` | `#5E2417` | the pin's far side |
| `texture-darkest` | `#F2E3A3` | `#120F0E` | the darkest the ground texture gets (see Texture) |
| `texture-lightest` | `#F5E6A6` (= ground) | `#251D18` | the lightest the ground texture gets |

Rules
- None of these is the accent, and none carries meaning. The accent keeps its three places (main action, active tab, "Tonight").
- Tape and pins never sit behind text.

## Type: tabular figures

Already in round 2 and kept as is: `--bk-num-price` (`"tnum" 1, "kern" 1`) through `.bk-price`, which the week's budget
sentence carries on its whole section, and `tabular-nums` on the rolling total. Figtree's `tnum` survives the
next/font subset: measured on /week, `1111`, `0000` and `8888` are the same width (35.11 px at 14 px) in WebKit and
Chromium, so the rolling total never jitters. Use `.bk-price` for any column or total of numbers; prose numbers
(the week range, "feeds about 3.8") stay proportional.

## Spacing

| Token | Value | Use |
|---|---|---|
| `print-edge` | 4px | the paper edge around a printed photo (top and sides; the caption is the bottom). On the 4 px scale. In classes: `px-[var(--bk-print-edge)] pt-[var(--bk-print-edge)]`. |
| `divider-h` | 6px | the height of the hand-drawn pen line |
| `texture-size` | 160px / 320px | the tile size of the paper grain / the iron mottling |

The day stamp on a printed tile moves from 6 px to 10 px (`left-2.5 top-2.5`) so it keeps its 6 px inside the photo.

## Radius

| Token | Value | Use |
|---|---|---|
| `print-radius` / `rounded-print` | 2px | a photo inside its paper edge: prints have nearly square corners. The tile itself keeps `rounded-md`. |

## Shadow: layered ambient + contact

A print resting on a board has two shadows: a tight, dark **contact** shadow where it touches, and a soft, offset
**ambient** shadow that lifts it. Both are tinted with the warm brown in Butter and are black in Cast Iron.

| Token | Butter | Cast Iron |
|---|---|---|
| `shadow-contact` | `0 .5px 0 rgb(84 58 12/.14), 0 1px 2px rgb(84 58 12/.16)` | `0 1px 1px rgb(0 0 0/.55), 0 1px 3px rgb(0 0 0/.35)` |
| `shadow-ambient` | `0 6px 14px -6px rgb(84 58 12/.30)` | `0 8px 18px -6px rgb(0 0 0/.60)` |
| `shadow-print` / `shadow-print` utility | contact + ambient | a 5% top highlight + contact + ambient |
| `shadow-tape` | `0 1px 1px rgb(84 58 12/.20)` | `0 1px 1px rgb(0 0 0/.40)` (a `drop-shadow()`, so it follows the torn ends) |
| `shadow-pin` | `0 1px 1px …/.35, 1px 3px 3px -1px …/.35` | the same in black |

The negative spread on the ambient keeps the shadow under the tile, so two tiles 8 px apart never smudge each other.
`shadow-print` is for printed photos on the board only; never on the hero (it stays full bleed).

## Texture: paper grain and cast iron

| Token | Value |
|---|---|
| `texture-paper` | inline SVG, 160 px tile: `feTurbulence` fractal noise (0.8, 3 octaves, stitched) in warm brown `rgb(84 59 13)`, alpha capped at **1.8%** by an `feFuncA` table |
| `texture-iron` | inline SVG, 320 px tile: low-frequency rust mottling (0.011, 3 octaves) in `rgb(140 97 61)` capped at **10%**, over a fine black grain capped at **30%** |
| `texture` | `var(--bk-texture-paper)` in Butter, `var(--bk-texture-iron)` in Cast Iron |

- **Size:** 504 + 857 bytes as data URIs (1,361 bytes together, limit 10 KB). They ride in the CSS, so there is no request and they are cached with it.
- **No layout shift:** the texture is a pseudo-element layer (`position: absolute; inset: 0; z-index: -1`); nothing moves.
- **Bounds are exact:** each alpha is capped by a table, so `texture-darkest` and `texture-lightest` are the true extremes
  (the unit test recomputes them from the SVG). Paper only darkens: ground vs darkest point is **1.028:1**, the "≤3%" of the audit.
  Iron spans at most 1.15:1 between its deepest speck and its brightest mottle: visible as warm mottling, never a lighter grey.
- **Text contrast on the texture** (WCAG ratio against the worse of the two extremes; the test requires 4.5 for each):

  | Text | Butter: on darkest | Cast Iron: on lightest |
  |---|---|---|
  | ink | 13.29 | 14.20 |
  | ink-soft | 6.82 | 7.57 |
  | accent | 10.55 | 8.45 |
  | sale | 5.67 | 7.47 |
  | error | 5.79 | 8.43 |
  | price | 5.94 | 8.89 |

  Measured on the screenshots too (gutter pixels beside the board, iPhone 17 / Pixel 7 / small Android): Butter's ground
  ranges #F2E3A3–#F5E6A6 (1.028:1), Cast Iron's #120F0E–#1E1915 (at most 1.095:1), all inside the bounds.

- **How a screen opts in:** `data-ground` on the screen's root. `body:has([data-ground])` goes clear and gets the
  texture layer; `html` keeps the flat `--bk-ground`. A pinned bar (`.bk-bar`) inside it gets the same layer on top of
  its own flat ground. Text and the contrast audit therefore still read the flat ground color, and the extremes above
  bound what the texture can do to it. Only /week opts in so far.

## Tape and pin accents

| Class | What |
|---|---|
| `.bk-tape` | 64 × 18 px strip, torn (zig-zag) ends, diagonal print, 8 px over the top edge of what it holds |
| `.bk-tape-wide` | 88 × 22 px, 6 px over: the hero's strip |
| `.bk-pin` | 12 px pin head, 3 px over the top edge, highlight and cast shadow |

Placement comes from two per-element variables: `--bk-tilt` (degrees, tape only, at most ±5) and `--bk-shift` (px from
center). `lib/week/accent.ts` fixes them per weekday (pins and tape alternate through the week), so a dinner's tile is
held the same way on every load and on both phones. `components/week/BoardAccent.tsx` renders one: `aria-hidden`,
`pointer-events: none`, absolutely placed, never animated by itself (it moves only with its tile's reveal or settle).

Restraint: one strip on tonight's hero; one pin or strip on each **planned** tile; nothing on open days, cards, the
budget or the nav.

## Divider (for audit item 5, not used on /week yet)

`--bk-divider-mask` is a slightly uneven pen line (inline SVG, stretched, non-scaling 1.4 px stroke, round caps).
`.bk-divider` draws it at `--bk-divider-h` in `--bk-line-strong`; set `background` to another line token to recolor.

## Motion

Nothing new moves. Texture, tape and pins are static; the existing reveal, settle, press, photo morph and reduced-motion
rules are unchanged. The week skeleton pulses as one wrapper (`.bk-skeleton-group`, blocks are `.bk-skeleton-block`), with
the same 1.2 s `bk-skeleton` keyframes as `.bk-skeleton`, stopped under reduced motion.
