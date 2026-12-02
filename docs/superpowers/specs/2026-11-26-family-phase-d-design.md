# Phase (d) — Cook from the sales

*Design for the owner's OK. No code yet. Mockups: `d-mockups.png` (one board) and 6 artboards in `canvas/project/` (numbers below match). Current look, **light only**; the redesign restyles these with everything else.*

## The test
A parent planning the week, one hand free:
- One line on the week says what's really on sale at our Fred Meyer.
- One tap shows the dinners we already like that use those foods, each with an honest "Saves about $4".
- A sale only shows when it is one. A tag that's there every week doesn't count.

## What I checked first
| Question | Answer |
|---|---|
| Does Kroger's public API have a weekly ad? | No. It has product search, store search, cart add and profile, and nothing for ads, circulars or coupons. A sale is only visible as a product's `promo` price next to its `regular` price, one search at a time. |
| What does the cart work already keep? | `price_observations`: per household, per store, per product code (UPC), the regular and promo price in cents, once a day. It has **no food name, no package size and no sold-by-the-pound flag**, it only fills for foods on that household's own list, and only on days a lookup ran. It can't say "what's on sale" for foods you aren't already buying, and another household can't read it. |
| So what's needed? | A small shared price table per store, filled once a week from a fixed basket of common foods, with the name and size kept. It builds its own history from its first week. The household's `price_observations` stay as they are and are not read by this phase. |
| Call limits? | Kroger allows 10,000 product searches a day. The basket is about 120 foods per store per week. The app's own ceiling (8,000 a day for everyone) counts these too, and the weekly check stands down above 6,000 so families' lists come first. |

## 1. On the week (01)

A third line under the dinners, after Busy nights and Use it up:

> On sale at Fred Meyer: chicken thighs, bell peppers and 9 more · **See**

With nothing on real sale, no store chosen, or no prices yet, the line isn't there (the screen is still reachable from the sale line on a search card; see 5).

## 2. On sale this week (02, 03)

A full screen with a back arrow. Under the title: "Fred Meyer · Tacoma Pacific Ave · prices checked Wednesday".

**Dinners from the sales** — your saved dinners that use a sale food, biggest saving first. Each is a Favorites row with one line in the app's sale colour: "**Saves about $4** · chicken thighs, bell peppers". Mom's swap shows as it does everywhere ("Mom: kidney beans instead"). **+** puts it on the next open night, as Use it up does. Three show; **Show all 7** opens the rest.

**What's on sale** — the foods, grouped as the list groups them (Meat and fish, Produce, Dairy, Pantry). Each row: the food, the sale price and what it usually is ("$1.99 a lb · usually $2.99"), and the product in small type. Tap one for the detail.

**A sale food's sheet (04).** The product and its size; "**$1.99 a lb** this week" and "Usually $2.99"; then how we know, in a sentence: "Usual price is the middle of what it cost over the last 8 weeks at your store." (or the thin-history sentence below); the dinners of yours that use it; and **Search recipes with chicken thighs** (fills the search box for the next open night; nothing is searched until you tap Search).

## 3. What counts as a sale (the exact rule)

For one product at one store:
1. It has a sale price this week, lower than its regular price.
2. **Usual price** = the middle value (median) of what it actually cost in each earlier week of the last 60 days: that week's sale price if it had one, otherwise its regular price.
3. It is **on sale** when this week's price is **at least 10% under the usual price**.
4. With fewer than four earlier weeks on record, the usual price is today's regular price, and the sheet says so: "We've watched this for 2 weeks, so for now it's compared with today's regular price."

Because step 2 uses what it really cost, a product "on sale" every single week has a usual price equal to its sale price, and is not shown. (The original design note said "median regular price"; that would let permanent tags through. See question 1.)

For a food with several products, the one with the biggest real saving stands for the food.

## 4. "Saves about $X"

For a dinner: for each sale food it uses, (usual price − sale price) × the whole packages (or pounds) your household needs, added up and rounded to the dollar. Under $1 it reads "Saves about 75¢"; under 50¢ there's no amount, just the foods ("On sale: bell peppers").

It says "about" because your list may pick a different size or brand, and by-the-pound foods are weighed at the store.

## 5. In search and in Plan my week (05)

