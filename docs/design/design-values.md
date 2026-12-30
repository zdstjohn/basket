# Basket design values: Full Page (0.15.0, matched to the approved screens in 0.15.2)

The live values are in `app/globals.css`: raw values are `--bk-*`, and the `@theme inline` block turns them into Tailwind utilities. Components use the utilities and never a hex value. `tests/unit/design-guard.test.ts` enforces the scales. `tokens.css` beside this file is the round 2 original, kept for its notes on motion.

## The look
- A cookbook page. Tonight's dinner fills the top of the screen, edge to edge, and everything under it is type on the page: hairlines, not cards.
- One filled button on a screen: its main action. The others are outlined, soft, or underlined words.
- A dinner with no photo (or one under 480 px wide) is its name in big letters on the accent, never a grey box or a blurry picture.
- Names of dishes are never cut short.
- On iPad landscape and laptops the screen is two pages of an open book: the photo and the dinner's name on the left, everything else on the right, and the menu is words along the top.

## Look: light, dark, or match my phone
- `<html data-look="light | dark | auto">`. Light is Butter and plum, dark is Plum and gold.
- The choice is kept on the phone and set before first paint. Nothing but color changes between them.

## Left or right handed
- `<html data-hand="right | left">`, kept on the phone and set before first paint (`lib/hand.ts`). Right until someone chooses in Household, This phone.
- Over the photo on a dinner's page and a family recipe's, Back is on that hand's side and Save on the other (`.bk-hands`). Back stays first for the keyboard and screen readers.

## Color
| Token | Butter and plum | Plum and gold | Use |
|---|---|---|---|
| `ground` | #F5E6A6 | #221A1E | the page |
| `surface` | #FFF7D6 | #33272C | search boxes, soft buttons, notices |
| `raised` | #FFFBE8 | #3E3036 | things that float: menus, toast, small sheets |
| `sunk` | #EBD88F | #1A1317 | wells, the space behind a loading photo |
| `ink` | #2B1422 | #F6EBCB | text |
| `ink-soft` | #62414F | #C4B09F | secondary text |
| `line` | #DCC98A | #43353A | hairlines |
| `line-strong` | #8C6E6A | #94807C | the edge of an input |
| `accent` | #4C1D3A | #F0C24B | the main action, the chosen tab, the marker on tonight, the allergy notice |
| `on-accent` | #F5E6A6 | #2B1422 | words on the accent |
| `sale` | #9A3412 | #FF9070 | sale prices, money past the budget |
| `error` | #A8123A | #FF9DAE | errors |
| `price` | #275E36 | #A6C97C | a real shelf price |
| `on-photo` | #FFF7D6 | #F6EBCB | words over a photo |

Rules
- Color never carries the meaning alone: always a word or an icon with it.
- No plain grey, white or black. Mix a new neutral from `ground` and `ink`.

### Contrast (WCAG ratio; every text pair must be 4.5 or more)
### Butter and plum

| Text | On | Ratio |
|---|---|---|
| ink #2B1422 | ground #F5E6A6 | 13.67 |
| ink #2B1422 | surface #FFF7D6 | 15.93 |
| ink #2B1422 | raised #FFFBE8 | 16.49 |
| ink #2B1422 | sunk #EBD88F | 12.03 |
| ink-soft #62414F | ground #F5E6A6 | 7.01 |
| ink-soft #62414F | surface #FFF7D6 | 8.18 |
| ink-soft #62414F | raised #FFFBE8 | 8.46 |
| ink-soft #62414F | sunk #EBD88F | 6.18 |
| on-accent #F5E6A6 | accent #4C1D3A | 10.85 |
| on-accent #F5E6A6 | accent-press #3A152C | 12.66 |
| accent #4C1D3A | ground #F5E6A6 | 10.85 |
| accent #4C1D3A | surface #FFF7D6 | 12.65 |
| sale #9A3412 | ground #F5E6A6 | 5.83 |
| sale #9A3412 | surface #FFF7D6 | 6.79 |
| sale #9A3412 | sale-tint #FBE3C8 | 5.89 |
| error #A8123A | ground #F5E6A6 | 5.96 |
| error #A8123A | surface #FFF7D6 | 6.94 |
| error #A8123A | error-tint #FBDDDD | 5.86 |
| price #275E36 | ground #F5E6A6 | 6.11 |
| price #275E36 | surface #FFF7D6 | 7.13 |

