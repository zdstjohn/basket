# Phase (d) — questions

*Only questions whose answer changes what gets built. Most important first.*

## 1. What is the "usual price" a sale is measured against?
The original design note says "the 60-day median **regular** price". A product whose shelf tag says "regular $5.99, sale $4.99" every single week would pass that test forever.
- **A. What it really cost in earlier weeks: that week's sale price if it had one, otherwise the regular price. A sale must be 10% under the middle of those.** *(recommended)*
- B. The regular tag price, as first written.

**Recommended: A.** It is the only version that tells a real sale from a permanent tag, which is what you asked for. It shows fewer sales, and every one is real.

## 2. For the first month there's no history. Show sales anyway?
- **A. Yes, compared with today's regular price, with one line saying so.** *(recommended)*
- B. Show nothing until four weeks are on record.

**Recommended: A.** The feature is useful from the first Wednesday, and the line keeps it honest. B is the purist's choice and costs a month.

## 3. Where should the dollar saving appear?
- **A. On your saved dinners only ("Saves about $4"). Search cards say "On sale: chicken thighs" with no amount.** *(recommended)*
- B. On search cards too, estimated from the recipe's own amounts.

**Recommended: A.** A saved dinner is already sized to your family in whole packages, so the number is real. A search result isn't yet; an amount there would be a guess dressed as a fact.

## For the controller (not the owner)
- **Scheduler pieces are shared with phase (g) in stream 3.** Both need `CRON_SECRET` in Vercel, the secret and app address in the vault, and a secret check in SQL. This plan creates `public.cron_ok(text)` with `create or replace` in 0013; phase (g)'s 0014 should use the same function (and the same `create or replace` body if it may be applied first). Whichever ships first does the one-time setup.
- **Question 1 of phase (c)** moved the weekly collection here. If it was ruled the other way, this plan's Tasks 1–3 run at the end of phase (c) unchanged and Task 1's guard reads 0011.

## Decided without asking
| Call | Why |
|---|---|
| A new shared table instead of reusing `price_observations`. | Checked: that table has no food name, no size and no by-the-pound flag, is per household, and only fills for foods already on a list. It can't answer "what's on sale". |
| The table has no grants; reading is through one function. | Sharing across households without a readable shared table, and no forged prices. |
| Weekly on Wednesday, 40 lookups a call, resumable. | Fits a short server call; a failed run just leaves pairs "due" for the next hour. |
| The check stands down when the day's Kroger count is above 6,000. | Families' own lists and carts come first (S1's ceiling is 8,000). |
| Entry is a third line under the week's dinners. | Same pattern as Busy nights and Use it up; hidden when there's nothing to say. |
