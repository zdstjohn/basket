# More stores — design note (QFC and Safeway)

Date: 2026-12-02. Revised the same day after the plan review (`.superpowers/sdd/plan-review-stores.md`, M1–M8) and
the owner's answers. Branch `family-stores`, cut from main `e6b497c` (0.6.0). Ships as 0.7.0.
Plan: `docs/superpowers/plans/2026-12-02-more-stores.md`.

## What the owner asked for

- "Could we add Safeway?" He chose the **Instacart link**: one tap sends the week's Safeway items to Instacart's own
  shopping-list page; there he picks Safeway, reviews the cart and pays in Instacart. Basket shows no Safeway prices
  (Safeway has no public price or cart API; scraping is ruled out).
- "Yes add QFC", through the Kroger API that Fred Meyer already uses: prices, sales, and a cart he reviews before
  ordering, "if Kroger's connection covers QFC stores".

## Findings (with sources)

### Instacart Developer Platform

- **Create a shopping-list page:** `POST /idp/v1/products/products_link`. Hosts: development
  `https://connect.dev.instacart.tools`, production `https://connect.instacart.com`. Header
  `Authorization: Bearer <API key>`, plus `Accept` and `Content-Type: application/json`. Body: `title` (required),
  `link_type` (`shopping_list` default), `expires_in` (optional; "The maximum value is 365 days"; no default expiry for
  `shopping_list`), `line_items` (required: `name` is the search term; `display_text`; `line_item_measurements[]` of
  `{quantity, unit}`, where the top-level `quantity`/`unit` are deprecated; `filters.brand_filters` and
  `filters.health_filters`; `product_ids` or `upcs`), and `landing_page_configuration.partner_linkback_url`
  (`enable_pantry_items` is for `recipe` links only). The answer is `products_link_url`. Errors are 400 with code `9999`
  (missing fields) or `1001` (bad filter or measurement).
  Source: https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page
- **Units:** cup, fl oz, gallon, milliliter, liter, pint, quart, tablespoon, teaspoon; gram, kilogram, ounce, pound
  (plus "lb bag" and similar); bunch, can, each, ears, head, large, medium, small, package, packet. Several
  measurements may be given, and Instacart uses them in order. Countable foods should use `each`.
  Source: https://docs.instacart.com/developer_platform_api/api/units_of_measurement and
  https://docs.instacart.com/developer_platform_api/guide/concepts/shopping_list
- **Retailer lookup:** `GET /idp/v1/retailers?postal_code=&country_code=US` returns `retailer_key`, `name` and
  `retailer_logo_url`. Nothing documents using a `retailer_key` on a shopping-list link. The FAQ says plainly:
  "Currently, directing users to a specific merchant is not supported." Instacart picks a default retailer, and a
  returning user sees their last-chosen retailer. **So the link cannot open on Safeway. The family picks Safeway on
  Instacart's page.**
  Sources: https://docs.instacart.com/developer_platform_api/api/retailers/get_nearby_retailers and
  https://docs.instacart.com/developer_platform_api/faq
- **Terms:** Apps may not "display priced items from multiple retailers on the same screen", may not move items
  between retailer baskets, may not use a non-Instacart checkout, and may not request more data than they need.
  Instacart may set rate limits, and Instacart marks may be used only to say the app works with Instacart. Production
  access may need an application that Instacart approves "in its sole discretion". Basket shows no Instacart prices and
  never checks out. Its CTA follows Instacart's own CTA rules (below). Affiliate parameters (`aff_id`, `offer_id`) appear only
  when an affiliate ID is used. Basket uses none.
  Source: https://docs.instacart.com/developer_platform_api/guide/terms_and_policies/developer_terms
- **Keys:** Apply at https://www.instacart.com/company/business/developers. Then in the developer dashboard
  (dashboard.instacart.com) go to API Keys, choose Create New API Key, name it, choose Development or Production, and
  choose Generate. The key is shown only once. The timeline runs "from access request to demo approval and production
  key access" and takes "approximately 30-40 days". A key may be limited to one endpoint, so it must cover
  `products_link`.
  Sources: https://docs.instacart.com/developer_platform_api/get_started/api-keys,
  https://docs.instacart.com/developer_platform_api/get_started/overview and https://docs.instacart.com/developer_platform_api/faq

#### The owner's sign-up steps, in plain words

1. Open https://www.instacart.com/company/business/developers and choose **Apply**. Describe Basket as "a family
   meal-planning app that sends our weekly shopping list to an Instacart shopping-list page".
2. When Instacart says yes, sign in at dashboard.instacart.com, go to **API Keys**, choose **Create New API Key**, name
   it "Basket development", choose **Development**, then **Generate**. Copy it straight into a password manager,
   because it is shown only once. Make sure it can make **shopping list** links.