### Plum and gold

| Text | On | Ratio |
|---|---|---|
| ink #F6EBCB | ground #221A1E | 14.31 |
| ink #F6EBCB | surface #33272C | 12.04 |
| ink #F6EBCB | raised #3E3036 | 10.51 |
| ink #F6EBCB | sunk #1A1317 | 15.37 |
| ink-soft #C4B09F | ground #221A1E | 8.15 |
| ink-soft #C4B09F | surface #33272C | 6.85 |
| ink-soft #C4B09F | raised #3E3036 | 5.98 |
| ink-soft #C4B09F | sunk #1A1317 | 8.75 |
| on-accent #2B1422 | accent #F0C24B | 10.22 |
| on-accent #2B1422 | accent-press #D9AC36 | 8.08 |
| accent #F0C24B | ground #221A1E | 10.14 |
| accent #F0C24B | surface #33272C | 8.53 |
| sale #FF9070 | ground #221A1E | 7.68 |
| sale #FF9070 | surface #33272C | 6.46 |
| sale #FF9070 | sale-tint #3F241F | 6.39 |
| error #FF9DAE | ground #221A1E | 8.66 |
| error #FF9DAE | surface #33272C | 7.28 |
| error #FF9DAE | error-tint #43202B | 7.22 |
| price #A6C97C | ground #221A1E | 9.13 |
| price #A6C97C | surface #33272C | 7.68 |

## Type
Libre Caslon Condensed 500 (`font-display`) for dish names, headings and the big numbers. Schibsted Grotesk for the rest.

| Token | Size / line | Use |
|---|---|---|
| `text-masthead` | 38 / 41 | This week and Next week, side by side on a laptop |
| `text-week` | 25 / 27 | This week and Next week on a phone, and on the list |
| `text-numeral` | 84 / 76 | the step number while cooking |
| `text-picked` | 60 / 60 | the dinner a kid has just picked, on the accent; `text-picked-wide` (72 to 104) on a laptop |
| `text-turn` | 56 / 60 | whose turn it is to pick, on a laptop |
| `text-tonight` | 47 / 50 | tonight's dinner, under its photo. A name over 30 letters is set in `text-question`, over 38 in `text-masthead` |
| `text-display` | 44 / 48 | a dinner's own page, a screen's own title |
| `text-question` | 42 / 44 | a title that is a sentence, its lines balanced |
| `text-clock` | 46 / 48 | a running timer |
| `text-lead` | 36 / 39 | the dish that leads Favorites |
| `text-step` | 35 / 42 | a cooking step |
| `text-title` | 27 / 32 | section headings, sheet titles |
| `text-dish-plan` | 24 / 26 | a dish in Plan my week |
| `text-dish-row` | 23 / 25 | a dish in a Favorites row |
| `text-dish` | 22 / 25 | a dish in the week's list, a search result |
| `text-dish-card` | 21 / 23 | a dish under its photo |
| `text-item` | 17 / 24, 600 | the main action, a thing to buy, a line on Household |
| `text-day` | 16 / 22, 500 | the day column on a laptop |
| `text-meta` | 14 / 20 | the line under a dish |
| `text-nav` | 12 / 17, 600 | the bottom bar |
| `text-heading`, `text-body`, `text-small`, `text-label` | see `globals.css` | reading text, buttons, notes |

- Sentence case everywhere. Inputs are `text-body` (16 px) so iOS does not zoom on focus.
- Prices line up on the right with `.bk-price`. Quantities use real fractions through `.bk-qty`.
- Curly quotes and apostrophes in all copy; en dash in ranges.