- A search card whose recipe uses a sale food gains: "**On sale:** chicken thighs". (No dollar amount on search cards: a recipe you haven't saved has no amounts sized to your family yet.)
- Plan my week already has the slot: +4 a sale food, up to +8, and the words "Chicken thighs are on sale". This phase switches it on.
- The list is unchanged: it already shows "Sale" on a product with a sale price.

## 6. Every state (06)

| State | What shows |
|---|---|
| No Fred Meyer chosen | "**Pick your Fred Meyer first.** Sales are for one store. Choose yours in Household." **Open Household** |
| Store chosen, first check not run yet | "**No prices for your store yet.** We check every Wednesday morning. Come back after the next one." |
| Nothing truly on sale | "**Nothing is really on sale this week.** Tags that are there every week don't count." The week line is hidden. |
| Sales, but none of your dinners use them | Under Dinners: "None of your saved dinners use these. Tap a food to search with it." |
| Thin history (first month) | One line under the title: "New at your store: for the first few weeks a sale is compared with today's regular price." |
| Prices older than 9 days | "Prices were last checked Nov 18. They may have changed." |
| Every night planned | + is off: "Every night this week has a dinner. Take one off to make room." |
| Loading | Grey rows under each heading. |
| Offline | What the phone last had, with "You're offline. These are the prices from Wednesday."; + is off. |
| Couldn't load | "We couldn't load the sales. Try again." **Try again** |
| Very long product name | Two lines, then "…". The price column keeps its width. |
| Both phones | Same store, same prices. Nothing to sync but the week. |

## How the prices get there
1. On Wednesdays and Thursdays, hourly (and once a day otherwise), the database's scheduler calls one address on our app with the cron secret. The app refuses any call without it.
2. The app asks the database which store-and-food pairs are still missing for this ad week (Wednesday to Tuesday), up to 40 a call, and looks each up at Fred Meyer with the app's own key (no shopper signed in).
3. It hands the results back through a function that also demands the secret. Nothing else can write that table; nobody can read it directly. Households read their own store's sales through one function that checks they belong to a household using that store.
4. Rows older than 120 days are cleared weekly.

There is no all-powerful key. No AI. The same scheduler and secret phase (g) uses.

## Data (migration 0013, adds only)
- `store_basket_prices`: store, food, product code, product name, size, sold by the pound or not, regular price, sale price, the day seen. One row per product per day. Row-level security on, **no grants at all**.
- Functions: `basket_due` and `basket_write` (cron secret only), `basket_spend` (cron secret only; adds to the all-households Kroger counter and refuses above 6,000 that day), `store_sales(household)` (members of that household; returns this week's rows for its store with each product's earlier weekly prices), `cron_ok(secret)` (private helper).
- The scheduler job and its weekly clean-up.
- The basket itself (about 120 foods with their search words) is code, not a table.

## What the owner sets up
| When | What |
|---|---|
| Before release (the controller does it) | `CRON_SECRET` in Vercel and the same value plus the app's address in Supabase's vault. If phase (g) shipped first, these already exist and nothing is needed. |

## Built from what exists
`searchProducts` and `toCandidates` (the cart's product search), `packagesNeeded` (whole-package math), the "Sale" colours already on the list, `FavoritesBrowser` with the order and extra-line props from Use it up, `addWeekMeals`, `openNights`, the `sale` point Plan my week already has, `Sheet`. New: `SalesScreen`, `SaleRow`, `SaleSheet`, `SalesLine`; pure logic in `lib/domain/sales.ts`; the basket in `lib/sales/basket.ts`.

## Checks done on the mockups
Rendered in WebKit (402×874 @3x) and Chromium (412×915 @2.625x) side by side, then both again with the frame at 360 px; every artboard viewed. Measured: lowest text contrast 4.62:1 (the existing "On budget" pill); every button, link, radio, switch and input at least 44 px in both directions; no text under 11 px; nothing runs off the side at 402, 412 or 360 px; no sheet content clipped. All 6 boards pass in both browsers (`checks.txt`).

## Judgment calls made for you (and the cost if wrong)
| Call | If it's wrong |
|---|---|
| "Usual price" is what it really cost in earlier weeks, not the regular tag (question 1). | Fewer foods show as on sale than the store's tags suggest. That is the point; one function to change. |
| The first month compares with today's regular price and says so. | A few always-tagged products show as sales until four weeks are on record. |
| One fixed basket of about 120 foods, the same for every store. | A food you love that isn't in it never shows. The list is code and easy to grow. |
| Checked once a week, Wednesday, when Fred Meyer's ad week starts. | A mid-week flash price is missed. Daily would cost 7× the lookups for little gain. |
| Dollar savings only on saved dinners; search cards name the food without an amount. | Less to look at on search cards. Honest: unsaved recipes aren't sized to your family yet. |
| The best saving among a food's products stands for the food. | It may be a brand or size you don't buy. The sheet names the product. |
| The household's own `price_observations` are left alone and unused here. | None for now. They remain for a later "price you usually pay" on the list. |
| At most 10 stores are checked, the family's first. | An eleventh store among friends' families waits for a higher number (one setting). |
| The line on the week hides when nothing is on sale. | You won't see "nothing on sale"; the screen says it if you get there another way. |