3. Instacart then asks for a short demo. Show the Safeway tab on a Basket preview. About 30–40 days after applying,
   Instacart grants a **Production** key. Make it the same way and choose **Production**.
4. In Vercel, open the Basket project → Settings → Environment Variables and add `INSTACART_API_KEY` (mark it
   **Sensitive**, Production only) and `INSTACART_ENV` = `production`. Then redeploy. Never paste the key into a chat,
   a file or a message. Until both are set, Basket shows no Safeway option, and nothing else changes.

### Kroger API and QFC

The Kroger developer site (developer.kroger.com) renders its reference in the browser, and neither WebFetch nor curl
could read the reference text. The answers below come from documentation mirrors and the repo's own recorded fixture.

- **Locations:** Without `filter.chain`, "the results include all locations and chains owned by The Kroger Co.", and
  each location has a `chain` field (mirror of Kroger's Locations reference:
  https://developers.qodex.ai/the-kroger-co-s-public/kroger-public-apis/locations-locations-1/location-list-1).
  The repo's fixture of a real `/locations` answer near 98402, `tests/fixtures/kroger/locations-98402.json` (commit
  cc8e605), already holds `{"locationId":"01400376","chain":"QFC","name":"QFC - Tacoma Proctor"}`. **QFC stores are
  returned. Today's picker already lists them and quietly calls them "Fred Meyer".**
- **Products:** Price and promo come per store via `filter.locationId`, which comes from `/locations`
  (https://jentic.com/apis/kroger.com/kroger.md). No source names QFC, but nothing in the API is specific to a chain.
  **Expect prices and sales at a QFC locationId. The release phone check confirms it.**
- **Cart:** `PUT /v1/cart/add` takes `{ items: [{ upc, quantity, modality }] }` and adds to "the authenticated
  customer's Kroger cart" (https://jentic.com/apis/kroger.com/kroger.md; the repo's spec
  `2026-11-26-fred-meyer-cart.md` §4). There is no `locationId`, chain or banner in the request. The only banner hook
  is an optional `banner` on the OAuth authorize URL (`KROGER_BANNER`, one value for the whole app). **The docs do not
  say whether a cart add lands in the shopper's QFC cart (qfc.com) or their Fred Meyer one.** This is unsettled, so
  Basket does not offer a cart send for QFC.

### The current code (what changes and what doesn't)

- `lib/kroger/locations.ts` already returns `chain`, and sorts `FRED` first. `StorePicker` gets `chain` but saves only
  `kroger_location_id` and `kroger_location_name` (`households`, 0004). There is no chain column.
- `Store` = `'fred_meyer' | 'amazon' | 'costco'`. The value is free text in `item_store.store`, `price_estimates.store`
  and `households.category_store` (no check constraint). `'fred_meyer'` is the internal key for "the household's Kroger
  store" and stays as it is, so no data moves.
- 0023's weekly price collection (`basket_due`) picks the top 10 of **any** `households.kroger_location_id`, whatever
  its chain. **A chosen QFC store is collected the same way with no change.**
- The list is tabbed by store (`StoreTabs`). Amazon and Costco tabs show Basket's estimates and a search link. The
  Fred Meyer tab has "Review and send to Fred Meyer" (`/list/review`).

- **CTA design and approval:** Approved button text is "Shop ingredients" or "Shop on Instacart". The dark theme is
  background #003D29 and text #FAF1E5, 46 px tall with a 29.5 px radius, padding of 16 px by 18 px, and a 22 px
  full-colour logo. The logo goes unmodified on a white, cashew or dark-kale background. Don't call Instacart a
  "partner". Don't say "free delivery", "Instacart delivers" or anything about speed. The demo must show the click on
  the Instacart-branded CTA. Creating a Production key starts Instacart's review, and the key stays "Pending approval",
  not working, until it is approved.
  Sources: https://docs.instacart.com/developer_platform_api/guide/concepts/design/cta_design,
  https://docs.instacart.com/developer_platform_api/guide/concepts/launch_activities/pre-launch_checklist,
  https://docs.instacart.com/developer_platform_api/guide/concepts/launch_activities/approval_process and
  https://docs.instacart.com/developer_platform_api/guide/concepts/design/logos (the logo zip).

## Owner's answers (binding)

- **Q1:** One Kroger store per household, Fred Meyer **or** QFC. There is no migration.
- **Q2:** Safeway items count toward the ~$200 budget at Basket's usual estimate, clearly marked as a guess everywhere
  the budget shows.
- **Q3:** He will run a one-item QFC cart test after release, in production, with his own account. There is no QFC
  cart send until then. He adds `KROGER_CART_CHAINS=FRED,QFC` himself, and only after the item lands on qfc.com.