## Spacing
- One scale: 2, 4, 8, 12, 16, 24, 32, 48, 64 px (Tailwind `0.5, 1, 2, 3, 4, 6, 8, 12, 16`). No other values in components.
- The approved screens use a few distances between two steps. Each has a name in `globals.css` and is used through it: `--bk-tab-gap` 20, `--bk-card-gap` 18, `--bk-photo-gap` 14, `--bk-strip-gap` 7, `--bk-strip-label` 5, `--bk-check-hang` 9.
- Screen gutter 16, and 40 on a laptop. 
- Between sections 24 or 32; a section title sits 8 above its content.
- Touch targets 44 minimum (`--bk-tap`), 46 for an outlined button, 52 for the main action (`--bk-tap-main`), 8 between neighbors.
- Align to what the eye sees: text edges line up with photo edges at the gutter; a trailing chevron hangs 4 px into the gutter so its stroke, not its box, meets the edge.

## Corners
| Token | Radius | Element's shorter side |
|---|---|---|
| `rounded-xs` | 2 | under 28: checkboxes, day stamps |
| `rounded-sm` | 4 | 28–56: thumbs, inputs, packshot tiles |
| `rounded-md` | 6 | 56–200: buttons, photo tiles |
| `rounded-lg` | 10 | over 200: a hero inside a gutter, sheets (top corners only) |

A full-bleed photo has no radius. Nested corners: inner radius = outer radius − the padding between them, never below 0. `rounded-full` only for avatars and the switch thumb.

## Light and depth
- One light, straight above. Shadows fall down only: no glows, no side offsets.
- A shadow is allowed only on something that floats over other content: `shadow-1` a tile lifted by a long press, the toast; `shadow-2` sheets and menus; `shadow-3` a tile being dragged.
- Things on the page (tiles, buttons, the nav, the build-list bar) get no shadow. They separate by `surface` against `ground`, or a `line` hairline.
- Light shadows are tinted warm brown (the shade butter casts), in two or three layers. Dark shadows are black and stronger, plus a 1 px inner top highlight, because a shadow alone barely reads on a dark page; floating things also step up to `raised`.

