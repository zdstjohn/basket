# More stores — design note (QFC and Safeway)

Date: 2026-12-02. Branch `family-stores`, cut from main `e6b497c` (0.6.0). Ships as 0.7.0.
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
  access may need an application that Instacart approves "in its sole discretion". Basket shows no Instacart prices,
  never checks out, and uses no logo, so it fits these terms. Affiliate parameters (`aff_id`, `offer_id`) appear only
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

## Decisions (mine, the planner's)

1. **No migration.** A store's chain comes from the saved `kroger_location_name`, which Kroger already prefixes with
   the banner ("QFC - Tacoma Proctor"). `findLocations` makes sure every name it returns starts with its banner's
   display name, so every new pick parses. A pure, client-safe `krogerStore(locationName)` gives `{ chain, name,
   place, canSendCart, cartUrl }`. Fred Meyer → "Fred Meyer", QFC → "QFC". Any other Kroger chain is named by the text
   before " - " and never gets a cart send. No store chosen → "Fred Meyer", as today. A `kroger_location_chain` column
   would need a frozen-safe 0024 and the owner's tap for little gain, so it is in Not doing.
2. **One Kroger store at a time.** QFC is picked in the same store picker and *replaces* Fred Meyer for the household.
   It is not a fifth tab. Both side by side would need a second location column (0024) and a second matching pass.
   That is in Not doing, and the owner is asked.
3. **Everything is named from the chain.** Every word the family sees that says "Fred Meyer" about *their* store says
   the chain's name instead. The plan lists each string. Code comments and internal keys keep "Fred Meyer".
4. **QFC cart: not offered.** With a QFC store there is no "Review and send" button, no review page (it redirects to the
   list), and no Connect row (a connected account can still disconnect). `/api/kroger/cart` refuses with 409
   `store_cannot_send` before any Kroger call. The list says: "Basket can’t send to a QFC cart yet. Shop this list in
   the QFC app or at the store." Nothing ever says an order went to QFC. A one-line server switch
   (`KROGER_CART_CHAINS`, default `FRED`) can add QFC later, once the owner has seen one item land in his QFC cart.
5. **Safeway is a fourth store, "Safeway"**, alongside Fred Meyer/QFC, Amazon and Costco. It appears (as a tab, in
   "Where things come from", and in "Move to …") only when Instacart is set up on the server. Items whose saved store
   is `safeway` while it is off fall back to their category's store, and then to the Kroger store. Nothing is lost,
   and they come back when it is on again.
6. **No Safeway prices.** Safeway items get no AI guess and no typed price. They are left out of the week's total, and
   the total says so ("Safeway items aren’t in this total."). The Safeway tab's detail is "Instacart · N".
7. **What is sent:** exactly the to-buy rows on the Safeway tab. That leaves out rows ticked "got it", "have it" and
   "always have", in the order shown. `name` = the food (`canonical`), which is Instacart's search term.
   `display_text` = the row's own words ("2 lb chicken thighs"). Measurements are US first, then metric (mass: pound
   when ≥ 227 g, else ounce, then gram; volume: gallon ≥ 3785 ml, quart ≥ 946 ml, cup ≥ 60 ml, else tablespoon, then
   milliliter; count: the row's count word when Instacart knows it — bunch, can, head, package, packet, ears — else
   `each`, rounded up to whole). Vague amounts ("to taste") are sent as 1 `each`. At most 100 lines. No filters, no
   UPCs, no pantry items.
8. **Link-back:** `partner_linkback_url` = `<origin>/list?store=safeway`, which opens the Safeway tab.
9. **Expiry:** a fresh link is made on every tap and never stored. `expires_in: 7` (days), so a tab left open during
   the week's shop still works.
10. **One tap:** a real `<form method="post" target="_blank">` posts to `/api/instacart/list`. The route makes the link
    on the server and answers 303 to Instacart, so no pop-up blocker gets involved. A failure answers 303 to
    `/list?store=safeway&ic=<reason>`, which shows a plain error in that tab.
11. **What the family sees.** Before: the button "Shop at Safeway on Instacart", with "You’ll pick Safeway and pay in
    Instacart. Basket doesn’t see your order." under it. After: "Instacart opened with N items. Pick Safeway there,
    check the cart, and pay in Instacart. Basket doesn’t see your order."
12. **Rollout:** `isInstacartConfigured()` (server-only) is true when `INSTACART_FAKE=1` (never on Vercel), or when
    `INSTACART_API_KEY` is set and `INSTACART_ENV` is `development` or `production`. On Vercel production it must be
    `production`, so the family never gets a dev link. Only that boolean reaches the browser, through a small provider
    in the app layout. The key never leaves the server and is never logged (status codes only).
13. **Tests:** `INSTACART_FAKE=1` returns `https://customers.dev.instacart.tools/store/shopping_lists/fake?items=N`
    with no network call. The e2e intercepts that host in the browser. Kroger stays on `KROGER_FAKE` fixtures. No test
    sends a cart.

## Not doing

- A Fred Meyer *and* a QFC store at the same time (needs 0024 and a second matching pass).
- QFC cart send until the owner confirms one item lands in his QFC cart (then set `KROGER_CART_CHAINS=FRED,QFC`).
- Preselecting Safeway on Instacart (not supported by Instacart).
- Instacart recipe pages, affiliate IDs, organic/brand filters, UPC matching, nearby-retailer lookups.
- Safeway prices of any kind, and a saved chain column.
- Albertsons-family stores other than Safeway, and any Instacart store besides the one the family picks there.
