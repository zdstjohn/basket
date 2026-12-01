# Phase (e) — Use it up

*Design for the owner's OK. No code yet. Mockups: `e-mockups.png` (one board) and 6 artboards in `canvas/project/` (numbers below match). Current look, **light only**; the redesign restyles these with everything else.*

## The test
A parent looking in the fridge, one hand on the door:
- "The zucchini and peppers won't last." → tap them from **recent lists**, or type them. Two taps.
- The dinners that use the most of them are right there, each saying what it uses. **+** puts one on the next open night.
- Those foods stop showing as things to buy this week.

It is not a pantry. It holds a few foods, for this week only, and forgets them when the week ends.

## 1. Where it starts (01)

Under the week's dinners, beside phase (b)'s busy-nights line, one line:

> Something about to go bad? **Use it up**

Once there are foods: "Using up: zucchini, bell peppers, brie" with **Change**. More than three: "Using up: zucchini, bell peppers and 3 more".

## 2. The screen (02, 03)

A full screen with a back arrow, titled **Use it up**.

**What's about to go bad?**
- The foods you've added, as chips with ×.
- "Add a food" box and **Add**. Up to 12 foods; each saves as it's added. Both phones share the one list.
- **From your recent lists** — up to eight fresh foods (produce, dairy, meat, fish, bread) from this week's and last week's dinners, as taps. A tapped one moves up into the chips.
- Under the chips, once there's at least one: "For this week these count as “I have it” on your list, so you won't buy them again."

**Dinners that use them** — your saved dinners, most foods used first (ties: the ones you liked best). Each row is a Favorites row (photo, name, verdict line, phase (a)'s won't-eat and allergy lines) with one green line: "**Uses 3:** zucchini, bell peppers, brie".
- **+** puts the dinner on the **next open night** from today, because the food won't wait, and says "Added Ratatouille with brie to Thursday." A recipe with an allergen opens phase (a)'s warning first, exactly as Favorites does.
- Dinners that use none of the foods aren't listed.
- At the bottom: **Search recipes with these** opens Add a meal for the next open night with the foods typed in the search box. You tap Search; nothing is searched (or paid for) until then.

**Matching, two ways on purpose:**
- *Finding dinners* is generous: the same word matching as "Fits this week". "Chicken" finds chicken thighs; "peppers" finds bell peppers.
- *Not buying* is strict: a list row counts as "I have it" only when it is that food ("spinach" covers "baby spinach" and "fresh spinach"; "cheese" does **not** cover feta; "chicken" does **not** cover chicken thighs). When in doubt it stays on the list.

## 3. On the shopping list (04)

A matching food moves to "Skipped, you have them", with "· using it up" after its amount, the way "· always have" shows today. The budget drops by what it would have cost.

Open the row and tap **I need it**: it goes back on the list to buy and comes off Use it up, with the line "Zucchini is back on the list and off Use it up." (If you've only half of what a recipe needs, this is the one tap.)

## 4. In search and in Plan my week (06)

- Search cards for any night gain a line when they use one of the foods: "**Uses up:** zucchini, brie". The "Fits this week" order counts those first.
- Plan my week gives a dinner +8 for each use-it-up food, up to +16, and says so: "Uses up the zucchini". Its cost already drops, because the list no longer buys those foods.

## 5. Every state (05)

| State | What shows |
|---|---|
| Nothing added yet | The add box, the recent-lists taps, and "Add what won't last, and we'll find dinners that use it." No dinners list. |
| No recent lists | The "From your recent lists" heading isn't there. |
| No saved dinner uses them | "None of your saved dinners use zucchini or brie." and **Search recipes with these**. |
| Every night has a dinner | **+** is off. "Every night this week has a dinner. Take one off to make room." |
| Twelve foods | The add box is off: "That's 12. Take one off to add another." |
| Typed twice, or empty | Nothing happens for empty. A repeat: "That's already here." |
| Loading | Three grey rows under each heading. |
| Offline | Chips and dinners show from what the phone has; adding and + are off: "You're offline. Connect to change this." |
| Failed save | "That didn't save. Try again." The chip isn't shown as added. |
| Very long food name | The chip wraps inside the row; 40 characters at most. |
| Both phones | The chips, the week line and the list update on the other phone within a second or two. Adding the same food on both keeps one. |
| A new week | The list starts empty. Last week's foods are gone. |

## Data (migration 0012, adds only)
- `week_use_up`: household, week, food (1 to 40 characters, lower case), who added it, when. One row per food per week; at most 12 per week (a small database rule). Members of the household read, add and remove; pgTAP tests prove another household can't. It joins the live-update list.
- Nothing is written to the list's own flags: "I have it" for these foods is worked out when the list is built, so removing a food puts its row straight back.
- No AI. No paid calls of its own ("Search recipes with these" is the ordinary search, when you tap Search).

## Built from what exists
`FoodChips` (phase a), `FavoritesBrowser` with two small additions (an order and an extra line), `Sheet`-free: there is no sheet. The overlap matcher from "Fits this week", `addWeekMeals` and `openNights` from Plan my week. New: `UseUpScreen`, `UseUpLine`; pure logic in `lib/domain/use-up.ts`.

## Checks done on the mockups
Rendered in WebKit (402×874 @3x) and Chromium (412×915 @2.625x) side by side, then both again with the frame at 360 px; every artboard viewed. Measured: lowest text contrast 4.62:1 (the existing "On budget" pill); every button, link, radio, switch and input at least 44 px in both directions; no text under 11 px; nothing runs off the side at 402, 412 or 360 px; no sheet content clipped. All 6 boards pass in both browsers (`checks.txt`).

## Judgment calls made for you (and the cost if wrong)
| Call | If it's wrong |
|---|---|
| The entry is a line under the week's dinners, not on the List. | It's below the fold on a full week. Moving it is one component. |
| + adds to the next open night without asking which. | One extra step to move it: take it off and add it elsewhere (the same as Favorites today). |
| "Not buying" matches strictly. | Now and then a food you have stays on the list; one tap on "I have it" fixes it. Chosen over hiding something you needed. |
| "I need it" on such a row also takes the food off Use it up. | The dinners list loses that food. Add it again if you only needed more of it. |
| Only saved dinners are listed; new ideas come from Search. | One more tap for new recipes. No paid search runs unasked. |
| Foods last for the week on screen and are not carried over. | Something still going bad next week must be added again (it will be in "recent lists"). |
| Twelve foods at most. | It stays a short list, not a pantry. Easy to raise. |