## Photos
- **Never larger than it is.** On the left page of a laptop the photo keeps a food photo's shape (3:2) across the top, at most 58% of the height. One under 900 px wide is set in from the edges and is no wider than its own pixels, and the words under it line up with it (`lib/photos/plate.ts`). It is never stretched to the height of the screen: that drew a 636 px photo at up to 2.75 times its size.
- **The recipe page's own photo first.** Spoonacular's copies are 636 px wide at best. A dinner saved with one gets its own page's photo when that is wider (`/api/meals/photo`, once per device).
- **Crops:** the cover (tonight, a dinner's page, cook mode) fills its space; tile 8:5 (search, favorites); thumb (rows). Nothing else.
- **Treatment:** `.bk-photo` on every recipe photo. Light: a touch more saturation and contrast and 6% sepia to pull different sites toward one warm set. Dark: the same, 10% darker, so white plates don't glare.
- **Loading:** store a tiny preview (16 px wide, or one average color) with each meal. Show it scaled up with `--bk-photo-blur` over `sunk`, then crossfade the real photo in over `--bk-dur-base`.
- **Fallback:** no photo, a photo that fails to load, or one under `--bk-photo-min-tile` (300 px): the first letter of the dish in the display face on the accent. Under `--bk-photo-min-hero` (480 px) a cover shows the name in big letters instead.
- **Store product shots:** `.bk-packshot`, a `packshot`-colored tile with the image inset 12% and blended with multiply, so a white background takes the tile's color. The tile stays light in Dark (multiply needs a light base); `rounded-sm`.
- Always show the credit where the photo is large: "Photo: Foodista" in `text-label`.
- No illustrated or generated food, ever.

## Icons
- **Lucide** (`lucide-react`), and nothing else. Stroke 1.75, round caps and joins, `currentColor`.
- Sizes: 18 inside buttons and rows, 22 in the tab bar, 24 standalone. 16 after a text link, 20 in the week strip and Household, 26 for Back. Warnings use stroke 2, a check mark 2.5.
- Tabs: `calendar` (This week), `bookmark` (Favorites), `list-checks` (List), `users` (Household). Others in use: `history` (repeat a past week), `plus`, `chevron-right`, `search`, `x`, `check`, `tag` (sale), `wifi-off`, `triangle-alert`.
- No filled icons. A saved favorite is shown by the `bookmark` in `accent`, not by a fill. No emoji.

## States
| State | Design |
|---|---|
| Pressed | `.bk-press`: scale to 0.97 (0.94 for icon-only buttons) over 120 ms, back on release with `ease-snap`. Filled accent buttons also switch to `accent-press`. It starts on pointer-down, so it never waits for the tap to finish. |
| Focus (keyboard) | 2 px `accent` outline, 2 px offset. |
| Disabled | 45% opacity, no press effect; say why nearby in `text-small`. |
| Loading | Photo: blurred preview (above). Text rows: `sunk` bars at the text's own line height, fading 60% ↔ 100% over 1.2 s; under reduced motion they hold still. Buttons keep their label and width and show "Building…". |
| Empty | One sentence and one action, on the ground, no illustration. Open day: dashed `line-strong` tile, day stamp, "+ Add dinner". Favorites: "Nothing saved yet. Meals you keep will wait here." with "Find a dinner". List: "Your list is clear." with "Plan this week". |
| Error | `error-tint` banner at the top of the affected area, `triangle-alert` icon, what happened and one action ("Couldn’t save. Try again."). Field errors sit under the field in `error`. Never a red full-screen. |
| Offline | A `sunk` strip under the title: `wifi-off` icon, "Offline. Showing your last list." Checkboxes still work; the strip changes to "Back online. Saved." for 2 s and leaves. |
| Very long names | A dish name wraps in full. Food names on the list clamp to 2 lines. Prices never wrap or shrink: the name gives way. |
| Over budget | Still a sentence, no red. Within wiggle room: "$212 of $200. $12 into the wiggle room." in `ink`. Past it: "$236 of $200. $11 past the wiggle room." with the amount in `sale` and a quiet "See what costs most" link. |

## Edges
- **Safe areas.** Use `--bk-safe-top/-bottom/-left/-right`; each is the larger of the device inset and a floor. On iPhone 17 the top inset is about 59–62 px (Dynamic Island) and the bottom 34 px (home indicator); on a Pixel 7 with gesture navigation the top is about 24–32 px and the bottom 16–24 px; with three-button navigation the bottom inset is 0 and the 8 px floor applies. Keep `viewportFit: "cover"`.
- Put the top inset on the screen header and the bottom inset inside the tab bar's padding (so the bar's `surface` color runs to the bottom edge). Today the insets are on `body`, which leaves a strip of ground color under the tab bar.
- The build-list bar sits directly above the tab bar; scrolling content gets bottom padding equal to both.
- **theme-color:** `#F5E6A6` (light) and `#221A1E` (dark). Emit two `<meta name="theme-color">` tags with `media="(prefers-color-scheme: …)"` for `auto`, and set the tag from script when the person picks Light or Dark. Tab bar color differs from `ground`, so on Android also set the navigation bar color through the manifest `background_color` only; do not try to match the tab bar.
- **App icon:** a butter `#F5E6A6` square with a Gloock (its old face, kept) capital "B" in radicchio `#4C1D3A`, optically centered, filling about 56% of the height; maskable version keeps the letter inside the middle 60%. No basket drawing, no gradient. A dark variant (cast iron ground, turmeric letter) for the iOS dark icon slot.
- **Splash:** the ground color of the person's mode with the same "B", nothing else; it hands off to the week's staggered reveal. Needs a web manifest (`name`, `short_name` "Basket", `display: standalone`, `background_color` `#F5E6A6`, `theme_color`), which the app does not have yet.
- Not designed in this round: the icon and splash as image files.

