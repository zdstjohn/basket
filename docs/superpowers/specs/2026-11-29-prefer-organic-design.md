# Prefer organic — design (short)

**Intent.** The family wants a household switch so that, when Basket picks Fred Meyer products (list prices, cart review, the cart it sends), organic wins over the cheaper conventional product "where it makes sense". Owner approved this design 2026-11-29 09:53.

**Goals.** One household setting, off by default. Where it applies, an in-stock organic product is picked over any non-organic one, even when dearer. Where no organic exists, behaviour is exactly today's (cheapest in stock). The family can see which picks are organic and what they cost.

**Non-goals.** Amazon and Costco (no product picking there). Per-food or per-person organic settings. An organic price ceiling ("only if under X% more"). Changing how the budget is computed.

**Anti-goals.** Never override a product the family chose for an item (`item_product_choice.upc`) or their own search wording (`item_product_choice.search_term`). Never spend extra Fred Meyer lookups when the switch is off. Never send anything to Fred Meyer without the review screen's tap (unchanged).

**Where it applies (owner: "where it makes sense"; controller's call).** Roles `produce`, `dairy` (dairy and eggs), `meat`, `fish`, `veg_protein` (beans and tofu). Not `bakery`, `frozen`, `pantry`, `other`.

**Approaches considered.**
- Re-rank only the existing results — no extra cost, but the plain search's first five relevant results rarely include organic, so it often does nothing.
- **Chosen:** for an applicable food, search Fred Meyer for "organic <food>" first; if that returns no relevant organic candidate, search the plain wording (one extra lookup, only on a miss); then rank organic first.
- Always run both searches — most thorough, doubles lookups against the 400/day household allowance.

**Decided.**
- Storage: `households.prefer_organic boolean not null default false`; members may update that column (column grant, like `kroger_location_id`).
- UI: Household, in the stores section: a Switch "Prefer organic" with the note "Produce, dairy and eggs, meat, and beans and tofu. Organic costs more; your total shows it." Turning it changes what the list shows from then on (matches re-search because their term changes).
- Organic = the product's name or brand contains the word "organic" (case-insensitive, word boundary).
- Ranking: among in-stock offers, organic before non-organic, then today's order (total cents, on sale, Kroger rank). Chosen UPC still wins.
- Search wording: an item's own `search_term` wins and is used as is. Otherwise the organic wording is "organic " + the food name, cached under that term in `kroger_matches` (the cache already re-searches when the term changes).
- Label: list rows and cart review lines show a small "Organic" tag on an organic pick.
- Migration 0018, applied by hand in production before deploy (like 0008–0017).

**Left to the builder.** How the match route learns which foods are applicable (roles from the client are fine — they only steer a search wording), component placement details, test structure.
