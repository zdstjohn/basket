# Phase (c) — questions

*Only questions whose answer changes what gets built. Most important first.*

## 1. Should the weekly Fred Meyer price collection start in this phase, or wait for Cook from the sales?
The phase overview put it here so the sale history starts sooner. It needs the scheduler, a secret, a shared table and a way for the server to call Kroger with nobody signed in. Plan my week uses none of that: it prices dinners from the same lookups the shopping list makes.
- **A. Move it to phase (d), as its first tasks (migration 0013).** Phase (c) is then one column and no scheduler. *(recommended)*
- B. Keep it in (c), as the overview said.

**Recommended: A.** Stream 1 builds c, then e (the smallest phase), then d, so the head start is days, not weeks, and (d) already has a rule for thin history. It takes the riskiest plumbing out of the biggest phase. *Who decides: the controller can rule this; it doesn't change anything the owner sees.*

## 2. How do new recipes get their ingredients without keeping Spoonacular's?
Spoonacular's terms let us keep only a recipe's id, title and photo link.
- **A. Read the recipe's own page for ingredients, time and steps, then one small AI call (about 0.03¢) turns the ingredient list into amounts.** The same path a "Big sites" search card takes today. *(recommended)*
- B. No new recipes in Plan my week at first; favorites only, new ones by searching.

**Recommended: A.** It keeps "about one new recipe a week" and stays inside the terms. At the AI cap it quietly becomes B. *The same ruling has to reach phase (a)'s Spoonacular search cards; see the note to the controller in the plan.*

## 3. One new recipe a week by default: where does the choice live?
- **A. On the draft screen: "New recipes: None · 1 · 2 · 3", starting on 1, remembered on that phone.** *(recommended)*
- B. In Household settings, shared by both phones (one more column and a settings row).

**Recommended: A.** It's the moment you'd want to change it, and it needs no table.

## Decided without asking
| Call | Why |
|---|---|
| The entry is an outlined button under "Dinners", shown only when a night from today on is open. | One green button per screen stays true; nothing to press when there's nothing to fill. |
| The draft is a full screen at `/week/plan`, not a sheet. | Seven rows, a meter and a bottom button need the room. |
| Reasons are words; the points never show. | "Plain logic I can follow" without a scoreboard. The table is in the design doc. |
| "Use this week" inserts and skips nights that got filled meanwhile. | "Never replaces a planned dinner" is then enforced by the database's one-dinner-per-night rule. |
| No `cuisine` or `main_protein` columns, no AI tag. | Word lists are free, work at the cap and are easy to correct; a wrong guess costs one "Try another". |
| Allergen recipes are dropped on the server for new recipes too, and people's lists are never sent to Spoonacular. | Phase (a)'s rule: nothing about people leaves the household. Filtering happens after the results come back. |
| Prices for the draft use the existing `/api/kroger/match` and its caps. | No new paid path; S1 already guards it. |
| Undo after "Use this week". | One mis-tap would otherwise cost a dozen taps. |