## Motion
**Language.** Three durations: `fast` 120 ms (press, color), `base` 240 ms (fades, enters, exits), `slow` 400 ms (sheets, a photo growing into its page). Two springs, written as CSS `linear()` so they run on the compositor without a library:
- `ease-snap`: stiffness 600, damping 48, mass 1; 370 ms; no overshoot. Default for anything that moves: sheets, reordering, press release.
- `ease-settle`: stiffness 230, damping 22, mass 1; 560 ms; one soft overshoot of 3.6%. Only for the signature moments, and for a dinner landing in its day.
- `ease-out` (`cubic-bezier(.2,.8,.2,1)`) for opacity and color.

Rules
- Animate only `transform` and `opacity` (plus `clip-path` for the strike). Nothing animates layout.
- Nothing blocks a tap: animations are interruptible and the element is live from its first frame.
- Nothing over 400 ms except the three signature moments and the seven moments below.
- Week open: tiles fade up 8 px with a 40 ms stagger (hero first, then reading order, at most 8 steps, about 560 ms in all). On open only; never on scroll or on return from a sheet.
- Continuity: a dinner on the week opens out of its small photo and closes back into it as one solid card ("One card" below). A found recipe's photo grows into its page with the View Transitions API and a shared `view-transition-name`, `slow` + `ease-snap`. Sheets track the finger 1:1, and release with `ease-snap`; a flick faster than 0.5 px/ms or a drag past 30% dismisses. Reordered tiles slide aside with `ease-snap`.
- Haptics: `navigator.vibrate(8)` where it exists (Android) at the moments marked below; iOS Safari has no web haptics, so nothing there.
- **Reduced motion:** `tokens.css` swaps every spring for a 120 ms linear fade, sets the stagger to 0, the press scale to 1 and `--bk-move` to 0 (multiply every travel distance by it). Position changes become crossfades.

### Signature 1: a meal settles into its day (560 ms)
| Time | What happens |
|---|---|
| 0 ms | Sheet starts closing (`slow`, `ease-snap`). The open-day tile's dashed border fades out over `fast`. |
| 0–560 ms | The new tile enters from 12 px above at scale 1.04 with `shadow-1`, moving to rest with `ease-settle` (it dips about 4% past its place and returns). |
| 0–240 ms | The tile's opacity 0 → 1 (`ease-out`); its photo crossfades from the blurred preview. |
| ~150 ms | Haptic tick as it first reaches its place. Tiles below slide down with `ease-snap`. |
| 300–560 ms | `shadow-1` fades to none: it has landed. |
| Reduced motion | The tile fades in in place over 120 ms; neighbors jump. |

### Signature 2: the strike-through draws as the item eases down (about 670 ms)
| Time | What happens |
|---|---|
| 0 ms | Tap. Checkbox presses (`fast`); haptic tick. |
| 0–120 ms | The check mark draws inside the box (stroke-dashoffset). |
| 60–300 ms | A 1.5 px line in `ink-soft` draws left to right across the name (`clip-path` inset from the right, `base`, `ease-out`), the width of the text, not the row. The name fades to `ink-soft`. |
| 300–670 ms | The row slides down to the "Got it" group with `ease-snap` (370 ms) while the rows it passes slide up one place. |
| Any time | Tapping again reverses from where it is. |
| Reduced motion | Check and line appear with a 120 ms fade; the row crossfades to its new place. |

### Signature 3: the budget total rolls (560 ms)
| Time | What happens |
|---|---|
| 0 ms | The cart changes. Only digits that change move; "$", "of $200" and unchanged digits hold still. Tabular figures keep widths fixed. |
| 0–560 ms | Each changing digit is a column: the old digit rolls out and the new one in (up when the total rises, down when it falls) with `ease-settle`, staggered 30 ms from the right-most digit. |
| 120–360 ms | The "left" sentence crossfades to its new wording (`base`). |
| End | If the total crosses the budget, the over-budget sentence replaces it with the same crossfade. No color flash, no shake. |
| Accessibility | The total is one `aria-live="polite"` text node updated once at the start; the rolling digits are `aria-hidden`. |
| Reduced motion | The number crossfades over 120 ms. |

