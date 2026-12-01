# Phase (c) — Plan my week

*Design for the owner's OK. No code yet. Mockups: `c-mockups.png` (one board) and 8 artboards in `canvas/project/` (numbers below match). Current look, **light only**; the redesign restyles these with everything else.*

## The test
A tired parent on Sunday, one hand free:
- One tap on **Plan my week** fills every open night with a dinner the family already likes.
- Each night says in a few words why it's there. The week's cost is on top.
- A night that doesn't suit: **Try another**. Happy: **Use this week**. Under two minutes, and nothing is saved before that tap.

## 1. Where it starts (01)

On This week, under the Dinners heading, when at least one night from today on has no dinner:

> **Plan my week**
> Fills the 4 open nights. Nothing is saved until you say so.

It is an outlined button, so "Build shopping list" stays the one green button. With every night planned, or only past nights open, the button isn't there. With one open night it reads "Fills the 1 open night."

Nights that already passed are never filled. This plans the week on screen (the app has no "next week" view yet; see the calls at the end).

## 2. The draft (02, 03)

A full screen, like Add a meal: **×** to close, the title **Plan my week**, and under it "A draft. Nothing is saved until you tap Use this week."

**The week's cost** is the app's own budget meter, counting what's planned, the staples and the draft together: "$168 of $200 · On budget". Under it: "With these 4 dinners. Fred Meyer prices today, whole packages." The amount is the same sum the shopping list will show.

**New recipes** — one row: "New recipes" with **None · 1 · 2 · 3**. It starts on 1. The phone remembers the choice.

**The seven days**, in order. Each is one of:

| Kind | What it shows |
|---|---|
| A drafted night | Day, photo, the dinner's name, **why** (one line), then who eats what and the time, and what it adds ("Adds about $13"). A **Try another** button. Marked "Draft". |
| Already planned | Day, photo, name, "Already planned". Greyed back. Never changed. |
| Leftovers night | "Leftovers" · "Ratatouille with brie, from Sunday · nothing to buy". Never changed. |
| Busy night | A drafted night with "Busy night" beside the day. Only 30 minutes or less, slow cooker, or make-ahead. |
| Left open | "Left open" and the reason in words, with **Search** (opens Add a meal for that day). |

**Why, in a few words.** The one or two strongest reasons, joined with " · ":

| Reason | Words |
|---|---|
| Verdict | "Everyone liked it" · "4 of 5 liked it" |
| A regular | "A regular" |
| Not had lately | "Not had since Oct 30" |
| Shares fresh food | "Uses the cilantro and limes from Tuesday" |
| Busy night | "25 min, for a busy night" · "Slow cooker, for a busy night" · "Made ahead, for a busy night" |
| New recipe | "New to you · ★ 4.8 from 2,140 ratings" (or "♥ 2,340 likes") |
| On sale (arrives with phase d) | "Chicken thighs are on sale" |

Mom's swap is on every night that needs it, in the same words the week uses: "Mom: black beans instead".

**Try another** swaps that night for the next best dinner and leaves the others alone. The total updates. When there's nothing else that fits: "That's everything that fits Thursday." with **Search**.

**Tap a night** for **Why this dinner (04)**: the dinner, then two short lists in words, "For it" and "Against it" (for example "Adds about $13", "Son won't eat the mushrooms"), its facts line, **Try another**, **Leave this night open**, and "Open the full recipe". No numbers except dollars and minutes.

**Use this week** — the green button at the bottom, with "Adds 4 dinners. You can change any of them after." It adds the drafted nights and goes back to This week, which shows one line for a minute: "**Added 4 dinners.**" with **Undo** (06). Undo takes off exactly those dinners, and only where they haven't been changed since.

**It never replaces a planned dinner.** If the other phone filled Wednesday while the draft was open, Wednesday is left as it is and the line says so: "Added 3 dinners. Wednesday already had one, so we left it."

**Closing** with × keeps the draft on this phone for the rest of the day. Opening Plan my week again shows it, with "Picked earlier today." and **Start over**. A night that got planned meanwhile simply drops out of the draft.

## 3. How it picks (plain logic, no AI)