- **Q4:** Build the Safeway button now, hidden until the key is set. He applies to Instacart in parallel. A
  development key goes on Preview only, and production gets the production key and host.

## Decisions (mine, the planner's)

1. **No migration.** A store's chain comes from the saved `kroger_location_name`.
   - `krogerStore(name, cartChains)` matches the known names "Fred Meyer" and "QFC" as a prefix first. Otherwise it
     splits on " - ", so "Pick-n-Save" stays whole.
   - `findLocations` makes every new pick start with its banner's name.
   - Any other Kroger chain is named by its own name and never gets a cart send.
   - A release gate reads the saved names in production first, so no Fred Meyer family loses its cart send.
2. **One store at a time** (Q1). QFC replaces Fred Meyer in the same picker.
3. **Named from the chain.** Every string the family sees about their store says the chain's name. The plan lists
   each one. Comments and the internal key `fred_meyer` stay.
4. **QFC cart send only when the server allows it.**
   - `KROGER_CART_CHAINS` (default `FRED`) is read on the server and passed once to the browser through a provider in
     the app layout. The cart route, the review page, the list button and the Household account row all decide from
     the same list.
   - A refused send answers 409 `{ error: 'no_store', reason: 'store_cannot_send' }`. Old bundles already treat
     `no_store` as "nothing was sent", so no screen ever tells a QFC family to "check the cart".
5. **Safeway is a fourth store**, shown only when `isInstacartConfigured()`. Rows saved as Safeway while it is off fall
   back to their category's store, then the Kroger store. Nothing is lost.
6. **Safeway in the budget** (Q2).
   - Safeway rows are priced the way Fred Meyer rows are with no store chosen: Basket's AI estimate, labelled
     "estimate", or a price the family typed, labelled "your price". The seam is `guessing(store)`.
   - Every budget line that includes one (List, This week, Plan my week and the cart review) shows the estimate
     wording: "In the basket so far:" plus the caveat. Directly under it goes "Includes {n} Safeway {item|items} at
     Basket’s estimate. Instacart’s prices and fees are its own."
   - The flag travels in `ListInputs.safeway`, so every `buildList` caller agrees.
7. **What is sent:** the Safeway tab's to-buy rows, as food name, amount words and quantity only.
   - Not sent: rows ticked "got it", "have it" or "always have"; meal names, people or allergies; any `instructions`.
   - `name` is the food and `display_text` is the row's own words.
   - Measurements are US first (exact amounts don't pick up float noise), then metric. Count words map to Instacart's
     units, and the rest become `each`.
   - At most 100 lines.
8. **Link-back:** `<origin>/list?store=safeway`. An error comes back as `&ic=…`, is shown once, and is then removed from
   the address.
9. **Expiry:** a fresh link per tap, never stored, with `expires_in: 7`. Instacart suggests caching links until the
   list changes. Per-tap is simpler for one family, and that choice is noted for the demo.
10. **One tap:** a form post to a new tab (`rel="noopener noreferrer"`).
    - The route checks the origin and the session, and a signed-out tap goes to the login page, not raw JSON.
    - The payload goes through a zod schema that strips unknown keys.
    - The route redirects only to an Instacart host (`instacart.com`, or `instacart.tools` in development).
11. **The button** is Instacart's dark CTA, "Shop on Instacart", with the 22 px logo from Instacart's logo zip
    (`public/instacart/`, with its source noted).
    - Its colours, height, padding and radius are `--bk-instacart-*` tokens in `app/globals.css`, so the design guard
      passes with no exemptions.
    - Above it: "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order. Instacart’s prices and fees
      are its own."
    - After the tap, only what is known: "Opened Instacart. Pick Safeway there, then check your cart before you pay."
12. **Rollout.**
    - The env vars are `INSTACART_API_KEY` (secret, server-only), `INSTACART_ENV` (`development` or `production`) and
      `INSTACART_FAKE=1` (local and CI only, ignored on Vercel). On Vercel production `INSTACART_ENV` must be
      `production`.
    - Only booleans and the cart-chain list reach the browser. The key is never logged.
13. **Tests:** fakes only. `INSTACART_FAKE=1` returns a `customers.dev.instacart.tools` link with no network call, and
    the e2e intercepts that host. Kroger stays on `KROGER_FAKE`. No test sends a cart.

## Not doing

- Fred Meyer and QFC side by side.
- A QFC cart send before the owner's test passes.
- Preselecting Safeway on Instacart (not supported).
- Safeway prices from Safeway or Instacart (only Basket's estimate).
- Instacart recipe pages, affiliate IDs, organic or brand filters, UPC matching, nearby-retailer lookups, and caching
  links between taps.
- A saved chain column.
- Albertsons-family stores other than Safeway.