Recordings of these three do not exist yet: they need the running app (brief step 3).

### Seven moments (Dec 2026)
**The page holds still like a cookbook. Photos move inside their frames, words rise off their line, hairlines draw, and only food travels.** No screen or section fades and slides up as a whole. The code is in `lib/motion/` (`moves.ts` has the shared moves).

| Moment | What happens |
|---|---|
| Opening a dinner | The page opens out of its small photo and closes back into it; on a phone the name travels up with it and the page can be pulled back down (120 px or a flick). What you need writes itself, a line at a time. |
| Turning to the other week | The new photo slides over the old one, which moves a third as far and dims. The seven small photos follow, 28 ms apart. A finger can turn it by the big photo (30% or a flick). |
| Plan my week | Each open night leafs past up to three of the week's own photos, slower each time, and stops on its dinner; nights land 120 ms apart. *Use this week* carries the photos to their days. |
| Build shopping list | The week's small photos hop into the List tab while the list writes itself, aisle by aisle. |
| Crossing off | Signature 2, then: an aisle that is finished leaves over the top of its line, and the last tick brings "That's everything." with the week's dinners. |
| Cooking | The step's words turn over a line at a time and the photo is held somewhere else. A running timer is a pot whose level simmers down, and boils over when it is done. |
| Favorites | A dinner that is added hops to the Week tab, and its plus draws itself into a check for 1.8 s. |

One card (`lib/motion/page-card.ts`)
- **Two pages are never drawn through each other.** A dinner's page is solid paper with its photo at the top, from the first frame to the last. Inside its edges is the page, outside is the week.
- There is one photo on the way, never the small and the large one faded together.
- On a phone the week clears to bare paper (150 ms) before the page's words begin (130 ms). On an iPad or a laptop the words wait until the card is all but there (260 ms).
- Closing: the words are gone at once, the paper is in after 250 ms and the photo lands after 370 ms. Close, Back, Escape and a pull all go this way. Closed halfway, it turns round from where it is.

What keeps them cheap
- Script animates `transform` and `opacity` only (and the stroke of an icon being drawn). The list's rows are never moved to be written: a slip of the page's own color draws back over each.
- **Read, then write.** Everything a moment needs to measure is measured before it changes anything (`riseAll`, `writeAll`, `turnWords`), so the page is laid out once, however many words move.
- An element never has a CSS transition and a CSS animation on `transform` together: the browser then runs both on the page's own thread, for as long as either lasts. The timer's level cost four times as much that way.
- An icon is never moved by itself inside its SVG; the link around it is.
- Only what is on screen moves, and at most 12 list lines on a phone (26 on an iPad or a laptop).
- No photo is fetched for an animation. The one exception is the other week, read once this week has been quiet for 1.2 s; never on data saver or offline.
- Whatever a moment adds to the page is `aria-hidden`, takes no taps and is gone when it ends.
- **Reduced motion:** none of the seven adds anything or moves anything; the page simply changes.

### Going from screen to screen (Dec 2026)
The screen you leave slides off like a turned leaf (460 ms, 280 ms between two tabs, `ease-snap`) and the new one is already lying under it, whole and still. Onward (a tab to the right, a screen opened from this one) goes to the left; back goes to the right. The bottom bar stays put. The code is in `lib/motion/page-turn.ts` and `components/PageTurn.tsx`.

- The leaf is the old screen's own elements, so nothing is drawn twice and nothing is photographed. It is `aria-hidden`, `inert`, has no ids or test ids, and is gone when it ends.
- A screen still fetching its words gets up to 200 ms under the old one, so what is uncovered is the page and not its grey lines. `data-waiting` marks what is fetching; only what is on the screen counts, not a section further down.
- Where photos already travel to the next screen (building the list, *Use this week*), the leaf only fades (180 ms).
- Week, Favorites and List show what they last showed at once and read again behind it (`lib/kept.ts`); any change made on this device drops what was kept.
- **A tap on a tab never waits for the server.** All four are fetched ahead of the tap (`prefetch` on the links) and Favorites' dinners are read while another tab is open. They are fetched again when the household or its people change, here or on another phone (`components/TabsReady.tsx`), by an action and never `router.refresh()`, which loads the whole page again when its request is lost. A tab's page may carry nothing else that goes stale.
- A tap that waits over 300 ms for its screen draws a 2 px line along the top.
- Reduced motion: the next screen is simply there.