**Who's in the running:** your favorites, plus any saved dinner most of you liked.

**Never picked:**
- a recipe that lists something a person is allergic to (the phase (a) match, including "often has");
- a dinner most of you disliked the last two times;
- a dinner you had in the last two weeks, or that's already on this week, unless you marked it **a regular** (a regular still shows up at most once a week);
- on a busy night, anything that isn't 30 minutes or less, slow cooker, or make-ahead. A dinner with no time saved doesn't count as quick.

**Then points, highest wins each night:**

| What | Points |
|---|---|
| Everyone who tried it liked it, last time | +30 |
| Most liked it | +20 |
| A favorite nobody has answered about yet | +12 |
| You marked it a regular | +6 |
| Each week since you last had it | +1, up to +8 |
| Each fresh food it shares with the week's other dinners (not pantry basics) | +5, up to +15 |
| Each on-sale food it uses (phase d) | +4, up to +8 |
| Each $3 it adds to the list | −1 |
| It pushes the week past the budget / past the wiggle room | −10 / −40 |
| Someone won't eat part of it and no swap or leave-out is saved | −8 a person, up to −16 |
| Same main protein as the night before or after | −100 |
| Same kind of cooking (Mexican, Italian…) as the night before or after | −60 |

The last two are big enough to act as rules: they only lose when nothing else is left for that night. Busy nights are filled first (they have the fewest choices), then the rest in order. If the week ends up past the wiggle room, the priciest drafted night is traded for its best cheaper choice, up to three times.

"What it adds" is real: the week's list is built with and without the dinner, in whole packages at Fred Meyer's price today, so a dinner that shares a bunch of cilantro costs less than it would alone.

**Main protein and kind of cooking** are read from the ingredients and the name by word lists (chicken, beef, pork, fish, eggs, tofu, beans, lentils, chickpeas…; tortillas and cumin read as Mexican, soy sauce and ginger as East Asian, and so on). Nothing is stored and nothing is asked of you. A dinner the lists can't place just skips those two rules.

**A regular** is a switch on a planned dinner's sheet (07): "**A regular** · Fine to plan every week." Off by default.

## 4. The new recipe