### Nothing shifts
- **A moving word is a copy laid over the text.** The text itself is never split into pieces: pieces break differently at hyphens and lose kerning, so the lines jumped when they came and went.
- A name travels between two places only when its line breaks are the same in both.
- What is still loading keeps the room it will need: the total's two lines, the count on a store's tab, the note above a button.
- A rolling digit takes the new digit's width from the start.
- On a laptop the list is two columns, each its own length, cut where they come out closest; ticking never moves an aisle to the other one.

## Large text, small windows and the keyboard (Dec 2026)
Checked with the text at twice its size on a 412 px phone, at 320 px wide, and on a phone held sideways.

- **Words on the left, their action on the right** (`.bk-split`): the words keep at least 7rem. When large text leaves less, the action drops under them. A name is never squeezed to a letter a line.
- **A choice of a few** (`Segmented`) stands side by side while its words fit and one under the other when they don't (`.bk-seg`, measured on its own box, not the screen).
- **Dinners as cards** (`cardColumns`): two across, one when a card would be narrower than 8rem.
- **Pinned bars let go** (`--bk-unpin`) when the screen is under 18rem wide or 30rem high in the reader's own text size. They would cover half of it. The four tabs stay.
- **The largest words** (display, tonight, question, lead, step) stop growing at 14 to 15% of the screen's width, so a long word is never broken. At the usual text size nothing changes.
- **A name on a plum cover** is held by the cover's height as well as its width (`coverFont`), and starts at the page's own margin.
- **Product names** are written in full wherever one is being chosen or checked: the item's sheet, Swap, Review. Only the list's own rows keep them to one line.
- **Keyboard**: the first stop is "Skip to the page". What has focus is scrolled clear of the pinned bar (`scroll-padding-bottom`).
- **Increase contrast**: soft words take the ink color and hairlines the strong line. **Contrast themes** on Windows: buttons get an outline, the chosen one is filled, and only the current tab keeps its line.

## The first screen (Dec 2026)
- On a phone, Week and Favorites arrive with their words and photo links in the page (`lib/first-server.ts`), so dinners show before any script runs. The server waits at most 700 ms for them, then sends the page without.
- That is for opening the app only. Moving between tabs uses what the phone already has.
- The four tabs, Cook and Review never load zod: `tests/unit/browser-weight.test.ts` fails if one does.

## Food says the right thing (Dec 2026)
- **The product is the food.** A store's product is matched by its aisle as well as its words (`lib/domain/food-match.ts`): an oil for the car, crackers with basil or a jar for fresh peppers is never chosen for you. No product is better than a wrong one. The others stay in Swap.
- **Amounts read as a cook would say them**, in fractions and the largest sensible measure (*1 cup*, not *15.2 tbsp*), the same on the list, the dinner and the store's line (`shownNeed`).
- **Say what changes the choice**, where it is made: out of stock, sold by the pound (*about*), the regular price beside a sale, the price per unit, and which dinners need it.
- **Vegetarian means the whole pot.** Chicken broth, Worcestershire, fish sauce, lard and gelatin are meat or fish (`lib/domain/hidden-meat.ts`): such a dinner is never tagged Vegetarian, and it says what to use instead (*Mom: use vegetable broth*).
- **A time includes the waiting.** Dough that rises and slow cookers count, even when the recipe's page leaves them out (`lib/recipes/step-times.ts`).
- **An allergy is said in words** on the row, the item's sheet, Swap and Review. It comes from the product's name only, so it never says that something is safe.