About one a week, unless New recipes says otherwise.
- Basket asks Spoonacular for well-liked main dishes near the kinds of cooking you favorite, drops any you've saved, any with an allergen, and any whose page can't be read, then reads the ingredients, time and steps **from the recipe's own page**. Spoonacular supplies only the title, the photo and the link.
- It goes on the night where your favorites were weakest (never a busy night unless it's quick).
- The row shows a grey placeholder for a few seconds: "Finding something new…".
- It is saved to your meals only when you tap Use this week (not as a favorite).
- **This is the only AI use:** one small call to turn that page's ingredient list into amounts (the same call Search already makes; about 0.03¢), through the spend guard.
- **At the AI cap, offline to Spoonacular, or nothing suitable:** every night comes from your favorites, with one line: "No new recipe this time. These are all from your own list." Plan my week itself never needs AI.

## 5. Every state (05, 08)

| State | What shows |
|---|---|
| Working it out | Seven grey rows for a moment (it's quick; the dinners are already on the phone). |
| Prices still coming | The meter shows the amount so far and "Getting Fred Meyer prices…". Rows show "Adds about …" as they land. |
| Some foods can't be priced | "3 foods aren't priced yet, so this is a little low." |
| No Fred Meyer store chosen | The meter uses the estimates the list uses today. Same words otherwise. |
| No favorites at all | "**Nothing to plan from yet.** Plan my week picks from your favorites. Add a few dinners you like and it will have something to work with." **Find a dinner** |
| Not enough to fill the week | Filled nights as usual; the rest "Left open · Nothing else fits without repeating." **Search** |
| Busy night, nothing quick | "Left open · Nothing quick enough in your favorites." **Search** |
| Everything left has an allergen | "Left open" as above. An allergen is never offered here. |
| Offline | The draft opens from what the phone has. **Use this week** is off: "You're offline. Your draft will keep until you're back." |
| Save failed | "That didn't save. Try again." Nothing is half-reported: the line names what was added. |
| Very long name | Wraps to two lines, then "…". The Try another button stays whole. |
| Both phones | Each phone has its own draft. The first to tap Use this week wins those nights; the second adds only what's still open and says which were left. |

## Data (migration 0011, adds only)
- `meals.is_regular boolean not null default false`. That is all.
- The draft lives on the phone (the same 7-day local draft store Add a meal uses). No table.
- **Not in this phase, on purpose:** `meals.cuisine` and `meals.main_protein` (read from words instead), and `store_basket_prices` with its weekly collection (moved to phase d as migration 0013; see question 1).

## What it needs from the other phases
- **Phase (a):** verdicts (`latestAnswer`, `isRetired`, `lastHad`, dinner dates), the allergy and won't-eat match (`findFlags`), meal facts (time, method, make-ahead), person changes.
- **Phase (b)** (read from b's design of 7:31 PM; b's plan wasn't written yet, so the builder checks the names against it):
  - Busy nights are `households.busy_days` (every week) **plus** `weeks.busy_days` (this week only). Plan my week needs the union as a list of days, from b's `lib/domain/busy.ts`.
  - "Quick" is b's one rule, used unchanged: 30 minutes or less, or slow cooker, or marked make-ahead (or the title says make-ahead, overnight or freezer). No time saved means not quick.
  - A leftovers night is a `week_meals` row with `leftover_of` set (and zero servings). That night is taken, shows as "Leftovers" / "Ratatouille with brie, from Sunday", adds nothing to the list, and does not count as "had" for the two-week rule or for the protein rule on the nights beside it.
  - A doubled cooking night keeps its doubled servings in every cost Plan my week works out.
  - The scorer takes "busy nights" and "taken nights" as plain inputs, so only one wiring task waits for b.

## Built from what exists
`BudgetMeter`, `MealThumb`, `Sheet`, `pillButton`/`primaryButton`, `stickyBottom`, the segmented control from search, `dayNote`, `buildList` and `recommend` for cost, the overlap matcher from "Fits this week", `lib/drafts`. New, each small: `PlanScreen`, `PlanNight`, `WhySheet`, `NewRecipesControl`, `usePlanDraft`; pure logic in `lib/domain/plan.ts` and `lib/domain/variety.ts`.

## Checks done on the mockups
Rendered in WebKit (402×874 @3x) and Chromium (412×915 @2.625x) side by side, then both again with the frame at 360 px; every artboard viewed. Measured: lowest text contrast 4.62:1 (the existing "On budget" pill); every button, link, radio, switch and input at least 44 px in both directions; no text under 11 px; nothing runs off the side at 402, 412 or 360 px; no sheet content clipped. All 8 boards pass in both browsers (`checks.txt`).

## Judgment calls made for you (and the cost if wrong)
| Call | If it's wrong |
|---|---|
| Plans the week on screen only; no "next week" yet. | Planning on Saturday for next week isn't possible until a next-week view exists (it would help Repeat too). A small separate job. |
| Protein and kind of cooking come from word lists, with no saved tag and no AI. | Two similar dinners land side by side now and then. Try another fixes it; a saved tag can be added later. |
| The variety rules are very large penalties, not hard bans. | With few favorites you may still see chicken twice running, rather than an empty night. |
| Past open nights are never filled. | None; you can add them by hand. |
| "Last two weeks" counts 14 days back from today, plus this week. | A dinner you love waits a little longer; mark it a regular. |
| A regular is set on the dinner's sheet only. | One extra tap to find it. Easy to add to Favorites rows later. |
| The new recipe is not saved as a favorite. | One tap to keep it after you've tried it; the verdict card asks anyway. |
| One draft per phone, kept for the day. | A draft made on one phone isn't on the other. Sharing it would need a table. |
| Prices come from the same cached Fred Meyer lookups as the list (the household's 400 a day). | A first-ever draft may show "Getting prices…" for a few seconds. |
| Plan my week doesn't propose "cook double" on its own. | You still add leftovers by hand (phase b). Could be a later reason: "Cook double: Thursday is busy". |
| Undo shows for one minute. | After that, dinners come off one at a time. |
